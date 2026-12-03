import assert from "node:assert/strict";
import test from "node:test";
import { resetAccessKeyCache } from "../src/access.js";
import worker from "../src/worker.js";
import { accessEnv, keysFetch, makeKey, sign } from "./helpers/access-fixture.js";
import { memoryD1 } from "./helpers/d1.js";

const URL_BASE = "https://terms.example.com";
let key;
let realFetch;
test.before(async () => {
  key = await makeKey();
  realFetch = globalThis.fetch;
});
test.beforeEach(() => {
  resetAccessKeyCache();
  globalThis.fetch = keysFetch([key]);
});
test.after(() => {
  globalThis.fetch = realFetch;
});

const CLAIM_TOKEN = "c".repeat(40);
const env = (extra = {}) => ({ DB: memoryD1(), ADMIN_TOKEN: CLAIM_TOKEN, ASSETS: { fetch: async () => new Response("asset") }, ...accessEnv, ...extra });
const as = async (email, headers = {}) => ({ "cf-access-jwt-assertion": await sign(key, { email }), ...headers });
const get = (e, path, headers) => worker.fetch(new Request(`${URL_BASE}${path}`, { headers }), e);
// A claim needs ADMIN_TOKEN (or ACCESS_FIRST_ADMIN); the helper adds the token unless a test says "no-token".
const post = (e, path, body, { "no-token": noToken, ...headers } = {}) => {
  const claimToken = body?.action === "claim" && !noToken && !headers.authorization && e.ADMIN_TOKEN ? { authorization: `Bearer ${e.ADMIN_TOKEN}` } : {};
  return worker.fetch(new Request(`${URL_BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...claimToken, ...headers }, body: JSON.stringify(body) }), e);
};
const SETUP = "/api/admin/setup";

test("before an admin exists the wizard status shows only what is needed to start", async () => {
  const e = env();
  const body = await (await get(e, SETUP, await as("first@example.com"))).json();
  assert.deepEqual(body, { accessConfigured: true, signedIn: true, email: "first@example.com", hasAdmin: false, isAdmin: false });
  const anonymous = await (await get(e, SETUP)).json();
  assert.deepEqual(anonymous, { accessConfigured: true, signedIn: false, email: null, hasAdmin: false, isAdmin: false });
});

test("without Access configured the wizard says so and nobody can claim an account", async () => {
  const e = env({ CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: "" });
  assert.equal((await (await get(e, SETUP, await as("first@example.com"))).json()).accessConfigured, false);
  const claim = await post(e, SETUP, { action: "claim" }, await as("first@example.com"));
  assert.equal(claim.status, 409);
});

test("the first person who comes through Access claims the first admin account, once", async () => {
  const e = env();
  const first = await post(e, SETUP, { action: "claim" }, await as("First@Example.com"));
  assert.equal(first.status, 201);
  assert.deepEqual(await first.json(), { ok: true, email: "first@example.com" });
  const second = await post(e, SETUP, { action: "claim" }, await as("second@example.com"));
  assert.equal(second.status, 409);
  const rows = e.DB.raw.prepare("SELECT email FROM admin_accounts").all();
  assert.deepEqual(rows.map((r) => r.email), ["first@example.com"]);
});

test("claiming needs a verified Access identity, not a header", async () => {
  const e = env();
  assert.equal((await post(e, SETUP, { action: "claim" })).status, 403);
  assert.equal((await post(e, SETUP, { action: "claim" }, { "cf-access-authenticated-user-email": "attacker@example.com" })).status, 403);
  const forged = (await as("attacker@example.com"))["cf-access-jwt-assertion"].replace(/\.[^.]+$/, ".AAAA");
  assert.equal((await post(e, SETUP, { action: "claim" }, { "cf-access-jwt-assertion": forged })).status, 403);
  assert.equal(e.DB.raw.prepare("SELECT COUNT(*) AS n FROM admin_accounts").get().n, 0);
});

test("an admin account opens the admin API through Access; another Access user and a header do not", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  assert.equal((await get(e, "/api/admin/queue", await as("admin@example.com"))).status, 200);
  assert.equal((await get(e, "/api/admin/queue", await as("other@example.com"))).status, 401);
  assert.equal((await get(e, "/api/admin/queue", { "cf-access-authenticated-user-email": "admin@example.com" })).status, 401);
  assert.equal((await get(e, "/api/admin/queue")).status, 401);
});

test("ADMIN_TOKEN keeps working, before and after an admin account exists", async () => {
  const e = env({ ADMIN_TOKEN: "t".repeat(40) });
  const bearer = { authorization: `Bearer ${"t".repeat(40)}` };
  assert.equal((await get(e, "/api/admin/queue", bearer)).status, 200);
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  assert.equal((await get(e, "/api/admin/queue", bearer)).status, 200);
});

test("only an admin sees the list of admins and can add or remove one", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  const stranger = await (await get(e, SETUP, await as("other@example.com"))).json();
  assert.equal(stranger.admins, undefined);
  assert.equal(stranger.hasAdmin, true);
  assert.equal(stranger.isAdmin, false);
  assert.equal((await post(e, SETUP, { action: "add", email: "x@example.com" }, await as("other@example.com"))).status, 401);
  assert.equal((await post(e, SETUP, { action: "add", email: "x@example.com" })).status, 401);

  const admin = await as("admin@example.com");
  assert.equal((await post(e, SETUP, { action: "add", email: " Second@Example.com " }, admin)).status, 200);
  assert.equal((await post(e, SETUP, { action: "add", email: "second@example.com" }, admin)).status, 200, "adding twice is fine");
  const listed = await (await get(e, SETUP, admin)).json();
  assert.deepEqual(listed.admins.map((a) => a.email), ["admin@example.com", "second@example.com"]);
  assert.equal(listed.isAdmin, true);
  // The new admin can sign in.
  assert.equal((await get(e, "/api/admin/queue", await as("second@example.com"))).status, 200);
  assert.equal((await post(e, SETUP, { action: "remove", email: "second@example.com" }, admin)).status, 200);
  assert.equal((await get(e, "/api/admin/queue", await as("second@example.com"))).status, 401);
});

test("the last admin account cannot be removed, and a missing one is reported", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  const admin = await as("admin@example.com");
  assert.equal((await post(e, SETUP, { action: "remove", email: "admin@example.com" }, admin)).status, 409);
  assert.equal((await post(e, SETUP, { action: "remove", email: "nobody@example.com" }, admin)).status, 404);
  assert.equal(e.DB.raw.prepare("SELECT COUNT(*) AS n FROM admin_accounts").get().n, 1);
});

test("bad input to the wizard is refused", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  const admin = await as("admin@example.com");
  for (const body of [{ action: "nope" }, {}, { action: "add" }, { action: "add", email: "not-an-address" }, { action: "add", email: 5 }, { action: "add", email: `${"a".repeat(250)}@example.com` }]) {
    assert.equal((await post(e, SETUP, body, admin)).status, 400, JSON.stringify(body));
  }
  const notJson = await worker.fetch(new Request(`${URL_BASE}${SETUP}`, { method: "POST", headers: { ...admin, "content-type": "application/json" }, body: "{" }), e);
  assert.equal(notJson.status, 400);
});

test("a database that cannot answer never grants admin access", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  e.DB.raw.exec("DROP TABLE admin_accounts");
  assert.equal((await get(e, "/api/admin/queue", await as("admin@example.com"))).status, 401);
});

const rawPost = (e, path, body, headers) => worker.fetch(new Request(`${URL_BASE}${path}`, { method: "POST", headers, body }), e);

test("a change through Access must come from the site's own page, not from another site", async () => {
  const e = env();
  const access = await as("admin@example.com");
  // A form on another site can only send these simple requests, and the browser attaches the cookie.
  const text = await rawPost(e, SETUP, JSON.stringify({ action: "claim" }), { ...access, "content-type": "text/plain" });
  assert.equal(text.status, 403, "text/plain");
  const form = await rawPost(e, SETUP, "action=claim", { ...access, "content-type": "application/x-www-form-urlencoded" });
  assert.equal(form.status, 403, "form");
  assert.equal((await post(e, SETUP, { action: "claim" }, { ...access, "no-token": true, "sec-fetch-site": "cross-site" })).status, 403, "cross-site fetch");
  assert.equal((await post(e, SETUP, { action: "claim" }, { ...access, "no-token": true, origin: "https://attacker.example" })).status, 403, "foreign origin");
  assert.equal(e.DB.raw.prepare("SELECT COUNT(*) AS n FROM admin_accounts").get().n, 0);
  assert.equal((await post(e, SETUP, { action: "claim" }, { ...access, origin: URL_BASE, "sec-fetch-site": "same-origin" })).status, 201, "the page itself");
  // The same for what an admin can change afterwards.
  for (const headers of [{ "content-type": "text/plain" }, { "sec-fetch-site": "cross-site" }, { origin: "https://attacker.example" }]) {
    const attempt = await rawPost(e, SETUP, JSON.stringify({ action: "add", email: "attacker@example.com" }), { ...access, "content-type": "application/json", ...headers });
    assert.equal(attempt.status, 403, JSON.stringify(headers));
  }
  const review = await rawPost(e, "/api/admin/review/1", JSON.stringify({ action: "reject" }), { ...access, "content-type": "text/plain" });
  assert.equal(review.status, 401, "the review API too");
  assert.deepEqual(e.DB.raw.prepare("SELECT email FROM admin_accounts").all().map((r) => r.email), ["admin@example.com"]);
});

test("a Bearer token is not an ambient credential and needs no origin check", async () => {
  const e = env({ ADMIN_TOKEN: "t".repeat(40) });
  const bearer = { authorization: `Bearer ${"t".repeat(40)}` };
  const added = await rawPost(e, SETUP, JSON.stringify({ action: "add", email: "a@example.com" }), { ...bearer, "content-type": "text/plain" });
  assert.equal(added.status, 200);
});

test("an admin cannot remove their own account, but can remove another", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  const admin = await as("admin@example.com");
  await post(e, SETUP, { action: "add", email: "second@example.com" }, admin);
  const own = await post(e, SETUP, { action: "remove", email: "admin@example.com" }, admin);
  assert.equal(own.status, 409);
  assert.match((await own.json()).error, /eget/);
  assert.equal((await post(e, SETUP, { action: "remove", email: "second@example.com" }, admin)).status, 200);
});

test("the holder of ADMIN_TOKEN can add and remove accounts, also before any exists", async () => {
  const e = env({ ADMIN_TOKEN: "t".repeat(40) });
  const bearer = { authorization: `Bearer ${"t".repeat(40)}` };
  const status = await (await get(e, SETUP, bearer)).json();
  assert.equal(status.isAdmin, true);
  assert.equal(status.hasAdmin, false);
  assert.deepEqual(status.admins, []);
  assert.equal((await post(e, SETUP, { action: "add", email: "one@example.com" }, bearer)).status, 200);
  assert.equal((await post(e, SETUP, { action: "add", email: "two@example.com" }, bearer)).status, 200);
  assert.equal(e.DB.raw.prepare("SELECT created_by FROM admin_accounts WHERE email = 'one@example.com'").get().created_by, "token");
  assert.equal((await post(e, SETUP, { action: "remove", email: "one@example.com" }, bearer)).status, 200);
  assert.equal((await post(e, SETUP, { action: "remove", email: "two@example.com" }, bearer)).status, 409, "the last one stays");
});

test("a signed-in person without an admin account is told so by the status, and nothing more", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  assert.deepEqual(await (await get(e, SETUP, await as("other@example.com"))).json(), {
    accessConfigured: true,
    signedIn: true,
    email: "other@example.com",
    hasAdmin: true,
    isAdmin: false,
  });
});

test("the wizard status says so when the admin table is missing, instead of failing without a message", async () => {
  const e = env();
  e.DB.raw.exec("DROP TABLE admin_accounts");
  const response = await get(e, SETUP, await as("admin@example.com"));
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /migreringarna/);
});

test("an admin removed between the check and the change cannot add or remove an account", async () => {
  for (const action of ["add", "remove"]) {
    const e = env();
    await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
    await post(e, SETUP, { action: "add", email: "second@example.com" }, await as("admin@example.com"));
    const real = e.DB.prepare;
    // The caller's row disappears just before the mutating statement runs.
    e.DB.prepare = (sql) => {
      if (/^(INSERT OR IGNORE INTO|DELETE FROM) admin_accounts/.test(sql)) e.DB.raw.prepare("DELETE FROM admin_accounts WHERE email = 'second@example.com'").run();
      return real(sql);
    };
    e.DB.raw.prepare("INSERT OR IGNORE INTO admin_accounts (email, created_at, created_by) VALUES ('victim@example.com', 'x', 'x')").run();
    const res = await post(e, SETUP, { action, email: action === "add" ? "late@example.com" : "victim@example.com" }, await as("second@example.com"));
    assert.equal(res.status, 401, action);
    const rows = e.DB.raw.prepare("SELECT email FROM admin_accounts ORDER BY email").all().map((r) => r.email);
    assert.deepEqual(rows, ["admin@example.com", "victim@example.com"], action);
  }
});

const STATE_QUERY = /^SELECT EXISTS/;
const failing = (e, pattern) => {
  const real = e.DB.prepare;
  e.DB.prepare = (sql) => (pattern.test(sql) ? { bind: () => ({ first: async () => { throw new Error("D1 down"); }, all: async () => { throw new Error("D1 down"); } }) } : real(sql));
};

test("an account that was added is reported as added even if the next read fails", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  failing(e, STATE_QUERY);
  const res = await post(e, SETUP, { action: "add", email: "carol@example.com" }, await as("admin@example.com"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, email: "carol@example.com", added: true });
  assert.ok(e.DB.raw.prepare("SELECT 1 FROM admin_accounts WHERE email = 'carol@example.com'").get());
});

test("a change whose result cannot be read afterwards answers 503, not 401", async () => {
  const token = "t".repeat(40);
  const e = env({ ADMIN_TOKEN: token });
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  failing(e, STATE_QUERY);
  // Removing the last one changes nothing and needs the read to tell why.
  const res = await post(e, SETUP, { action: "remove", email: "admin@example.com" }, { authorization: `Bearer ${token}` });
  assert.notEqual(res.status, 401);
  assert.equal(res.status, 503);
});

test("adding an account that exists is 200 from the write itself, even if reads fail", async () => {
  const token = "t".repeat(40);
  const e = env({ ADMIN_TOKEN: token });
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  failing(e, STATE_QUERY);
  const res = await post(e, SETUP, { action: "add", email: "admin@example.com" }, { authorization: `Bearer ${token}` });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, email: "admin@example.com", added: false });
});

test("an add by a caller who was not an admin when the write ran is 401, even if the target exists and the caller is back afterwards", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  await post(e, SETUP, { action: "add", email: "second@example.com" }, await as("admin@example.com"));
  const real = e.DB.prepare;
  let removed = false;
  e.DB.prepare = (sql) => {
    if (/^INSERT OR IGNORE INTO admin_accounts/.test(sql)) {
      e.DB.raw.prepare("DELETE FROM admin_accounts WHERE email = 'second@example.com'").run();
      removed = true;
    } else if (removed && /^SELECT/.test(sql)) {
      // Any read after the write would see the caller restored.
      e.DB.raw.prepare("INSERT OR IGNORE INTO admin_accounts (email, created_at, created_by) VALUES ('second@example.com', 'x', 'x')").run();
    }
    return real(sql);
  };
  const res = await post(e, SETUP, { action: "add", email: "admin@example.com" }, await as("second@example.com"));
  assert.equal(res.status, 401);
});

test("an admin list that cannot be read gives 503 in the wizard status", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  const real = e.DB.prepare;
  e.DB.prepare = (sql) => (/ORDER BY email/.test(sql) ? { all: async () => { throw new Error("D1 down"); } } : real(sql));
  const res = await get(e, SETUP, await as("admin@example.com"));
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /Adminkonton/);
});

test("with ACCESS_FIRST_ADMIN set only that address can create the first account", async () => {
  const e = env({ ACCESS_FIRST_ADMIN: " Boss@Example.com " });
  const other = await post(e, SETUP, { action: "claim" }, await as("other@example.com"));
  assert.equal(other.status, 403);
  assert.equal(e.DB.raw.prepare("SELECT COUNT(*) AS n FROM admin_accounts").get().n, 0);
  const boss = await post(e, SETUP, { action: "claim" }, await as("boss@example.com"));
  assert.equal(boss.status, 201);
  // A value that is not an address locks the claim for everyone instead of opening it.
  const broken = env({ ACCESS_FIRST_ADMIN: "not-an-address" });
  assert.equal((await post(broken, SETUP, { action: "claim" }, await as("boss@example.com"))).status, 403);
});

test("without ACCESS_FIRST_ADMIN the first account needs ADMIN_TOKEN as well as an Access identity", async () => {
  const e = env();
  const noToken = await post(e, SETUP, { action: "claim" }, { ...(await as("anyone@example.com")), "no-token": true });
  assert.equal(noToken.status, 403);
  const wrong = await post(e, SETUP, { action: "claim" }, { ...(await as("anyone@example.com")), authorization: `Bearer ${"x".repeat(40)}` });
  assert.equal(wrong.status, 403);
  assert.equal(e.DB.raw.prepare("SELECT COUNT(*) AS n FROM admin_accounts").get().n, 0);
  assert.equal((await post(e, SETUP, { action: "claim" }, await as("anyone@example.com"))).status, 201);
  // A designated first admin does not need the token, and the token does not replace the designation.
  const d = env({ ACCESS_FIRST_ADMIN: "boss@example.com" });
  assert.equal((await post(d, SETUP, { action: "claim" }, { ...(await as("boss@example.com")), "no-token": true })).status, 201);
  const d2 = env({ ACCESS_FIRST_ADMIN: "boss@example.com" });
  assert.equal((await post(d2, SETUP, { action: "claim" }, await as("other@example.com"))).status, 403);
});
