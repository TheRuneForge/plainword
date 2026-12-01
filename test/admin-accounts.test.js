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

const env = (extra = {}) => ({ DB: memoryD1(), ASSETS: { fetch: async () => new Response("asset") }, ...accessEnv, ...extra });
const as = async (email, headers = {}) => ({ "cf-access-jwt-assertion": await sign(key, { email }), ...headers });
const get = (e, path, headers) => worker.fetch(new Request(`${URL_BASE}${path}`, { headers }), e);
const post = (e, path, body, headers = {}) =>
  worker.fetch(new Request(`${URL_BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }), e);
const SETUP = "/api/admin/setup";

test("before an admin exists the wizard status shows only what is needed to start", async () => {
  const e = env();
  const body = await (await get(e, SETUP, await as("first@example.com"))).json();
  assert.deepEqual(body, { accessConfigured: true, signedIn: true, email: "first@example.com", hasAdmin: false, isAdmin: false });
  const anonymous = await (await get(e, SETUP)).json();
  assert.deepEqual(anonymous, { accessConfigured: true, signedIn: false, email: null, hasAdmin: false, isAdmin: false });
});

test("without Access configured the wizard says so and nobody can claim an account", async () => {
  const e = env({ ACCESS_TEAM_DOMAIN: "", ACCESS_AUD: "" });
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
  const notJson = await worker.fetch(new Request(`${URL_BASE}${SETUP}`, { method: "POST", headers: admin, body: "{" }), e);
  assert.equal(notJson.status, 400);
});

test("a database that cannot answer never grants admin access", async () => {
  const e = env();
  await post(e, SETUP, { action: "claim" }, await as("admin@example.com"));
  e.DB.raw.exec("DROP TABLE admin_accounts");
  assert.equal((await get(e, "/api/admin/queue", await as("admin@example.com"))).status, 401);
});
