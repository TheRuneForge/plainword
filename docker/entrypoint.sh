#!/bin/sh
# Renders the site with the values from the container environment, applies
# pending D1 migrations to /data and serves the Worker. Secrets reach wrangler
# through a private env file; nothing is baked into the image.
set -eu

# Saved settings from a one-time /data/import.env (see import-settings.sh).
. /opt/app/docker/import-settings.sh

: "${PUBLIC_HOST:=localhost}"
: "${ALIAS_HOST:=}"
: "${TURNSTILE_HOSTNAMES:=$PUBLIC_HOST}"
: "${TURNSTILE_SITE_KEY:=}"
: "${THEME_KEY_PREFIX:=plainword}"
: "${THEME_COOKIE_DOMAIN:=}"
: "${SITE_FAMILY:=Skog}"
: "${RELATED_SITE_HTML:=}"
if [ "${#ADMIN_TOKEN}" -lt 32 ]; then
  echo "ADMIN_TOKEN must be at least 32 characters (for example: openssl rand -hex 32)." >&2
  exit 1
fi
# The secrets are written unquoted to an env file, where these characters would
# cut or change the value and leave a much shorter secret in use.
for name in ADMIN_TOKEN RATE_LIMIT_KEY TURNSTILE_SECRET; do
  case "$(printenv "$name" || true)" in
    *[[:space:]\#\$\'\"\`\\]*)
      echo "$name must not contain spaces, quotes, '#', '\$', backticks or backslashes." >&2
      exit 1
      ;;
  esac
done
# Separate key for the rate-limit identity; a random one is used when none is set.
: "${RATE_LIMIT_KEY:=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')}"
export RATE_LIMIT_KEY
export PUBLIC_HOST ALIAS_HOST TURNSTILE_HOSTNAMES TURNSTILE_SITE_KEY THEME_KEY_PREFIX \
  THEME_COOKIE_DOMAIN SITE_FAMILY RELATED_SITE_HTML
# Database ids only matter on Cloudflare.
export D1_DATABASE_NAME=plainword D1_DATABASE_ID=local

app=/opt/app
values=$(mktemp)
sed -n 's/^\([A-Z][A-Z0-9_]*\)=.*/\1/p' "$app/cloudflare.example.env" | while read -r name; do
  printf '%s=%s\n' "$name" "$(printenv "$name" || true)"
done >"$values"

site=/srv/site
node /opt/app/tools/render.mjs "$values" "$site" >/dev/null
cp "$app/docker/wrangler.jsonc" "$site/wrangler.jsonc"

vars=$(mktemp)
chmod 600 "$vars"
for name in ADMIN_TOKEN RATE_LIMIT_KEY CLIENT_IP_HEADER TURNSTILE_SECRET TURNSTILE_HOSTNAMES; do
  value=$(printenv "$name" || true)
  [ -n "$value" ] && printf '%s=%s\n' "$name" "$value" >>"$vars"
done

# wrangler dev otherwise serves /cdn-cgi/explorer, which reads and writes the
# database without any sign-in.
export X_LOCAL_EXPLORER=false

cd "$site"
npx wrangler d1 migrations apply DB --local --persist-to /data

# The health check (docker/healthcheck.mjs) probes the port wrangler binds to, which can
# come from /data/settings.env.
printf '%s\n' "${PORT:-8787}" >/tmp/wrangler-port
exec npx wrangler dev --local --persist-to /data \
  --ip 0.0.0.0 --port "${PORT:-8787}" \
  --env-file "$vars" --show-interactive-dev-session=false
