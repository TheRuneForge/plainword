# How the repository is organised

- `src/index.js` is the Worker entry point: routing, protection of `/admin` and the response policy (`src/response-policy.js`). `src/worker.js` holds the public terms and the review flow.
- `public/` holds the static pages (home page, admin, PWA files and themes).
- `migrations/` holds the D1 migrations in order, `wrangler.jsonc` the Worker configuration with `__NAME__` placeholders and `cloudflare.example.env` the names of all values.
- `tools/` has `deploy.sh`, `render.mjs`, `check-addresses.mjs` and the documentation tools (`docs-cloudflare.sh`); `scripts/check-production-domain.mjs` checks the production domain.
- `test/` holds the tests for `node --test`. `.githooks/pre-push` runs the tests, the deployment dry run and the address check before a push (enable it with `git config core.hooksPath .githooks`).
- `docker/` and `Dockerfile` run the app in a container. The documentation is written in English; `docs/sv` is the Swedish copy and `site-docs/` the generated documentation site.
