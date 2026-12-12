# Automatisering i repot

Den här sidan beskriver den automation som faktiskt är aktiverad i repot.

## Grenar och pull requests

- Feature- och underhålls-PR:er riktas mot `dev`. Befordran från `dev` till `main` styrs av ägaren.
- Pusha aldrig direkt till `dev` eller `main`. GitHubs rulesets styr obligatoriska kontroller och godkännanden.
- Låt aktivt arbete ligga i en Draft-PR. Slutför lokala tester, lintning och granskning innan den markeras Ready.
- Kräv en genomförd CodeRabbit-granskning av exakt aktuell PR-head. En överhoppad check, kvotbegränsning eller grön status utan en faktisk granskning räknas inte. Om automatisk granskning inte startar, använd kryssrutan Trigger review eller kommentaren `@coderabbitai review`; kontrollera att granskningens commit-SHA motsvarar aktuell head.
- Om fynd kräver en ändring, återställ PR:en till Draft och åtgärda alla öppna fynd i en sammanhållen signerad commit och en push. Begär en ny granskning av aktuell head efter fixen.
- Aktivera auto-merge med squash först när aktuell head har granskats, fynden är åtgärdade eller bedömda, obligatoriska kontroller är gröna och nödvändiga godkännanden finns. Knyt aktiveringen till granskad SHA med `gh pr merge --auto --squash --match-head-commit "$REVIEWED_HEAD_SHA"`. Använd inte betalda granskningskrediter.
- Ingen merge-kö används. Lägg inte till en kö eller `merge_group`-triggers. Slå inte ihop PR:er manuellt och skapa inga merge-/rebase-commits.

## Workflows

- `.github/workflows/ci.yml` kör npm-tester och täckning, en torrkörning av driftsättningen samt adresskontrollen för pull requests mot `dev`. Ändringar som enbart gäller Markdown eller `docs/` hoppas över. Täckningsuppladdning hoppas över för fork-PR:er.
- `.github/workflows/Zensical.yml` bygger Zensical-sajten för dokumentations-PR:er mot `dev` eller `main`. Dokumentationspushar till `main` bygger och publicerar sajten till GitHub Pages. Python och venv installeras från Ubuntu APT; Zensical 0.1.6 och dess pinnade beroenden installeras från PyPI i den isolerade `.venv-docs`.
- `.github/workflows/release-please.yml` körs vid pushar till `main` och skapar eller uppdaterar release-PR:en mot `main`.
- CodeQL använder GitHubs standardkonfiguration. Repot har inget workflow för tilldelning, etikettering, säkerhetsärenden eller annan separat säkerhetskörning. Etiketter och ansvariga hanteras manuellt; bevaka larm i GitHubs flik Security och via aviseringar.

## Beroenden och action-låsning

Dependabot uppdaterar GitHub Actions, npm-paket, Docker-avbildningar, Docker Compose-avbildningar och Python-krav varje vecka med sju dagars cooldown. Mindre versions- och patchuppdateringar grupperas, beroende-PR:er märks med dependencies och tilldelas ägaren. Commit-prefixet är `chore(deps)`. Dependabot aktiverar inte auto-merge.

Workflow-actions och deras upplösta commit-SHA:er registreras i `.github/workflows/actions.lock`. Generera filen med `gh actions-lock`; redigera den inte för hand.

## Kodtäckning

`ci.yml` laddar upp Cobertura-rapporten från `npm run test:coverage` till GitHub Code Quality. Täckningskommentarer gäller endast pull requests mot `dev` som inte enbart ändrar dokumentation. Fork-PR:er får en skrivskyddad token, så uppladdningen hoppas över. Regeln Restrict code coverage är inte aktiverad; den måste i så fall konfigureras i rulesetet tillsammans med relevant jobb som obligatorisk kontroll.
