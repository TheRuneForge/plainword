# Repository automation

This page describes the automation currently enabled in this repository.

## Branches and pull requests

- The only long-lived branches are main and dev.
- Feature and maintenance pull requests target dev. main is the release branch; only the owner promotes reviewed changes from dev to main.
- Bots and agents must never create or merge a dev-to-main pull request or otherwise handle promotion to main.
- Never push directly to dev or main. Use short-lived working branches and pull requests.
- Keep active work in a Draft PR. Local implementation, review and validation happen while Draft. Mark it Ready only when the change is complete.
- External CI and human review are final verification after Ready, not debugging tools.
- Do not trigger external review bots unless the owner explicitly authorizes that bot for that specific PR. Do not use paid or usage-based review services without explicit approval.
- The Dependabot workflow may auto-approve and squash-auto-merge non-major version-update PRs targeting dev after required checks. It must not act on main or Draft PRs. Other auto-merge or merge actions require the owner's explicit approval for that PR.
- Integrate approved PRs with squash. There is no merge queue; do not add one or add merge_group triggers.

## Workflows

- .github/workflows/ci.yml runs npm lint and coverage tests, a deployment dry run and the address check for non-Draft pull requests targeting main. Markdown- and documentation-only changes are excluded. Coverage upload is skipped for fork PRs.
- .github/workflows/docs.yml runs for non-Draft pull requests targeting dev or main when documentation inputs change. Matching pushes to main build and publish GitHub Pages; dev never publishes Pages. Zensical is installed from pinned PyPI requirements into the repository-local .venv-docs; Python and venv come from Ubuntu APT without version pins.
- .github/workflows/no-suppressions.yml checks pull-request changes for new lint or type-check suppression directives. It skips Draft PRs.
- .github/workflows/dependabot-automerge.yml enables squash auto-merge only for non-major, non-Draft Dependabot PRs targeting dev after DataRunesmith approves the exact current head. It never approves PRs itself or acts on main. Required repository checks still gate integration. GitHub may give Dependabot-triggered pull_request workflows a read-only token; auto-merge therefore depends on the repository's existing Dependabot Actions permissions. Do not bypass a disabled setting or switch to pull_request_target without the owner's explicit approval.
- .github/workflows/release-please.yml runs on pushes to main and creates or updates the release PR targeting main. This release workflow does not promote dev to main.
- CodeQL remains on GitHub's default setup. Labels and assignees for Dependabot version updates are configured in .github/dependabot.yml; other issue and PR labels are managed manually. Monitor security alerts in the GitHub Security tab and notifications.

## Dependencies and action locking

Dependabot version updates for GitHub Actions, npm packages, Docker images, Docker Compose images and Python requirements run weekly, with a seven-day cooldown. They target dev, group minor and patch updates, apply dependency labels, assign the owner and use the chore(deps) commit prefix. GitHub security-update PRs may follow the repository's default-branch behavior; the auto-merge workflow never approves or merges them unless their base is dev.

Workflow action references use readable release tags. Their immutable commit resolutions are recorded in .github/workflows/actions.lock. Generate or refresh the file with gh actions-lock; do not edit it by hand. Tests verify the exact dependency key and commit resolution for every external action.

## Code coverage

ci.yml uploads the Cobertura report from npm run test:coverage to GitHub Code Quality for non-Draft PRs targeting main. Documentation-only and fork PRs do not upload coverage. The Restrict code coverage rule is not enabled; it would need to be configured in the ruleset with the relevant job as a required check.
