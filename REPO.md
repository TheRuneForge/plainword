# REPO.md

Fakta, struktur och lokala kommandon för repositoryt. Agentregler finns i `AGENTS.md`.

## Om repositoryt

Plainword är en svensk referens för klarspråk som jämför vardaglig och officiell eller juridisk användning av ord. Applikationen är en Cloudflare Worker med D1; den kan köras i Docker eller på Cloudflare.

- Språk och runtime: JavaScript, Node.js ESM, Cloudflare Workers.
- Paket: `plainword`; `package-lock.json` är incheckad.
- Standardbranch: `main`.
- Databasmigreringar: `migrations/`.
- Worker-konfiguration: `wrangler.jsonc`.

## Struktur

| Sökväg | Innehåll |
|---|---|
| `src/worker.js` | Worker och HTTP-rutter. |
| `public/` | Webbläsarens HTML, CSS och JavaScript. |
| `migrations/` | D1-schema och migreringar. |
| `docker/`, `Dockerfile`, `compose.yaml` | Containerbygge och körning. |
| `tools/` | Konfiguration, rendering, adresser och deploy-hjälpmedel. |
| `test/` | Node.js-tester. |
| `site-docs/`, `zensical.toml` | Dokumentationskällor och navigation. |
| `requirements-docs.txt` | Låsta dokumentationsberoenden. |
| `.github/` | CI, dokumentation, release-please och Actions Lock. |

## Lokala kontroller

Kör från repositoryts rot:

```sh
npm ci
npm run test:coverage
sh tools/deploy.sh cloudflare.example.env --dry-run
node tools/check-addresses.mjs
```

Dokumentationswebbplatsen byggs genom att först sammanställa källorna och sedan köra Zensical:

```sh
node tools/docs-site.mjs
python3 -m venv .venv-docs
.venv-docs/bin/pip install --require-hashes -r requirements-docs.txt
.venv-docs/bin/zensical build --clean --strict
```

Skapa `.venv-docs` enligt repositoryts dokumentationsberoenden innan byggkommandot används. `site/`, `site-docs/` och lokala miljöfiler är genererade eller lokala artefakter.

## Konfiguration och beroenden

- `cloudflare.example.env` är en mall; lägg aldrig riktiga tokens eller kontouppgifter i den.
- `wrangler.jsonc` innehåller Worker-inställningar och platshållare.
- `package-lock.json` styr Node-beroenden. Använd `npm ci` för reproducerbar installation.
- `requirements-docs.txt` styr dokumentationsverktygen.
- `CHANGELOG.md` hanteras av release-please och redigeras inte manuellt.
