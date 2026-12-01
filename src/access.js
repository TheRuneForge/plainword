// Cloudflare Access: the identity of the person who reached /admin.
//
// Access puts a signed JWT in the Cf-Access-Jwt-Assertion header. The Worker never trusts the
// header (or Cf-Access-Authenticated-User-Email) as it is: it checks the signature against the
// team's public keys, that the token was issued to this application (aud), by this team (iss),
// and that it has not expired. A request that did not pass through Access has no valid token.
const TEAM_DOMAIN = /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/;
const KEYS_TTL_MS = 60 * 60 * 1000;
const KEYS_REFETCH_MS = 60 * 1000;
const LEEWAY_S = 60;
const keyCache = new Map(); // team domain -> { fetchedAt, keys: Map(kid -> CryptoKey) }

const teamDomain = (env) => String(env?.ACCESS_TEAM_DOMAIN ?? "").trim().toLowerCase();
const audience = (env) => String(env?.ACCESS_AUD ?? "").trim();

export function accessConfigured(env) {
  return TEAM_DOMAIN.test(teamDomain(env)) && audience(env) !== "";
}

function base64url(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function decodePart(part) {
  return JSON.parse(new TextDecoder().decode(base64url(part)));
}

async function fetchKeys(team, fetchImpl) {
  const response = await fetchImpl(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`Access keys: HTTP ${response.status}`);
  const { keys } = await response.json();
  const imported = new Map();
  for (const jwk of Array.isArray(keys) ? keys : []) {
    if (jwk?.kty !== "RSA" || typeof jwk.kid !== "string") continue;
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    imported.set(jwk.kid, key);
  }
  return imported;
}

// The key for a kid. The keys are cached for an hour; an unknown kid causes one new fetch per
// minute at most, so a token with a made-up kid cannot make the Worker fetch on every request.
async function keyFor(team, kid, now, fetchImpl) {
  let entry = keyCache.get(team);
  const stale = !entry || now - entry.fetchedAt > KEYS_TTL_MS;
  const unknownAndDue = entry && !entry.keys.has(kid) && now - entry.fetchedAt > KEYS_REFETCH_MS;
  if (stale || unknownAndDue) {
    entry = { fetchedAt: now, keys: await fetchKeys(team, fetchImpl) };
    keyCache.set(team, entry);
  }
  return entry.keys.get(kid) ?? null;
}

export function resetAccessKeyCache() {
  keyCache.clear();
}

// The verified identity ({ email }) of the request, or null when Access is not configured, the
// header is missing, or anything about the token is wrong. It never throws.
export async function accessIdentity(request, env, { now = Date.now(), fetchImpl = fetch } = {}) {
  if (!accessConfigured(env)) return null;
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const header = decodePart(parts[0]);
    if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
    const team = teamDomain(env);
    const key = await keyFor(team, header.kid, now, fetchImpl);
    if (!key) return null;
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, base64url(parts[2]), signed))) return null;
    const claims = decodePart(parts[1]);
    const seconds = Math.floor(now / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(audience(env))) return null;
    if (claims.iss !== `https://${team}`) return null;
    if (typeof claims.exp !== "number" || claims.exp + LEEWAY_S < seconds) return null;
    if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf - LEEWAY_S > seconds)) return null;
    if (typeof claims.email !== "string" || !claims.email.includes("@")) return null;
    return { email: claims.email.trim().toLowerCase() };
  } catch {
    return null;
  }
}
