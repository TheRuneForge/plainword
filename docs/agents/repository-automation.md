# Repository automation

This page describes the automation currently enabled in this repository.

## Branches and pull requests

- Feature and maintenance pull requests target `dev`. Promotion from `dev` to `main` is owner-controlled.
- Never push directly to `dev` or `main`. GitHub rulesets determine the required checks and approvals.
- Keep active work in a Draft PR. Finish local tests, linting and review before marking it Ready.
- Require a completed CodeRabbit review of the exact current PR head. A skipped check, rate-limit response or green status without a submitted review is not a review. If automatic review does not start, use the Trigger review checkbox or comment `@coderabbitai review`; verify that the review commit SHA equals the current head.
- If findings need a change, return the PR to Draft and fix all open findings in one coherent signed commit and one push. Obtain a fresh current-head review after the fix.
- Enable squash auto-merge only after the current-head review is complete, findings are resolved or assessed, required checks are green and required approvals are present. Bind it to the reviewed SHA with `gh pr merge --auto --squash --match-head-commit "$REVIEWED_HEAD_SHA"`. Do not use paid review credits.
- There is no merge queue. Do not add a queue or `merge_group` triggers. Do not manually merge PRs or create merge/rebase commits.

## Workflows

- `.github/workflows/ci.yml` runs npm tests and coverage, a deployment dry run and the address check for pull requests targeting `dev`. Markdown- and `docs/`-only changes are excluded. Coverage upload is skipped for fork PRs.
- `.github/workflows/Zensical.yml` builds the Zensical site for documentation pull requests targeting `dev` or `main`. Documentation-input pushes to `main` build and publish the site to GitHub Pages. Zensical is installed from pinned PyPI requirements into `.venv-docs`; Python and venv come from Ubuntu APT with major.minor pins.
- `.github/workflows/release-please.yml` runs on pushes to `main` and creates or updates the release PR targeting `main`.
- CodeQL remains on GitHub's default setup. This repository has no assignment, labeler, security-alert-issue or additional security workflow. Labels and assignees are managed manually; monitor alerts in the GitHub Security tab and notifications.

## Dependencies and action locking

Dependabot updates GitHub Actions, npm packages, Docker images, Docker Compose images and Python requirements weekly, with a seven-day cooldown. It groups minor and patch updates, labels dependency PRs, assigns the owner and uses the `chore(deps)` commit prefix. Dependabot does not enable auto-merge.

Workflow action references and resolved commit SHAs are recorded in `.github/workflows/actions.lock`. Generate the file with `gh actions-lock`; do not edit it by hand.

## Code coverage

`ci.yml` uploads the Cobertura report from `npm run test:coverage` to GitHub Code Quality. Coverage comments apply only to pull requests targeting `dev` that are not documentation-only. Fork PRs receive a read-only token, so the upload is skipped. The Restrict code coverage rule is not enabled; it would need to be configured in the ruleset with the relevant job as a required check.
