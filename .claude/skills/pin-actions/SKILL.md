---
name: pin-actions
description: Check that every external GitHub Actions `uses:` reference uses a readable release tag with an immutable resolution in actions.lock.
---

1. List all `uses:` lines in `.github/workflows/*.yml`.
2. Require a semantic release tag (`@vN.N.N`) and an exact dependency key in `.github/workflows/actions.lock` with a valid 40-character commit resolution. Local `./` and `docker://` references are exempt.
3. Workflows are changed only by Dependabot. Report findings instead of editing.
