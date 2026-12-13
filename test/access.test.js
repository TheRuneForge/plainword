import assert from "node:assert/strict";
import test from "node:test";
import { accessConfigured, accessIdentity, resetAccessKeyCache } from "../src/access.js";
import { AUD, TEAM, accessEnv, keysFetch, makeKey, requestWith, sign } from "./helpers/access-fixture.js";

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const identity = (token, env = accessEnv, fetchImpl, now = NOW) => accessIdentity(requestWith(token), env, { now, fetchImpl, });

test.beforeEach(() => resetAccessKeyCache());

test("a token signed by the team's key, for this application, gives the lower-cased e-mail address", async () => {
  const key = await makeKey();
  const token = await sign(key, {}, { now: NOW });
  assert.deepEqual(await identity(token, accessEnv, keysFetch([key])), { email: "admin@example.com" });
});

test("the keys are fetched from the team domain and cached", async () => {
  const key = await makeKey();
  const fetchImpl = keysFetch([key]);
  const token = await sign(key, {}, { now: NOW });
  await identity(token, accessEnv, fetchImpl);
  await identity(token, accessEnv, fetchImpl);
  assert.deepEqual(fetchImpl.calls, [`https://${TEAM}/cdn-cgi/access/certs`]);
});

test("Access that is not configured, or a request without a token, gives no identity", async () => {
  const key = await makeKey();
  const token = await sign(key, {}, { now: NOW });
  for (const env of [{}, { CF_ACCESS_TEAM_DOMAIN: TEAM }, { CF_ACCESS_AUD: AUD }, { CF_ACCESS_TEAM_DOMAIN: "evil.example.com", CF_ACCESS_AUD: AUD }, { CF_ACCESS_TEAM_DOMAIN: `x.${TEAM}.evil.com`, CF_ACCESS_AUD: AUD }]) {
    assert.equal(accessConfigured(env), false, JSON.stringify(env));
    assert.equal(await identity(token, env, keysFetch([key])), null);
  }
  assert.equal(await identity(null, accessEnv, keysFetch([key])), null);
});

test("a header with the e-mail address but no token is not an identity", async () => {
  const request = new Request("https://terms.example.com/", { headers: { "cf-access-authenticated-user-email": "admin@example.com" } });
  assert.equal(await accessIdentity(request, accessEnv, { now: NOW, fetchImpl: keysFetch([]) }), null);
});

test("every way a token can be wrong gives no identity", async () => {
  const key = await makeKey();
  const other = await makeKey(key.kid);
  const seconds = Math.floor(NOW / 1000);
  const cases = {
    "another audience": await sign(key, { aud: ["b".repeat(64)] }, { now: NOW }),
    "a string audience that is not ours": await sign(key, { aud: "b".repeat(64) }, { now: NOW }),
    "another issuer": await sign(key, { iss: "https://other.cloudflareaccess.com" }, { now: NOW }),
    "expired": await sign(key, { exp: seconds - 3600 }, { now: NOW }),
    "not yet valid": await sign(key, { nbf: seconds + 3600 }, { now: NOW }),
    "no expiry": await sign(key, { exp: undefined }, { now: NOW }),
    "no e-mail address": await sign(key, { email: undefined }, { now: NOW }),
    "an e-mail address that is not one": await sign(key, { email: "admin" }, { now: NOW }),
    "an address the account API would refuse": await sign(key, { email: "a@b" }, { now: NOW }),
    "an address with a space": await sign(key, { email: "a b@example.com" }, { now: NOW }),
    "an address that is too long": await sign(key, { email: `${"a".repeat(250)}@example.com` }, { now: NOW }),
    "the none algorithm": await sign(key, {}, { now: NOW, header: { alg: "none" } }),
    "a symmetric algorithm": await sign(key, {}, { now: NOW, header: { alg: "HS256" } }),
    "an unknown key id": await sign(key, {}, { now: NOW, header: { kid: "other" } }),
    "no key id": await sign(key, {}, { now: NOW, header: { kid: undefined } }),
    "a signature from another key": await sign(other, {}, { now: NOW }),
    "garbage": "not.a.token",
    "two parts": "a.b",
  };
  for (const [name, token] of Object.entries(cases)) {
    assert.equal(await identity(token, accessEnv, keysFetch([key])), null, name);
    resetAccessKeyCache();
  }
});

test("a token with a changed payload no longer matches its signature", async () => {
  const key = await makeKey();
  const [head, , signature] = (await sign(key, {}, { now: NOW })).split(".");
  const forged = Buffer.from(JSON.stringify({ aud: [AUD], iss: `https://${TEAM}`, email: "attacker@example.com", exp: Math.floor(NOW / 1000) + 3600 })).toString("base64url");
  assert.equal(await identity(`${head}.${forged}.${signature}`, accessEnv, keysFetch([key])), null);
});

test("a small clock difference is tolerated, a large one is not", async () => {
  const key = await makeKey();
  const seconds = Math.floor(NOW / 1000);
  assert.ok(await identity(await sign(key, { exp: seconds - 30 }, { now: NOW }), accessEnv, keysFetch([key])));
  assert.equal(await identity(await sign(key, { exp: seconds - 120 }, { now: NOW }), accessEnv, keysFetch([key])), null);
});

test("keys that cannot be fetched give no identity and never throw", async () => {
  const key = await makeKey();
  const token = await sign(key, {}, { now: NOW });
  assert.equal(await identity(token, accessEnv, keysFetch([key], { status: 500 })), null);
  resetAccessKeyCache();
  let calls = 0;
  assert.equal(await identity(token, accessEnv, async () => { calls++; throw new Error("offline"); }), null);
  assert.equal(calls, 1, "the throwing fetch was really called");
});

test("an answer without a key list does not replace the keys that work", async () => {
  const key = await makeKey();
  let body = { keys: [key.jwk] };
  const fetchImpl = async () => new Response(JSON.stringify(body));
  assert.ok(await identity(await sign(key, {}, { now: NOW }), accessEnv, fetchImpl, NOW));
  body = {};
  const later = NOW + 3_700_000;
  assert.ok(await identity(await sign(key, {}, { now: later }), accessEnv, fetchImpl, later), "{} keeps the old keys");
  body = { keys: "nope" };
  const again = later + 61_000;
  assert.ok(await identity(await sign(key, {}, { now: again }), accessEnv, fetchImpl, again), "a non-array keeps them too");
  body = { keys: [] };
  const last = again + 61_000;
  assert.equal(await identity(await sign(key, {}, { now: last }), accessEnv, fetchImpl, last), null, "an explicit empty list replaces them");
});

test("a token with an unknown key id fetches the keys again at most once a minute", async () => {
  const key = await makeKey();
  const fetchImpl = keysFetch([key]);
  const unknown = await sign(key, {}, { now: NOW, header: { kid: "rotated" } });
  await identity(unknown, accessEnv, fetchImpl, NOW);
  await identity(unknown, accessEnv, fetchImpl, NOW + 5_000);
  assert.equal(fetchImpl.calls.length, 1, "no new fetch within a minute");
  await identity(unknown, accessEnv, fetchImpl, NOW + 61_000);
  assert.equal(fetchImpl.calls.length, 2, "one more after the minute");
});

test("a failed fetch is not repeated on every request, is retried after 30 seconds, and the cache recovers", async () => {
  const key = await makeKey();
  const token = await sign(key, {}, { now: NOW });
  const calls = [];
  let down = true;
  const fetchImpl = async (url) => {
    calls.push(url);
    if (down) throw new Error("offline");
    return new Response(JSON.stringify({ keys: [key.jwk] }));
  };
  assert.equal(await identity(token, accessEnv, fetchImpl, NOW), null);
  for (let i = 1; i <= 5; i++) assert.equal(await identity(token, accessEnv, fetchImpl, NOW + i * 1000), null);
  assert.equal(calls.length, 1, "six requests within 30 seconds, one fetch");
  down = false;
  assert.deepEqual(await identity(token, accessEnv, fetchImpl, NOW + 31_000), { email: "admin@example.com" });
  assert.equal(calls.length, 2);
});

test("requests that arrive while the keys are being fetched share one fetch", async () => {
  const key = await makeKey();
  const token = await sign(key, {}, { now: NOW });
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    await new Promise((done) => { setTimeout(done, 20); });
    return new Response(JSON.stringify({ keys: [key.jwk] }));
  };
  const results = await Promise.all(Array.from({ length: 8 }, () => identity(token, accessEnv, fetchImpl)));
  assert.equal(calls, 1);
  assert.ok(results.every((r) => r?.email === "admin@example.com"));
});

test("the keys are fetched again after an hour, and a rotated key is found after a minute", async () => {
  const first = await makeKey("old");
  const second = await makeKey("new");
  let served = [first];
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return new Response(JSON.stringify({ keys: served.map((k) => k.jwk) }));
  };
  const oldToken = await sign(first, {}, { now: NOW });
  const newToken = await sign(second, {}, { now: NOW });
  assert.ok(await identity(oldToken, accessEnv, fetchImpl, NOW));
  served = [second];
  assert.equal(await identity(newToken, accessEnv, fetchImpl, NOW + 10_000), null, "inside the minute the new key is not looked for");
  assert.ok(await identity(newToken, accessEnv, fetchImpl, NOW + 61_000), "after the minute it is");
  assert.equal(await identity(oldToken, accessEnv, fetchImpl, NOW + 62_000), null, "the old key left with the rotation");
  const calls1 = calls.length;
  await identity(newToken, accessEnv, fetchImpl, NOW + 61_000 + 3_601_000);
  assert.equal(calls.length, calls1 + 1, "one more fetch once the hour has passed");
});

test("keys that cannot be renewed after an hour are kept, so a short outage does not lock admins out", async () => {
  const key = await makeKey();
  let down = false;
  const fetchImpl = async () => {
    if (down) throw new Error("offline");
    return new Response(JSON.stringify({ keys: [key.jwk] }));
  };
  const later = NOW + 3_700_000;
  const token = await sign(key, {}, { now: later });
  assert.ok(await identity(await sign(key, {}, { now: NOW }), accessEnv, fetchImpl, NOW));
  down = true;
  assert.ok(await identity(token, accessEnv, fetchImpl, later), "the old keys still verify");
});

test("keys that cannot be renewed stop working six hours after they expire", async () => {
  const key = await makeKey();
  let down = false;
  const fetchImpl = async () => {
    if (down) throw new Error("offline");
    return new Response(JSON.stringify({ keys: [key.jwk] }));
  };
  assert.ok(await identity(await sign(key, {}, { now: NOW }), accessEnv, fetchImpl, NOW));
  down = true;
  const within = NOW + 3_600_000 + 5 * 3_600_000;
  assert.ok(await identity(await sign(key, {}, { now: within }), accessEnv, fetchImpl, within), "still trusted just inside the limit");
  const beyond = NOW + 3_600_000 + 7 * 3_600_000;
  assert.equal(await identity(await sign(key, {}, { now: beyond }), accessEnv, fetchImpl, beyond), null, "dropped after it");
});

test("CF_ACCESS_AUD may list several audience tags, and a token for any of them is accepted", async () => {
  const key = await makeKey();
  const other = "b".repeat(64);
  const env = { CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: ` ${AUD} , ${other} ` };
  assert.equal(accessConfigured(env), true);
  for (const aud of [[AUD], [other], other, ["c".repeat(64), other]]) {
    const token = await sign(key, { aud }, { now: NOW });
    assert.deepEqual(await identity(token, env, keysFetch([key])), { email: "admin@example.com" }, JSON.stringify(aud));
  }
  const stranger = await sign(key, { aud: ["c".repeat(64)] }, { now: NOW });
  assert.equal(await identity(stranger, env, keysFetch([key])), null);
});

test("an CF_ACCESS_AUD list with a malformed or surplus tag leaves Access unconfigured", async () => {
  const key = await makeKey();
  const token = await sign(key, {}, { now: NOW });
  for (const aud of [`${AUD},not-hex`, `${AUD},${"A".repeat(64)}`, Array(11).fill(AUD).join(","), " , "]) {
    const env = { CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: aud };
    assert.equal(accessConfigured(env), false, aud);
    assert.equal(await identity(token, env, keysFetch([key])), null);
  }
});

test("a token audience matches a listed tag exactly, never as text, a number or part of the list", async () => {
  const key = await makeKey();
  const other = "b".repeat(64);
  const env = { CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: `${AUD},${other}` };
  for (const aud of [[`${AUD},${other}`], `${AUD},${other}`, [` ${AUD}`], [AUD.slice(1)], [123], [null], null, [], {}]) {
    const token = await sign(key, { aud }, { now: NOW });
    assert.equal(await identity(token, env, keysFetch([key])), null, JSON.stringify(aud));
  }
});

test("the Worker reads only the CF_ACCESS_ names, not the former ACCESS_ names", async () => {
  const key = await makeKey();
  const token = await sign(key, {}, { now: NOW });
  const old = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
  assert.equal(accessConfigured(old), false);
  assert.equal(await identity(token, old, keysFetch([key])), null);
  assert.equal(accessConfigured(accessEnv), true);
  assert.deepEqual(Object.keys(accessEnv).sort(), ["CF_ACCESS_AUD", "CF_ACCESS_TEAM_DOMAIN"]);
});
