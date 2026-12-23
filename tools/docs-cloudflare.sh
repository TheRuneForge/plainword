#!/bin/sh
# Builds the documentation site into <assets-dir>/docs, so the app's own Worker
# serves it under /docs. tools/deploy.sh runs it in the rendered copy.
# The Worker (src/response-policy.js) sets the CSP for /docs itself.
set -eu
dir=${1:?usage: sh tools/docs-cloudflare.sh <assets-dir>}
# The caller checks for Python 3.11.5+ with venv and ensurepip. Reuse that
# interpreter: Cloudflare's build image is not necessarily Ubuntu 26.04.
if [ ! -x .venv-docs/bin/zensical ]; then
  python3 -m venv .venv-docs
  .venv-docs/bin/python -m pip install --disable-pip-version-check -r requirements-docs.txt
fi
node tools/docs-site.mjs
.venv-docs/bin/zensical build --clean
rm -rf "${dir}/docs"
cp -r site "${dir}/docs"
