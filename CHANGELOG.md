# Changelog

## [1.3.2](https://github.com/TheRuneForge/plainword/compare/plainword-v1.3.1...plainword-v1.3.2) (2026-12-24)


### Bug Fixes

* stäng Docker-utforskaren och kontrollera hemligheter ([#170](https://github.com/TheRuneForge/plainword/issues/170)) ([279f309](https://github.com/TheRuneForge/plainword/commit/279f309735aeedba03d6f1dd4ab24552ebb128f3))

## [1.3.1](https://github.com/TheRuneForge/plainword/compare/plainword-v1.3.0...plainword-v1.3.1) (2026-12-24)


### Bug Fixes

* publicera inte fyndens detaljer i issues ([#172](https://github.com/TheRuneForge/plainword/issues/172)) ([367ffac](https://github.com/TheRuneForge/plainword/commit/367ffac619c0fe1ab8736c45c5521101d8974a66))

## [1.3.0](https://github.com/TheRuneForge/plainword/compare/plainword-v1.2.1...plainword-v1.3.0) (2026-12-15)


### Features

* admin accounts from Cloudflare Access, with a setup wizard and a preview database ([#107](https://github.com/TheRuneForge/plainword/issues/107)) ([97a1413](https://github.com/TheRuneForge/plainword/commit/97a141374e4cd2a34cf627a00cfb99f602f195d6))
* keep both workers.dev addresses on, turn on observability, patch ws ([#114](https://github.com/TheRuneForge/plainword/issues/114)) ([6e6bd74](https://github.com/TheRuneForge/plainword/commit/6e6bd746d172171007673ff24bcf3b3d0711b5fd))
* make preview builds safe with setup --preview ([#104](https://github.com/TheRuneForge/plainword/issues/104)) ([16d2f83](https://github.com/TheRuneForge/plainword/commit/16d2f83585f33033327e5fd5ff06475480eb1941))


### Bug Fixes

* address code quality findings ([#59](https://github.com/TheRuneForge/plainword/issues/59)) ([d0d8895](https://github.com/TheRuneForge/plainword/commit/d0d88959aa3cfacf6e1dae5ba0da4cd8551768d8))
* close the Semgrep SRI and Dockerfile alerts ([#81](https://github.com/TheRuneForge/plainword/issues/81)) ([9856819](https://github.com/TheRuneForge/plainword/commit/98568196f24dba3b790bc1045c7e30b5cf4909f7))
* **docker:** pin Node.js base image to 26.12.1 for CVE-2026-111497 ([#53](https://github.com/TheRuneForge/plainword/issues/53)) ([a81d560](https://github.com/TheRuneForge/plainword/commit/a81d560290ff19f573567deb684451308bb42b35))
* keep /docs scripts working on reload, drop suppressed Semgrep results, tighten setup checks ([#100](https://github.com/TheRuneForge/plainword/issues/100)) ([0d35edd](https://github.com/TheRuneForge/plainword/commit/0d35edde6569f6c6dbc14aff4427db4066af29b7))
* refuse an ALIAS_HOST label longer than 63 characters ([#116](https://github.com/TheRuneForge/plainword/issues/116)) ([5604f49](https://github.com/TheRuneForge/plainword/commit/5604f4982bf26cf8b01e4b321e238170227aeada))
* render ALIAS_HOST as punycode so the custom domain route matches the stored one ([#109](https://github.com/TheRuneForge/plainword/issues/109)) ([141da33](https://github.com/TheRuneForge/plainword/commit/141da33780853420b967c0229c22f73665aafccb))
* repair malformed macOS ignore patterns ([#55](https://github.com/TheRuneForge/plainword/issues/55)) ([be5924e](https://github.com/TheRuneForge/plainword/commit/be5924e8e9b8a958d24a31288ac3947140470331))
* restore the container HEALTHCHECK ([#101](https://github.com/TheRuneForge/plainword/issues/101)) ([64ea2dd](https://github.com/TheRuneForge/plainword/commit/64ea2dd7b492fe4850e0a406f6a6fda43d26d41c))

## Changelog
