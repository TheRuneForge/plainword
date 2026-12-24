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
| `src/` | Worker (`worker.js`, `index.js`), åtkomst (`access.js`) och svarspolicy (`response-policy.js`). |
| `public/` | Webbläsarens HTML, CSS och JavaScript. |
| `migrations/` | D1-schema och migreringar. |
| `docker/`, `Dockerfile`, `compose.yaml` | Containerbygge och körning. |
| `tools/` | Konfiguration, rendering, CSP-hashar, adresser, deploy och dokumentationsbygge. |
| `scripts/` | Produktionsdomänskontroll (`check-production-domain.mjs`). |
| `.githooks/pre-push` | Lokal pre-push-hook som kör `npm test`, deploy-dry-run och adresskontrollen. Aktiveras en gång per klon med `git config core.hooksPath .githooks`. |
| `test/` | Node.js-tester. |
| `docs/`, `zensical.toml` | Dokumentationskällor och konfiguration. |
| `site-docs/` | Genereras av `node tools/docs-site.mjs`. Inte incheckad. |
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

`site/`, `site-docs/`, `.venv-docs/` och lokala miljöfiler är genererade eller lokala artefakter och checkas inte in.

### Nya tystningsdirektiv

CI stoppar nya direktiv som tystar skannrar eller lintare i en PR (`.github/workflows/no-suppressions.yml`). Samma kontroll lokalt mot `origin/main` (ingen träff betyder godkänt):

```sh
P=$(sed -n "s/.*grep -Ei '\(.*\)' <<<.*/\1/p" .github/workflows/no-suppressions.yml)
git fetch origin
git diff -U0 origin/main...HEAD -- . ':!.github/workflows/no-suppressions.yml' | grep -Ei "$P" && echo "Fel: nya tystningsdirektiv" || echo "OK"
```

### Skannrar

Repositoryts filer definierar inga säkerhets-, beroende- eller hemlighetsskannrar utöver kontrollerna ovan. Skanning som körs på GitHub är inställningar utanför repositoryt och beskrivs inte här.

## Verktygskedja

CI installerar nodejs och npm respektive python3, python3-venv och nodejs från Ubuntu APT utan versionslås.

## Dokumentation

- Byggs med Zensical. Konfiguration och navigation ligger i `zensical.toml`.
- Hela den låsta beroendeuppsättningen ligger i `requirements-docs.txt` med exakt version och hashar för alla paket och installeras med `--require-hashes` i `.venv-docs/`. Blanda den inte med applikationens beroenden.
- Python och stödet för virtuella miljöer kommer från Ubuntu APT. Zensical är det enda PyPI-undantaget.
- Dokumentationen publiceras till GitHub Pages från `main`.
- Dokumentationskällorna sammanställs först av `node tools/docs-site.mjs` till `site-docs/`.

## Konfiguration och beroenden

- `cloudflare.example.env` är en mall; lägg aldrig riktiga tokens eller kontouppgifter i den.
- `wrangler.jsonc` innehåller Worker-inställningar och platshållare.
- `package-lock.json` styr Node-beroenden. Använd `npm ci` för reproducerbar installation.

## Versioner, releaser och beroenden

- release-please (`release-type: node`, paket `plainword`) uppdaterar `package.json`, manifestet och `CHANGELOG.md`. Redigera inte `CHANGELOG.md` för hand.
- `feat:` ger minor, `fix:` ger patch och `!` eller en `BREAKING CHANGE:`-fotnot ger major. Andra typer är `docs`, `test`, `refactor`, `ci` och `chore`.
- Dependabot kontrollerar `github-actions`, `npm`, `docker`, `docker-compose` och `pip`.
- `.github/workflows/actions.lock` skapas av `gh actions-lock` och redigeras inte för hand.

## Fynd till issues

`.github/workflows/fynd-till-issues.yml` skapar och uppdaterar dagligen issues av fynd från code scanning, Dependabot och code quality. Issuen har alla detaljer om fyndet, även kodutdrag och rådata, så att det kan åtgärdas utan behörighet till säkerhetsfliken. Repot är publikt, så issuen är det också.
