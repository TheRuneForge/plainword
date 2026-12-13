# Repository automation

This page describes the automation currently enabled in this repository.

## Branches and pull requests

- Feature and maintenance pull requests target `main`. There is no intermediate `dev` branch.
- Never push directly to `main`. GitHub rulesets determine the required checks and Code Owner reviews; there is no blanket approval requirement for every PR.
- Keep active work in a Draft PR. Local tests and review happen while it is Draft. Mark it Ready for review only when the change is complete.
- CI runs for non-Draft pull requests targeting `main`. Markdown- and documentation-only changes are excluded from application CI; documentation PRs are built by Zensical.
- Require a completed CodeRabbit review of the exact current PR head. A skipped check, rate-limit response or green status without a submitted review is not a review. If automatic review does not start, use the Trigger review checkbox or comment `@coderabbitai review`; verify that the review commit SHA equals the current head.
- The repository `.coderabbit.yaml` preserves organization settings and extends automatic review to PRs targeting all branches.
- If findings need a change, return the PR to Draft and fix all open findings in one coherent signed commit and one push. Obtain a fresh current-head review after the fix.
- Before enabling auto-merge, obtain `REVIEWED_HEAD_SHA` from the `commit_id` of the latest completed review by `coderabbitai[bot]` using `gh api repos/OWNER/REPO/pulls/PR_NUMBER/reviews --paginate --jq '.[] | select(.user.login == "coderabbitai[bot]") | .commit_id' | tail -n 1`. Obtain the current head with `gh pr view PR_NUMBER --json headRefOid --jq .headRefOid`. Stop if the reviewed SHA is empty or differs from the current head.
- Set `PR_NUMBER` to the number in the reviewed PR URL; stop if the variable is empty. Enable squash auto-merge with `gh pr merge "$PR_NUMBER" --auto --squash --match-head-commit "$REVIEWED_HEAD_SHA"` only after findings are resolved or assessed and required checks are green. Freeze the PR head after enabling auto-merge. If a new commit appears, disable auto-merge immediately and repeat the review gate. GitHub enforces configured Code Owner reviews. Do not use paid review credits.
- There is no merge queue. Do not add a queue or `merge_group` triggers. Do not manually merge PRs or create merge/rebase commits.

## Workflows

- `.github/workflows/ci.yml` runs npm tests and coverage, a deployment dry run and the address check for non-Draft pull requests targeting `main`. Markdown- and `docs/`-only changes are excluded. Coverage upload is skipped for fork PRs.
- `.github/workflows/docs.yml` runs for non-Draft pull requests that change `docs/**`, `zensical.toml`, `requirements-docs.txt` or the workflow itself, and for matching pushes to `main`. It also supports manual dispatch; only runs on `main` publish to GitHub Pages. Zensical is installed from pinned PyPI requirements into the repository-local `.venv-docs/`; Python and venv come from Ubuntu APT without version pins.
- `.github/workflows/release-please.yml` runs on pushes to `main` and creates or updates the release PR targeting `main`.
- CodeQL remains on GitHub's default setup. This repository has no assignment, labeler, security-alert-issue or additional security workflow. Labels and assignees are managed manually; monitor alerts in the GitHub Security tab and notifications.

## Dependencies and action locking

Dependabot updates GitHub Actions, npm packages, Docker images, Docker Compose images and Python requirements weekly, with a seven-day cooldown. It groups minor and patch updates, labels dependency PRs, assigns the owner and uses the `chore(deps)` commit prefix. Dependabot does not enable auto-merge.

Workflow action references use readable release tags. Their immutable commit resolutions are recorded in `.github/workflows/actions.lock`. Generate or refresh the file with `gh actions-lock`; do not edit it by hand. Tests verify the exact dependency key and commit resolution for every external action.

## Code coverage

`ci.yml` uploads the Cobertura report from `npm run test:coverage` to GitHub Code Quality. Coverage comments apply only to pull requests targeting `main` that are not documentation-only. Fork PRs receive a read-only token, so the upload is skipped. The Restrict code coverage rule is not enabled; it would need to be configured in the ruleset with the relevant job as a required check.
