#!/bin/sh
# Builds the documentation site into <assets-dir>/docs, so the app's own Worker
# serves it under /docs. tools/deploy.sh runs it in the rendered copy.
# The Worker (src/response-policy.js) sets the CSP for /docs itself.
set -eu
dir=${1:?usage: sh tools/docs-cloudflare.sh <assets-dir>}
if ! command -v mkdocs >/dev/null 2>&1 || ! python3 -c 'import material' >/dev/null 2>&1; then
  if command -v sudo >/dev/null 2>&1; then
    sudo apt-get -o Acquire::Retries=3 update
    sudo apt-get -o Acquire::Retries=3 install --yes --no-install-recommends mkdocs=1.6.* mkdocs-material=9.6.*
  else
    apt-get -o Acquire::Retries=3 update
    apt-get -o Acquire::Retries=3 install --yes --no-install-recommends mkdocs=1.6.* mkdocs-material=9.6.*
  fi
fi
node tools/docs-site.mjs
mkdocs build --clean
rm -rf "$dir/docs"
cp -r site "$dir/docs"
