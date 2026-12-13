# Så är repot uppbyggt

- `src/index.js` är Workerns ingång: routning, skyddet för `/admin` och svarspolicyn (`src/response-policy.js`). `src/worker.js` har de publika termerna och granskningsflödet.
- `public/` innehåller de statiska sidorna (startsida, admin, PWA-filer och teman).
- `migrations/` innehåller D1-migreringarna i ordning, `wrangler.jsonc` Worker-konfigurationen med `__NAMN__`-platshållare och `cloudflare.example.env` namnen på alla värden.
- `tools/` har `deploy.sh`, `render.mjs`, `check-addresses.mjs` och verktygen som bygger dokumentationen (`docs-cloudflare.sh`); `scripts/check-production-domain.mjs` kontrollerar produktionsdomänen.
- `test/` innehåller testerna för `node --test`. `.githooks/pre-push` kör testerna, driftsättningens torrkörning och adresskontrollen innan en push (aktivera med `git config core.hooksPath .githooks`).
- `docker/` och `Dockerfile` kör appen i en container. Dokumentationen skrivs på engelska; `docs/sv` är den svenska kopian och `site-docs/` den genererade dokumentationssajten.
