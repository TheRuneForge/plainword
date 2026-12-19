# Kontinuerlig integration

| Arbetsflöde | Utlösare | Gör |
|---|---|---|
| `ci.yml` | icke-Draft-pull requests mot `main`, utom Markdown- och docs-only-ändringar | Kör npm-tester och täckning, torrkör driftsättning och kontrollerar adresser |
| `docs.yml` | icke-Draft-pull requests som ändrar `docs/**`, `zensical.toml`, `requirements-docs.txt` eller workflow-filen; motsvarande pushar till `main`; manuell körning | Bygger med Zensical i repots `.venv-docs/`; publicerar till GitHub Pages endast från `main` |

Action-versioner och upplösta commit-SHA:er dokumenteras i `.github/workflows/actions.lock`. Körmiljön är `ubuntu-latest` (Ubuntu 26.04), och Node.js, npm och Python kommer från Ubuntu APT utan manuella versionslås; Zensical och dess Python-beroenden låses separat i `requirements-docs.txt`. Merge sker med GitHubs auto-merge och squash; ingen merge-kö används. En PR kräver en genomförd CodeRabbit-granskning av aktuell head samt alla kontroller och granskningar som repots rulesets kräver. Dependabot och repots regler beskrivs i `docs/agents/repository-automation.md`.

English: see [README.md](https://github.com/TheRuneForge/plainword/blob/main/README.md).
