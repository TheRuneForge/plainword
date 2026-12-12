# Working rules

## Fixing review findings and failing CI

A review finding or a CI failure is a symptom. Before pushing a fix:

1. Find the root cause, and the whole class of problem it belongs to (for example "a path is checked before it is used", not just the line that was flagged).
2. Read the entire affected file or function, not only the flagged lines, and look for the same class of mistake and its neighbours: symbolic links, check-then-use races, relative paths and the working directory, ordering of checks against side effects, empty and missing input, other platforms.
3. Add a test for every case found, including the ones nobody flagged. A new test must fail without the fix.
4. Run the full test suite, then push once with everything fixed. Do not push a fix to see whether the reviewer or CI accepts it.
5. A fix is not done until CI is green and no review thread is open. Do not dismiss a code scanning alert or resolve a security finding to get there.

Feature and maintenance PRs target `main`; there is no intermediate `dev` branch. Keep a PR in Draft while work is in progress. Once it is final, mark it Ready for review, then verify a completed CodeRabbit review of the current PR head before enabling auto-merge. Start a manual review with either the Trigger review checkbox in CodeRabbit's status comment or @coderabbitai review. The comment reviews commits pushed since the last review; use @coderabbitai full review when the entire changeset needs to be reviewed again. SKIPPED, Review rate limited, or a green status without a completed review is not sufficient. If rate-limited, check @coderabbitai rate limit and wait for capacity to return before using one trigger once. Address the findings, capture the SHA from the latest CodeRabbit review, verify it matches the current PR head, then enable auto-merge with squash using gh pr merge --auto --squash --match-head-commit "$REVIEWED_HEAD_SHA". Freeze the PR head after enabling auto-merge: GitHub can keep it enabled after a write-access push, and CodeRabbit is not a required GitHub check. If a new commit appears, disable auto-merge immediately and repeat the review gate. Do this for every PR, including those that still need a required Code Owner review. GitHub waits for all remaining required checks and reviews; never bypass them. Do not manually merge, add a merge queue, or push directly to `main`. GitHub automatically deletes merged PR branches. If a defect is found after merge, open a new corrective PR rather than rewriting shared history. Work on one PR at a time.
