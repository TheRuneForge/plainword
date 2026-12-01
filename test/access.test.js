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
  for (const env of [{}, { ACCESS_TEAM_DOMAIN: TEAM }, { ACCESS_AUD: AUD }, { ACCESS_TEAM_DOMAIN: "evil.example.com", ACCESS_AUD: AUD }, { ACCESS_TEAM_DOMAIN: `x.${TEAM}.evil.com`, ACCESS_AUD: AUD }]) {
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
  assert.equal(await identity(token, accessEnv, async () => { throw new Error("offline"); }), null);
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
