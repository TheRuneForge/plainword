# Ubuntu baseline

This page is for coding agents and maintainers. Read it before you change a runner label, a package install in a workflow, the Dockerfile base image or the Dependabot configuration.

## The rule

- Every job on Linux runs on `ubuntu-latest`, which is Ubuntu 26.04 LTS (Resolute Raccoon, released April 2026). Do not write a fixed label such as `ubuntu-26.04`. The Docker image starts from `ubuntu:latest` pinned by digest, which is the same release.
- Only APT packages provide the system toolchains (Node.js, npm, Python). Node.js, npm and Python use the current versions available in the Ubuntu archive without version pins. Zensical is the one documented exception: its exact dependency set is pinned in `requirements-docs.txt` and installed from PyPI into the ignored repository-local `.venv-docs/`. It is used only for documentation and is separate from application dependencies. Python and venv still come from Ubuntu APT. Do not use `setup-node`, `setup-python`, `dtolnay/rust-toolchain` or similar actions. JavaScript dependencies such as `wrangler` and `c8` are not system packages: they come from `package-lock.json` with `npm ci`.
- APT packages are not version-pinned. Ubuntu APT supplies the current package versions, including Python, Node.js and npm. The test (`test/apt-pins.test.js`) checks that package install commands do not introduce version pins.
- Ubuntu selects the package versions for the release; security and bug-fix revisions arrive through the enabled Ubuntu archive pockets.
- `ca-certificates` is also installed without a pin; `apt-get upgrade` keeps it current.
- No downgrade override is needed because package versions are not pinned.
- `-o Acquire::Retries=3` makes apt retry a download that fails. Without it a single dropped connection to the archive fails the job (it did, on `security.ubuntu.com`).
- `echo /usr/bin >> "$GITHUB_PATH"` makes the installed programs come before the toolchains the runner image ships itself.
- Dependabot has no ecosystem for APT packages, so it does not touch these pins, and `.github/dependabot.yml` has none for them. It keeps the workflow actions, the npm packages, the Docker base image digest and the Python requirements current. No APT package versions need manual bumps; they follow the current candidates in the Ubuntu archive.

## Reference: what Ubuntu says is new in 26.04

The page to point at is the Ubuntu 26.04 LTS release notes, [summary for LTS users](https://documentation.ubuntu.com/release-notes/26.04/summary-for-lts-users/) (last updated 14 October 2026), section "Development". It says, among other things:

> Python has been updated from version 3.12 to 3.14. … Rust has been updated from version 1.75 to 1.93, while 1.91 and 1.92 are also available. … OpenJDK has been updated from version 21 to 25.

The same page gives GCC 14 to 15.2, LLVM 18 to 21 and glibc 2.39 to 2.43. It does not mention Node.js, npm, pipx, pip or venv; for those the archive is the source. [Changes in 26.04.1](https://documentation.ubuntu.com/release-notes/26.04/1/) (point release 27 August 2026) lists bug fixes in Main and Restricted and mentions none of the packages below, so the point release did not change them.

For the exact version of one package, use `https://packages.ubuntu.com/resolute/<package>`, or the archive index `http://archive.ubuntu.com/ubuntu/dists/resolute/<main|universe>/binary-amd64/Packages.gz`. The release notes disagree with the archive on Go (1.25 in the notes, `golang-go` 1.26 in the archive). No Go is installed here.

## The packages

The package versions were read from the Ubuntu archive indexes (`dists/resolute`, `dists/resolute-updates`, `dists/resolute-security`) on 2026-11-30. "Release version" is what 26.04 shipped with; "Newest in updates" is the newest version in `resolute-updates` or `resolute-security` on that date, and "none" means the archive has not changed the package since the release.

| Package | Pin | Release version | Component | Newest in updates | Installed by |
|---|---|---|---|---|---|
| `nodejs` | — | `22.22.1+dfsg+~cs22.19.15-1ubuntu1` | universe | none | `ci.yml`, `Zensical.yml`, `Dockerfile` |
| `npm` | — | `9.2.0~ds3-1` | universe | none | `ci.yml`, `Dockerfile` |
| `python3` | — | `3.14.3-0ubuntu2` | main | none | `Zensical.yml` |
| `python3.14` | — | `3.14.4-1` | main | `3.14.4-1ubuntu0.2` | `Zensical.yml` |
| `python3.14-minimal` | — | `3.14.4-1` | main | `3.14.4-1ubuntu0.2` | `Zensical.yml` |
| `libpython3.14-minimal` | — | `3.14.4-1` | main | `3.14.4-1ubuntu0.2` | `Zensical.yml` |
| `libpython3.14-stdlib` | — | `3.14.4-1` | main | `3.14.4-1ubuntu0.2` | `Zensical.yml` |
| `python3-venv` | — | `3.14.3-0ubuntu2` | universe | none | `Zensical.yml` |
| `python3.14-venv` | — | `3.14.4-1` | universe | `3.14.4-1ubuntu0.2` | `Zensical.yml` |

On 2026-12-01 the package versions in this table were matched against the package indexes of `resolute`, `resolute-updates` and `resolute-security` (main and universe). The Docs workflow installs `python3` and `python3-venv` from Ubuntu APT without version pins. The Docker image build has not been run.

`python3` and `python3-venv` are Ubuntu metapackages that select the release default Python series and its venv support. Their dependencies are not pinned, so Ubuntu manages compatible package versions as a set. `nodejs` holds its program itself.

## The container image

The Dockerfile starts from `ubuntu:latest` pinned by digest (the same image as `ubuntu:26.04`) and Dependabot's `docker` ecosystem moves the digest. It installs the current `nodejs` and `npm` packages from Ubuntu APT without version pins, and `ca-certificates` without a pin, and runs `apt-get update && apt-get upgrade -y` first, so an image build takes the updates and security fixes the archive holds at that moment.

## How Ubuntu changes a release

1. **A release is fixed when it ships.** The pocket `resolute` does not change after the release (its Release file is dated 23 April 2026). Anything newer is published in `resolute-updates` or `resolute-security`, and a pinned version stays installable from `resolute`.
2. **What is allowed into `-updates`.** Ubuntu's Stable Release Update rules ([Requirements](https://ubuntu.com/project/docs/SRU/reference/requirements)) allow updates for high-impact bugs: severe regressions, loss of user data, and packages that stop working because their environment changed. A few safe cases are added, such as an obviously safe patch to an application. New upstream versions with new features are not updated; a backport is requested instead. A new upstream microrelease (a bug-fix release such as 3.14.3 to 3.14.4) is acceptable when all of its changes qualify.
3. **Security fixes are a separate track** run by Ubuntu's security team and published in `-security`. They are outside the SRU process.
4. **Main and Universe.** Packages in Main get standard security maintenance, for 26.04 until May 2031. Security coverage for Universe comes through Expanded Security Maintenance with Ubuntu Pro, until May 2036 ([Ubuntu release cycle](https://ubuntu.com/about/release-cycle)). The "Component" column says which packages here are Universe. Universe packages are not all left without updates: in 24.04 `python3-pip`, `python3-venv`, `rustfmt` and `rust-clippy` received them, while `nodejs`, `npm` and `pipx` received none.
5. **Rust is delivered as versioned packages.** `rustc` is a thin package for the default version (1.93 on 26.04). Ubuntu lists 1.91, 1.92 and 1.93 as available on 26.04 ([Available Rust versions](https://ubuntu.com/developers/docs/reference/availability/rust)). A newer compiler arrives as a new package name (`rustc-1.9x`), not as a new version of `rustc`.

What that looks like in practice, read from the archive on 2026-11-30:

| Release | Package | Release version | In updates and security |
|---|---|---|---|
| 26.04 (7 months old) | python3.14 | 3.14.4-1 | 3.14.4-1ubuntu0.2: the same upstream version with a security revision |
| 26.04 | everything else in the table | see above | none |
| 24.04 (2.5 years old) | python3 | 3.12.3-0ubuntu1 | 3.12.3-0ubuntu2.1: the same upstream version |
| 24.04 | python3-pip | 24.0+dfsg-1ubuntu1 | 24.0+dfsg-1ubuntu1.3: the same upstream version |
| 24.04 | rustc, cargo, rustfmt, rust-clippy | 1.75.0+dfsg0ubuntu1-0ubuntu7 | 1.75.0+dfsg0ubuntu1-0ubuntu7.4: the same upstream version |
| 24.04 | nodejs, npm, pipx | 18.19.1+dfsg-6ubuntu5, 9.2.0~ds1-2, 1.4.3-1 | no update at all |

So within a release the upstream version of these packages does not change. What arrives is a new Ubuntu revision (`ubuntu0.2`, `ubuntu1.3`, `0ubuntu7.4`) with security and bug fixes. Packages that only Universe covers, such as Node.js and npm, may get nothing.

## What a pin means here

- Python, Node.js and npm are not pinned and follow the current versions in Ubuntu APT.
- The packages the pinned ones depend on are not pinned either (libraries, the C library, OpenSSL). They follow the archive, including its security updates.

## Changing a version

- **Within 26.04.** No APT package version changes are needed in the repository. Ubuntu maintains the default Python package family together and publishes compatible package dependencies in its archive.
- **A new release.** When GitHub moves `ubuntu-latest` to the next LTS, Ubuntu supplies that release's default toolchain versions. Review compatibility and update application constraints if needed; no APT version pins need changing. The Docker base image is updated independently by Dependabot.
- `test/apt-pins.test.js` ensures APT install commands remain unpinned.
