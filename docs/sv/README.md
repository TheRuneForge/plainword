# Plainword

Ett svenskt uppslagsverk i enkel svenska som jämför hur ord används i vardagen och i myndighets- och juridiskt språk. Besökare kan föreslå nya ord, men inget publiceras innan en administratör har granskat det.

Appen är en Cloudflare Worker med D1-databas. Alla inställningar är platshållare av typen `__NAMN__`, så ingen miljöspecifik uppgift ligger i koden: dina egna värden ligger i en fil som git ignorerar, eller i byggvariabler hos Cloudflare.

## Kör en egen kopia

Det finns tre sätt, och alla ger samma app. Välj ett.

| Sätt | Du behöver | Körs på |
|---|---|---|
| [Docker](#docker) | Docker | Din egen dator eller server |
| [Direkt med Wrangler](#direkt-med-wrangler) | Node.js 22 eller senare, ett Cloudflare-konto | Cloudflare |
| [Cloudflare Workers Builds](#cloudflare-workers-builds) | Ett GitHub- eller GitLab-konto, ett Cloudflare-konto | Cloudflare, vid varje push till `main` |

Ett GitHub- eller GitLab-konto behövs bara för det sista. För de två första räcker det att ladda ned källkoden som ZIP-fil eller klona den.

### Docker

```sh
(umask 077; printf 'ADMIN_TOKEN=%s\n' "$(openssl rand -hex 32)" >> .env)
chmod 600 .env
docker compose up -d
```

Kör det första kommandot bara en gång, om `.env` inte redan innehåller `ADMIN_TOKEN`; behåll värdet vid senare omstarter. Logga in på `/admin` med värdet som sparats i `.env`.

Öppna <http://localhost:8787>. Granskningskön finns på `/admin`; logga in där med token. Databasen sparas i volymen `data`. Sätt `PUBLIC_HOST` för att köra under ett annat värdnamn, och `TURNSTILE_SITE_KEY` och `TURNSTILE_SECRET` för att besökare ska kunna föreslå ord. I stället för att skriva värdena på kommandoraden kan du lägga dem i en fil med namnet `.env` bredvid `compose.yaml`; git ignorerar den.

Porten publiceras bara på den här datorn. För att nå appen från andra datorer sätter du en omvänd proxy med HTTPS framför den; `BIND_ADDRESS=0.0.0.0` publicerar porten okrypterad på alla nätverksgränssnitt, så använd det bara i ett nätverk du litar på. Använd Docker Engine 28.3.3 eller senare; äldre versioner låter andra datorer i samma nätverk nå portar som publicerats på 127.0.0.1.

Bilden har en hälsokontroll som frågar appen efter startsidan. `docker ps` visar `healthy` när databasmigreringarna är gjorda och Workern är uppe, vilket tar upp till ungefär en och en halv minut.

### Dina värden hos Cloudflare

De två Cloudflare-sätten använder samma värden. De står i `cloudflare.example.env`:

| Namn | Värde |
|---|---|
| `PUBLIC_HOST` | Värdnamnet som sajten körs på, till exempel `terms.example.com`. Domänen måste finnas i ditt Cloudflare-konto. |
| `ALIAS_HOST` | Valfritt. Ett andra värdnamn som skickar vidare till `PUBLIC_HOST`. |
| `D1_DATABASE_NAME`, `D1_DATABASE_ID` | Namn och ID för din D1-databas. |
| `TURNSTILE_SITE_KEY` | Webbplatsnyckeln för en Turnstile-widget. Utan den kan besökare inte föreslå ord. |
| `TURNSTILE_HOSTNAMES` | Värdnamnen som widgeten får användas på, åtskilda med komma; normalt samma som `PUBLIC_HOST`. |
| `THEME_KEY_PREFIX` | Namnet som temainställningen sparas under i webbläsaren, till exempel `plainword`. |
| `THEME_COOKIE_DOMAIN` | Valfritt. En överordnad domän att dela temainställningen med dina andra sajter på. |
| `SITE_FAMILY` | Namnet som visas för standardtemat. |
| `ACCESS_FIRST_ADMIN` | Valfritt. Den enda e-postadress som får skapa det första adminkontot. |
| `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` | Valfritt. Cloudflare Access teamdomän (`yourteam.cloudflareaccess.com`) och målgruppstaggen (audience) för den Access-applikation som skyddar `/admin`, eller flera taggar åtskilda med kommatecken (utan mellanslag, högst tio) när olika Access-applikationer täcker den egna domänen, `workers.dev`-adressen och förhandsversionerna. Med dem godtar Workern adminkonton. |
| `RELATED_SITE_HTML` | Valfritt. HTML som visas på sidan om sajten, till exempel en länk till en besläktad sajt. |

Kommandona nedan kräver Node.js; varje steg går också att göra i Cloudflares kontrollpanel.

Gör detta en gång, före första driftsättningen:

1. Skapa databasen. Kommandot skriver ut dess ID:

   ```sh
   npx wrangler d1 create plainword
   ```

2. Skapa en Turnstile-widget för `PUBLIC_HOST` i Cloudflares kontrollpanel och notera dess webbplatsnyckel och hemliga nyckel.
3. Skapa en API-token för driftsättning från mallen "Edit Cloudflare Workers" och lägg till behörigheten Account: D1: Edit. Den är värdet för `CLOUDFLARE_API_TOKEN` nedan.

Och detta en gång, efter första driftsättningen. Varje kommando frågar efter värdet; hemligheterna ligger kvar vid senare driftsättningar:

```sh
npx wrangler secret put ADMIN_TOKEN --name plainword
```

```sh
npx wrangler secret put TURNSTILE_SECRET --name plainword
```

`ADMIN_TOKEN` är en lång slumpad sträng som du väljer själv och loggar in med på `/admin`. Lägg också `/admin` bakom Cloudflare Access.

**Adminkonton.** När `CF_ACCESS_TEAM_DOMAIN` och `CF_ACCESS_AUD` är satta ser den första som öppnar `/admin` via Cloudflare Access en installationsguide som erbjuder att skapa det första adminkontot för den e-postadress Access loggade in med. Guiden visas vid varje besök tills ett adminkonto finns, och en admin kan öppna den igen för att lägga till eller ta bort konton; det sista kontot kan inte tas bort. Workern litar aldrig på en header: den kontrollerar signatur, målgrupp, utfärdare och giltighetstid för `Cf-Access-Jwt-Assertion`-token mot teamets nycklar, så en förfrågan som inte gått genom Access får ingenting. En ändring som görs via Access måste komma från sajtens egen sida (JSON, inte markerad som kommande från en annan sajt), så en annan sajt kan inte få en admins webbläsare att ändra något. Det första kontot är inte öppet för alla som Access-policyn släpper in: sätt `ACCESS_FIRST_ADMIN` till den enda e-postadress som får skapa det, eller, utan den, fyll i `ADMIN_TOKEN` på sidan när det skapas, så Access-policyn ensam avgör aldrig vem som blir admin. `ADMIN_TOKEN` fungerar vid sidan av kontona. Utan de två värdena finns inga adminkonton och token är enda vägen in. Docker har inget Access, så där är token enda vägen in. Tabellerna skapas och uppdateras av filerna i `migrations/` vid varje driftsättning.

### Direkt med Wrangler

```sh
cp cloudflare.example.env .cloudflare.env
```

Fyll i `.cloudflare.env` (git ignorerar alla `*.env`-filer utom exemplet), logga in en gång och driftsätt:

```sh
npx wrangler login
```

```sh
sh tools/deploy.sh .cloudflare.env
```

Kör det sista kommandot igen när du vill driftsätta en nyare version. `tools/deploy.sh` fyller i värdena i en tillfällig kopia, bygger dokumentationen till `/docs` om python3 finns, kör nya databasmigreringar, driftsätter kopian och tar bort den. Extra argument går vidare till `wrangler deploy`; `sh tools/deploy.sh .cloudflare.env --dry-run` bygger utan att röra databasen eller ladda upp något. Om `.cloudflare.env` också har raderna `CLOUDFLARE_API_TOKEN=...` och `CLOUDFLARE_ACCOUNT_ID=...` används de, och `wrangler login` behövs inte; om någon av de två redan är exporterad i skalet går det värdet före filen.

### Cloudflare Workers Builds

Cloudflare bygger och driftsätter varje push till `main` från ditt repo. Inget lagras i GitHub och inget kontospecifikt checkas in: `wrangler.jsonc` behåller sina `__NAME__`-platshållare. `tools/setup.mjs --workers-build` letar upp D1-databasen på namn, skapar den bara om den saknas, fyller i platshållarna i `build/` med `tools/render.mjs`, lägger till dokumentationen under `/docs` och kör väntande D1-migreringar. Workern behöver ingen cron-trigger, KV-namnrymd eller R2-bucket, så D1 är den enda resursen som skapas.

I Cloudflares kontrollpanel:

1. Workers & Pages → Create → Import a repository och välj repot. Workern måste heta `plainword`. Finns Workern redan: öppna den och gå till Settings → Builds → Connect.
2. Settings → Builds → Build configuration:
   - Build command: `npm ci`
   - Deploy command: `node tools/setup.mjs --workers-build && cd build && npx wrangler deploy`
   - Production branch: `main`
3. Settings → Builds → Build variables and secrets: lägg till `PUBLIC_HOST` och övriga namn från tabellen ovan som du använder, som vanliga variabler (`D1_DATABASE_NAME`, `ALIAS_HOST`, `TURNSTILE_*`, `THEME_*`, `SITE_FAMILY`, `RELATED_SITE_HTML`). Sätt inte `D1_DATABASE_ID`; det slås upp. Värdena är inte hemliga och finns kvar till nästa bygge. Ett namn som inte är satt räknas som tomt; ett värde som är satt måste vara rätt.
4. Settings → Builds → API token: skapa en användartoken (My Profile → API Tokens; Workers Builds stöder bara användartokens, inte kontoägda) med Account: Workers Scripts: Edit, Account: D1: Edit och, för värdnamnet, Zone: Workers Routes: Edit på din zon, och välj den här. Den token Cloudflare skapar själv saknar D1. Lägg till Account Settings: Read om token ser flera konton, eller sätt `CLOUDFLARE_ACCOUNT_ID` som build-variabel. Setup skriver in kontot det använde i den renderade `build/wrangler.jsonc`, så den sista driftsättningen använder samma konto som migreringarna; kan det inte avgöra vilket konto som avses stannar det före migreringarna.
5. Settings → Builds → Branch control: Enable Preview Builds får vara på. Låt kommandot för grenar som inte är produktion stå kvar på standardvärdet `npx wrangler preview`: på en annan gren än `main` kör `npm ci` i byggkommandot `tools/setup.mjs --postinstall`, som renderar kopian och får wrangler att använda den. Sätter du kommandot till `node tools/setup.mjs --preview && npx wrangler preview --config build/wrangler.jsonc` gör det samma sak uttryckligen. Ett förhandsbygge behöver inga byggvariabler (förhandskopian får aldrig någon route, inte ens om `PUBLIC_HOST` är satt) och renderar samma kopia mot en egen databas, `plainword-preview` (skapas om den saknas och migreras; `D1_DATABASE_NAME` plus `-preview`), och rör aldrig produktionsdatabasen, och förhandsversionen serveras på en förhandsadress (`preview_urls` är på i `wrangler.jsonc`). Produktionskommandot vägrar köra när Workers Builds anger en annan gren än `main`, eller inte anger någon, så ett förhandsbygge med fel kommando stannar innan det rör något; skriptet förutsätter att produktionsgrenen är `main`.

   Tre saker att veta innan förhandsbyggen slås på. För det första kör Workers Builds den byggda grenens egen kod med byggtoken (Workers Scripts: Edit, D1: Edit), så den som kan pusha en gren till repot kan köra kommandon med den token; spärrarna ovan skyddar mot fel kommando, inte mot en gren där `tools/setup.mjs` har ändrats. Begränsa push-åtkomsten till personer du litar på, eller låt förhandsbyggen vara av. För det andra delar alla förhandsversioner den enda databasen `plainword-preview`, så förhandsversioner av olika grenar ser varandras data; den är skild från produktionen, som ett förhandsbygge aldrig rör. För det tredje håller `wrangler.jsonc` båda `workers.dev`-adresserna på (`workers_dev` för produktion, `preview_urls` för förhandsversioner), eftersom varje driftsättning av produktion sätter båda till det som står i filen och gör om en annan inställning som gjorts i kontrollpanelen. Båda adresserna är publika tills Cloudflare Access skyddar dem, och produktionsadressen serverar produktionsdatabasen utan den egna domänens zonregler. Skydda dem med Cloudflare Access innan en ändring som slår på dem mergas (för en ny Worker direkt efter första driftsättningen): för alla Workers, för den här Workern ("All traffic" eller "Previews only"), eller per värdnamn, under Workerns Access-flik. En policy på Worker-nivå för all trafik lägger även den egna domänen bakom en inloggning. Varje Access-applikation signerar sina tokens med sin egen audience-tagg, och den mest specifika applikationen som matchar ett värdnamn gäller (värdnamn, sedan Worker, sedan konto), så lista taggen för varje applikation som täcker någon av adresserna i `CF_ACCESS_AUD`, åtskilda med kommatecken; annars avvisas inloggning till `/admin` via Access på den adressen. En förhandsversion ärver inte produktionens hemligheter: sätt de som behövs med `npx wrangler preview secret put`. Turnstile-formulär fungerar inte på `workers.dev`-adresserna, eftersom `TURNSTILE_HOSTNAMES` listar de egna värdnamnen.
6. En gång efter första driftsättningen: sätt Worker-hemligheterna (se ovan), `npx wrangler secret put ADMIN_TOKEN --name plainword` och `TURNSTILE_SECRET`. De tas aldrig bort av en driftsättning.

**Från noll till en körande sajt, med kommandon.** Nästan allt går att göra från en terminal; två steg går inte. De två stegen är att ge Cloudflares GitHub-app tillgång till repot (en gång per Cloudflare-konto, i dashboarden: Workers & Pages → Create → Import a repository, välj repot och sluta före sista knappen) och att skapa API-tokens (en token kan inte skapa sig själv). När det är gjort och repot är klonat, exportera `CLOUDFLARE_API_TOKEN` och `CLOUDFLARE_ACCOUNT_ID` (token behöver Workers Scripts: Edit, D1: Edit, Workers CI: Edit och Zone: Workers Routes: Edit). `tools/deploy.sh` skapar inte databasen, så skapa den först och lägg dess ID i värdefilen; Turnstile-widgeten skapas i dashboarden, som i stegen ovan:

```sh
npx wrangler d1 create plainword
```

```sh
cp cloudflare.example.env .cloudflare.env
```

Fyll i `.cloudflare.env` med databas-ID:t som det första kommandot skrev ut och dina andra värden, och driftsätt sedan en gång. Det skapar Workern `plainword`, tillämpar migreringarna och laddar upp koden:

```sh
sh tools/deploy.sh .cloudflare.env
```

När byggkonfigurationen nedan är på plats slår Workers Builds upp databasen via namn och `D1_DATABASE_ID` behövs inte längre. Därefter hemligheterna:

```sh
npx wrangler secret put ADMIN_TOKEN --name plainword
```

```sh
npx wrangler secret put TURNSTILE_SECRET --name plainword
```

Sedan byggkonfigurationen, som Wrangler saknar kommando för men Cloudflares API har. ID:na kommer från GitHub (`gh api repos/OWNER/REPO --jq '.id'` och `--jq '.owner.id'`) och från Cloudflare (`curl` mot `/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts`, fältet `tag` hos Workern). Anropen är `PUT /accounts/$CLOUDFLARE_ACCOUNT_ID/builds/repos/connections` (repokoppling), `POST .../builds/tokens` (byggtoken, från en användartoken skapad i dashboarden), `POST .../builds/triggers` (bygg- och driftsättningskommandona och grenen `main` från listan ovan) och `PATCH .../builds/triggers/{trigger_uuid}/environment_variables` (byggvariablerna). Förfrågningarnas innehåll finns i Cloudflares API-referens under Workers Builds. De här anropen har inte körts mot ett riktigt konto i repots tester; stegen i dashboarden ovan är den testade vägen.

Säkerhetsreglerna i `tools/setup.mjs` ska fortsätta gälla: databasen hittas bara via exakt namn (`D1_DATABASE_NAME`, standard `plainword`) och återanvänds; den skapas bara när den saknas; inget raderas, byter namn, töms eller skapas om; migreringar (`wrangler d1 migrations apply DB --remote`) körs bara mot den databas skriptet hittat; stämmer `D1_DATABASE_ID` inte med den stannar skriptet; token skickas bara till Cloudflare-API:t och wrangler och skrivs aldrig ut. `node tools/setup.mjs --check` (med `CLOUDFLARE_API_TOKEN` satt) läser bara och säger vad som skulle skapas. `--preview` gör samma sak mot den separata `-preview`-databasen och renderar ingen route. En förhandsversion stoppar, innan något ändrats, om dess databas är det fästa produktions-ID:t eller en som produktions-Workern är bunden till. Wrangler noterar tillämpade migreringar efter filnamn, så ändra aldrig en migreringsfil i `migrations/` som redan tillämpats (även av en förhandsversion); lägg till en ny numrerad fil för varje ändring. Alla API-anrop går genom en funktion som testerna i `test/setup.test.js` ersätter med en mock.

Den tidigare driftsättningen med GitHub Actions är borttagen. Repohemligheterna den använde (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `PUBLIC_HOST`, `ALIAS_HOST`, `TURNSTILE_SITE_KEY`, `TURNSTILE_HOSTNAMES`, `D1_DATABASE_NAME`, `D1_DATABASE_ID`, `THEME_KEY_PREFIX`, `THEME_COOKIE_DOMAIN`, `SITE_FAMILY`, `RELATED_SITE_HTML`) används inte längre och kan raderas av ägaren när Workers Builds har lyckats driftsätta. Lägg aldrig token, ID:n eller värdnamn i repot.

## Utveckla

```sh
npm ci
npm test
```

Prova lokalt utan Docker genom att rendera en kopia med dina värden och starta den:

```sh
node tools/render.mjs .cloudflare.env build
```

Utdatakatalogen måste vara `build` (eller `dist`, `site-docs`, `.wrangler`) i repot eller en katalog under systemets temp-katalog, och en overlay-katalog måste ligga under arbetskatalogen, repot eller temp-katalogen. Verktyget tömmer hela utdatakatalogen innan det skriver: allt som ligger där raderas, så lägg inga egna filer i den. Katalogerna på vägen dit måste ägas av dig och får inte vara skrivbara för andra (`chmod go-w`); en katalog som verktyget skapar själv är privat.

```sh
(cd build && npx wrangler d1 migrations apply DB --local && npx wrangler dev)
```

## Så är repot uppbyggt

- `src/index.js` är Workerns ingång: routning, skyddet för `/admin` och svarspolicyn (`src/response-policy.js`). `src/worker.js` har de publika termerna och granskningsflödet.
- `public/` innehåller de statiska sidorna (startsida, admin, PWA-filer och teman).
- `migrations/` innehåller D1-migreringarna i ordning, `wrangler.jsonc` Worker-konfigurationen med `__NAMN__`-platshållare och `cloudflare.example.env` namnen på alla värden.
- `tools/` har `deploy.sh`, `render.mjs`, `check-addresses.mjs` och verktygen som bygger dokumentationen (`docs-cloudflare.sh`); `scripts/check-production-domain.mjs` kontrollerar produktionsdomänen.
- `test/` innehåller testerna för `node --test`. `.githooks/pre-push` kör testerna, driftsättningens torrkörning och adresskontrollen innan en push (aktivera med `git config core.hooksPath .githooks`).
- `docker/` och `Dockerfile` kör appen i en container. Dokumentationen skrivs på engelska; `docs/sv` är den svenska kopian och `site/` den genererade dokumentationssajten.

## Kontinuerlig integration

| Arbetsflöde | Utlösare | Gör |
|---|---|---|
| `ci.yml` | icke-Draft-pull requests mot `main`, utom Markdown- och docs-only-ändringar | Kör npm-tester och täckning, torrkör driftsättning och kontrollerar adresser |
| `docs.yml` | icke-Draft-pull requests som ändrar `docs/**`, `zensical.toml`, `requirements-docs.txt` eller workflow-filen; motsvarande pushar till `main`; manuell körning | Bygger med Zensical i repots `.venv-docs/`; publicerar till GitHub Pages endast från `main` |

Action-versioner och upplösta commit-SHA:er dokumenteras i `.github/workflows/actions.lock`. Körmiljön är `ubuntu-latest` (Ubuntu 26.04), och Node.js, npm och Python kommer från Ubuntu APT utan manuella versionslås; Zensical och dess Python-beroenden låses separat i `requirements-docs.txt`. Merge sker med GitHubs auto-merge och squash; ingen merge-kö används. En PR kräver en genomförd CodeRabbit-granskning av aktuell head samt alla kontroller och granskningar som repots rulesets kräver. Dependabot och repots regler beskrivs i `docs/agents/repository-automation.md`.

English: see [README.md](https://github.com/TheRuneForge/plainword/blob/main/README.md).

## Sponsorer och stöd för öppen källkod

<p align="center">
  <a href="https://coderabbit.link/er-kam">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/company-dark.svg">
      <img src="../assets/sponsors/company-light.svg" width="800" alt="Företagssponsor: CodeRabbit">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://deepsource.com/pricing/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/deepsource-dark.svg">
      <img src="../assets/sponsors/deepsource-light.svg" width="800" alt="Stöd för öppen källkod: DeepSource">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://developers.openai.com/community/codex-for-oss">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/openai-dark.svg">
      <img src="../assets/sponsors/openai-light.svg" width="800" alt="Stöd för öppen källkod: OpenAI / Codex">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://claude.com/contact-sales/claude-for-oss">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/anthropic-dark.svg">
      <img src="../assets/sponsors/anthropic-light.svg" width="800" alt="Stöd för öppen källkod: Anthropic / Claude">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://semgrep.dev/pricing/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/semgrep-dark.svg">
      <img src="../assets/sponsors/semgrep-light.svg" width="800" alt="Stöd för öppen källkod: Semgrep">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://socket.dev/use-case/open-source-security">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/socket-dark.svg">
      <img src="../assets/sponsors/socket-light.svg" width="800" alt="Stöd för öppen källkod: Socket">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.sonarsource.com/open-source/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/sonarsource-dark.svg">
      <img src="../assets/sponsors/sonarsource-light.svg" width="800" alt="Stöd för öppen källkod: SonarSource">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/apps/renovate">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/renovate-dark.svg">
      <img src="../assets/sponsors/renovate-light.svg" width="800" alt="Stöd för öppen källkod: Renovate">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.cloudflare.com/lp/project-alexandria/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/cloudflare-dark.svg">
      <img src="../assets/sponsors/cloudflare-light.svg" width="800" alt="Stöd för öppen källkod: Cloudflare">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.docker.com/community/open-source/-application/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/docker-dark.svg">
      <img src="../assets/sponsors/docker-light.svg" width="800" alt="Stöd för öppen källkod: Docker">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/github-dark.svg">
      <img src="../assets/sponsors/github-light.svg" width="800" alt="Stöd för öppen källkod: GitHub">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://slack.com/pricing">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../assets/sponsors/slack-dark.svg">
      <img src="../assets/sponsors/slack-light.svg" width="800" alt="Stöd för öppen källkod: Slack">
    </picture>
  </a>
</p>

<p align="center"><sub>Gratisplaner och tillgång till program för öppen källkod innebär inte direkt ekonomisk sponsring eller stöd för projektet.</sub></p>
