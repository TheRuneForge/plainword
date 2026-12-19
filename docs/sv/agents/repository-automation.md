# Automatisering i repot

Den här sidan beskriver den automation som faktiskt är aktiverad i repot.

## Grenar och pull requests

- Feature- och underhålls-PR:er riktas mot `main`. Det finns ingen mellanliggande `dev`-gren.
- Pusha aldrig direkt till `main`. GitHubs rulesets styr obligatoriska kontroller och Code Owner-granskningar; det finns inget generellt krav på godkännande för varje PR.
- Låt aktivt arbete ligga i en Draft-PR. Lokala tester och granskning görs medan den är Draft. Markera den Ready for review först när ändringen är färdig.
- CI körs för icke-Draft-pull requests mot `main`. Ändringar som enbart gäller Markdown eller dokumentation undantas från applikationens CI; dokumentations-PR:er byggs av Zensical.
- Kräv en genomförd CodeRabbit-granskning av exakt aktuell PR-head. En överhoppad check, kvotbegränsning eller grön status utan en faktisk granskning räknas inte. Om automatisk granskning inte startar, använd kryssrutan Trigger review eller kommentaren `@coderabbitai review`; kontrollera att granskningens commit-SHA motsvarar aktuell head.
- Den lokala `.coderabbit.yaml` bevarar organisationens inställningar och utökar automatisk granskning till PR:er mot alla grenar.
- Om fynd kräver en ändring, återställ PR:en till Draft och åtgärda alla öppna fynd i en sammanhållen signerad commit och en push. Begär en ny granskning av aktuell head efter fixen.
- Innan auto-merge aktiveras hämtar du `REVIEWED_HEAD_SHA` från fältet `commit_id` i den senaste genomförda granskningen från `coderabbitai[bot]` med `gh api repos/OWNER/REPO/pulls/PR_NUMBER/reviews --paginate --jq '.[] | select(.user.login == "coderabbitai[bot]") | .commit_id' | tail -n 1`. Hämta aktuell head med `gh pr view PR_NUMBER --json headRefOid --jq .headRefOid`. Avbryt om granskad SHA är tom eller skiljer sig från aktuell head.
- Ange `PR_NUMBER` som numret i URL:en till den granskade PR:en; avbryt om variabeln är tom. Aktivera auto-merge med squash med `gh pr merge "$PR_NUMBER" --auto --squash --match-head-commit "$REVIEWED_HEAD_SHA"` först när fynden är åtgärdade eller bedömda och obligatoriska kontroller är gröna. Frys PR-head efter aktivering. Om en ny commit tillkommer ska auto-merge stängas av omedelbart och granskningsflödet göras om. GitHub tillämpar konfigurerade Code Owner-granskningar. Använd inte betalda granskningskrediter.
- Ingen merge-kö används. Lägg inte till en kö eller `merge_group`-triggers. Slå inte ihop PR:er manuellt och skapa inga merge-/rebase-commits.

## Workflows

- `.github/workflows/ci.yml` kör npm-tester och täckning, en torrkörning av driftsättningen samt adresskontrollen för icke-Draft-pull requests mot `main`. Ändringar som enbart gäller Markdown eller `docs/` hoppas över. Täckningsuppladdning hoppas över för fork-PR:er.
- `.github/workflows/docs.yml` körs för icke-Draft-pull requests som ändrar `docs/**`, `zensical.toml`, `requirements-docs.txt` eller workflow-filen, samt för motsvarande pushar till `main`. Manuell körning stöds också; endast körningar på `main` publicerar till GitHub Pages. Zensical installeras från pinnade PyPI-krav i repots `.venv-docs/`; Python och venv kommer från Ubuntu APT utan versionslås.
- `.github/workflows/release-please.yml` körs vid pushar till `main` och skapar eller uppdaterar release-PR:en mot `main`.
- CodeQL använder GitHubs standardkonfiguration. Repot har inget workflow för tilldelning, etikettering, säkerhetsärenden eller annan separat säkerhetskörning. Etiketter och ansvariga hanteras manuellt; bevaka larm i GitHubs flik Security och via aviseringar.

## Beroenden och action-låsning

Dependabot uppdaterar GitHub Actions, npm-paket, Docker-avbildningar, Docker Compose-avbildningar och Python-krav varje vecka med sju dagars cooldown. Mindre versions- och patchuppdateringar grupperas, beroende-PR:er märks med dependencies och tilldelas ägaren. Commit-prefixet är `chore(deps)`. Dependabot aktiverar inte auto-merge.

Workflow-actions använder läsbara release-taggar. Deras oföränderliga commit-upplösningar registreras i `.github/workflows/actions.lock`. Generera eller uppdatera filen med `gh actions-lock`; redigera den inte för hand. Tester verifierar exakt beroendenyckel och commit-upplösning för varje extern action.

## Kodtäckning

`ci.yml` laddar upp Cobertura-rapporten från `npm run test:coverage` till GitHub Code Quality. Täckningskommentarer gäller endast pull requests mot `main` som inte enbart ändrar dokumentation. Fork-PR:er får en skrivskyddad token, så uppladdningen hoppas över. Regeln Restrict code coverage är inte aktiverad; den måste i så fall konfigureras i rulesetet tillsammans med relevant jobb som obligatorisk kontroll.
