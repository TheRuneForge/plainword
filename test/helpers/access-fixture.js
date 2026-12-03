// Test helpers for Cloudflare Access: a key pair, signed tokens, and a fetch that serves the keys.
export const TEAM = "myteam.cloudflareaccess.com";
export const AUD = "a".repeat(64);

export async function makeKey(kid = "key-1") {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { kid, privateKey: pair.privateKey, jwk: { ...jwk, kid } };
}

const enc = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

export async function sign(key, claims = {}, { header = {}, now = Date.now() } = {}) {
  const seconds = Math.floor(now / 1000);
  const payload = { aud: [AUD], iss: `https://${TEAM}`, email: "Admin@Example.com", iat: seconds, exp: seconds + 3600, ...claims };
  const head = { alg: "RS256", kid: key.kid, typ: "JWT", ...header };
  const input = `${enc(head)}.${enc(payload)}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key.privateKey, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(signature).toString("base64url")}`;
}

// A fetch that answers the Access keys request and counts how often it was asked.
export function keysFetch(keys, { status = 200 } = {}) {
  const fetchImpl = async (url) => {
    fetchImpl.calls.push(String(url));
    return new Response(JSON.stringify({ keys: keys.map((k) => k.jwk) }), { status });
  };
  fetchImpl.calls = [];
  return fetchImpl;
}

export const accessEnv = { CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: AUD };
export const requestWith = (token, init = {}) =>
  new Request("https://terms.example.com/api/admin/setup", { ...init, headers: { ...(token ? { "cf-access-jwt-assertion": token } : {}), ...(init.headers ?? {}) } });
