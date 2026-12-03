// Cloudflare Access: the identity of the person who reached /admin.
//
// Access puts a signed JWT in the Cf-Access-Jwt-Assertion header. The Worker never trusts the
// header (or Cf-Access-Authenticated-User-Email) as it is: it checks the signature against the
// team's public keys, that the token was issued to this application (aud), by this team (iss),
// and that it has not expired. A request that did not pass through Access has no valid token.
const TEAM_DOMAIN = /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/;
const KEYS_TTL_MS = 60 * 60 * 1000;
const KEYS_REFETCH_MS = 60 * 1000; // between two fetches because of an unknown key id
const KEYS_RETRY_MS = 30 * 1000; // after a fetch that failed
const KEYS_MAX_STALE_MS = 6 * 60 * 60 * 1000; // keys that cannot be renewed are dropped this long after they expire
const LEEWAY_S = 60;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The one rule for an admin e-mail address, shared by the token check and the account API, so an
// address that can sign in can also be added and removed.
export function cleanEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}
// team domain -> { keys: Map(kid -> CryptoKey), expiresAt, nextFetchAt, pending: Promise }
const keyCache = new Map();

const teamDomain = (env) => String(env?.CF_ACCESS_TEAM_DOMAIN ?? "").trim().toLowerCase();
// CF_ACCESS_AUD holds one audience tag, or several separated by commas: the custom domain, the
// workers.dev address and the previews can each be covered by a different Access application
// (hostname, Worker or account policy), and each application signs its tokens with its own tag.
const AUD_TAG = /^[a-f0-9]{16,128}$/;
const MAX_AUDIENCES = 10;
const audiences = (env) => {
  const tags = String(env?.CF_ACCESS_AUD ?? "").split(",").map((tag) => tag.trim()).filter(Boolean);
  return tags.length <= MAX_AUDIENCES && tags.every((tag) => AUD_TAG.test(tag)) ? tags : [];
};

export function accessConfigured(env) {
  return TEAM_DOMAIN.test(teamDomain(env)) && audiences(env).length > 0;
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
  // An answer without a key list is not an empty key set: keep what works rather than lock everyone out.
  if (!Array.isArray(keys)) throw new Error("Access keys: no key list");
  const imported = new Map();
  for (const jwk of keys) {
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

// The key for a kid. The keys are cached for an hour. An unknown kid causes a new fetch once a
// minute at most, and a fetch that failed is tried again after 30 seconds, so a token with a made-up
// kid cannot make the Worker fetch on every request, whether the fetch works or not. Requests that
// arrive while a fetch is under way wait for that one. Keys that could not be renewed are kept for six hours after they expire.
async function keyFor(team, kid, now, fetchImpl) {
  let entry = keyCache.get(team);
  // Keys that could not be renewed are trusted for a while, not for ever: a retired key must stop working.
  if (entry && entry.expiresAt && now > entry.expiresAt + KEYS_MAX_STALE_MS) {
    entry = { keys: new Map(), expiresAt: 0, nextFetchAt: entry.nextFetchAt, pending: null };
    keyCache.set(team, entry);
  }
  const wanted = !entry || now > entry.expiresAt || !entry.keys.has(kid);
  if (wanted && (!entry || now >= entry.nextFetchAt)) {
    const next = { keys: entry?.keys ?? new Map(), expiresAt: entry?.expiresAt ?? 0, nextFetchAt: now + KEYS_RETRY_MS, pending: null };
    next.pending = fetchKeys(team, fetchImpl).then(
      (keys) => {
        next.keys = keys;
        next.expiresAt = now + KEYS_TTL_MS;
        next.nextFetchAt = now + KEYS_REFETCH_MS;
      },
      () => {},
    );
    keyCache.set(team, next);
    entry = next;
  }
  await entry?.pending;
  return entry?.keys.get(kid) ?? null;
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
    const tokenAudiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const ours = audiences(env);
    if (!tokenAudiences.some((tag) => ours.includes(tag))) return null;
    if (claims.iss !== `https://${team}`) return null;
    if (typeof claims.exp !== "number" || claims.exp + LEEWAY_S < seconds) return null;
    if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf - LEEWAY_S > seconds)) return null;
    const email = cleanEmail(claims.email);
    return email ? { email } : null;
  } catch {
    return null;
  }
}
