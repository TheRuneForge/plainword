# Continuous integration

| Workflow | Runs on | What it does |
|---|---|---|
| `ci.yml` | non-Draft pull requests targeting `main`, excluding Markdown- and docs-only changes | Runs npm tests and coverage, dry-runs deployment, and checks addresses |
| `docs.yml` | non-Draft pull requests changing `docs/**`, `zensical.toml`, `requirements-docs.txt` or this workflow; matching pushes to `main`; manual dispatch | Builds with Zensical in the repository-local `.venv-docs/`; publishes to GitHub Pages only from `main` |

Action versions and resolved commit SHAs are recorded in `.github/workflows/actions.lock`. The runners are `ubuntu-latest` (Ubuntu 26.04), and Node.js, npm and Python come from Ubuntu APT without manual version pins; Zensical and its Python dependencies are pinned separately in `requirements-docs.txt`. Merging uses GitHub auto-merge with squash; there is no merge queue. A PR needs a completed CodeRabbit review of its current head and all checks and reviews required by the repository rulesets. Dependabot and repository rules are described in `docs/agents/repository-automation.md`.

Svenska: se [docs/sv/README.md](https://github.com/TheRuneForge/plainword/blob/main/docs/sv/README.md).
