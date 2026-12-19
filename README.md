# Plainword

A Swedish plain-language reference that compares how terms are used in everyday speech and in official or legal language. Visitors can suggest terms, but nothing is published until an administrator has reviewed it.

The app is a Cloudflare Worker with a D1 database. All settings are `__NAME__` placeholders, so nothing specific to an environment is committed: your own values stay in a file git ignores or in Cloudflare build variables.

## Run your own copy

There are three ways, and they all end in the same app. Pick one.

| Way | You need | Runs on |
|---|---|---|
| [Docker](#docker) | Docker | Your own machine or server |
| [From your computer](#from-your-computer) | Node.js 22 or newer, a Cloudflare account | Cloudflare |
| [Cloudflare Workers Builds](#cloudflare-workers-builds) | A GitHub or GitLab account, a Cloudflare account | Cloudflare, on every push to `main` |

A GitHub or GitLab account is only needed for the last one. For the first two, download the source as a ZIP file or clone it.

### Docker

```sh
(umask 077; printf 'ADMIN_TOKEN=%s\n' "$(openssl rand -hex 32)" >> .env)
chmod 600 .env
docker compose up -d
```

Run the first command only once, if `.env` does not already contain `ADMIN_TOKEN`; keep that value for later restarts. Sign in at `/admin` with the value saved in `.env`.

Open <http://localhost:8787>. The review queue is at `/admin`; sign in there with the token. The database is kept in the `data` volume. Set `PUBLIC_HOST` to serve it under another host name, and `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` to let visitors suggest terms. Instead of typing the values on the command line you can put them in a file named `.env` next to `compose.yaml`; git ignores it.

The port is published on this machine only. To reach the app from other machines, put a reverse proxy with HTTPS in front of it; `BIND_ADDRESS=0.0.0.0` publishes the port on every network interface without encryption, so use that on a trusted network only. Use Docker Engine 28.3.3 or later; older versions let other hosts on the same network reach ports published on 127.0.0.1.

The image has a health check that asks the app for the start page. `docker ps` shows `healthy` once the database migrations are applied and the Worker is up, which takes up to about a minute and a half.

### Your values on Cloudflare

The two Cloudflare ways use the same values. They are listed in `cloudflare.example.env`:

| Name | Value |
|---|---|
| `PUBLIC_HOST` | The host name the site is served on, for example `terms.example.com`. The domain must be in your Cloudflare account. |
| `ALIAS_HOST` | Optional. A second host name that redirects to `PUBLIC_HOST`. |
| `D1_DATABASE_NAME`, `D1_DATABASE_ID` | Name and ID of your D1 database. |
| `TURNSTILE_SITE_KEY` | Site key of a Turnstile widget. Without it visitors cannot suggest terms. |
| `TURNSTILE_HOSTNAMES` | The host names the widget is allowed on, comma separated; normally the same as `PUBLIC_HOST`. |
| `THEME_KEY_PREFIX` | Name used for the theme setting in the browser, for example `plainword`. |
| `THEME_COOKIE_DOMAIN` | Optional. A parent domain to share the theme setting with your other sites. |
| `SITE_FAMILY` | Name shown for the default theme. |
| `ACCESS_FIRST_ADMIN` | Optional. The only e-mail address that may create the first admin account. |
| `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD` | Optional. The Cloudflare Access team domain (`yourteam.cloudflareaccess.com`) and the audience tag of the Access application that protects `/admin`, or several tags separated by commas (no spaces, at most ten) when different Access applications cover the custom domain, the `workers.dev` address and the previews. With them the Worker accepts admin accounts. |
| `RELATED_SITE_HTML` | Optional. HTML shown on the about page, for example a link to a related site. |

The commands below need Node.js; each step can also be done in the Cloudflare dashboard.

Do this once, before the first deploy:

1. Create the database. The command prints its ID:

   ```sh
   npx wrangler d1 create plainword
   ```

2. Create a Turnstile widget for `PUBLIC_HOST` in the Cloudflare dashboard and note its site key and secret key.
3. Create an API token for deploying, from the "Edit Cloudflare Workers" template, and add the permission Account: D1: Edit. It is the value of `CLOUDFLARE_API_TOKEN` below.

And this once, after the first deploy. Each command asks for the value; the secrets stay in place across later deploys:

```sh
npx wrangler secret put ADMIN_TOKEN --name plainword
```

```sh
npx wrangler secret put TURNSTILE_SECRET --name plainword
```

`ADMIN_TOKEN` is a long random string of your own choice, used to sign in at `/admin`. Put `/admin` behind Cloudflare Access as well.

**Admin accounts.** With `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` set, the first person who opens `/admin` through Cloudflare Access sees a setup wizard that offers to create the first admin account for the e-mail address Access signed them in with. The wizard is shown on every visit until an admin account exists, and an admin can open it again to add or remove accounts; the last account cannot be removed. The Worker never trusts a header: it checks the signature, audience, issuer and expiry of the `Cf-Access-Jwt-Assertion` token against the team's keys, so a request that did not pass through Access gets nothing. A change made through Access has to come from the site's own page (JSON, not marked as coming from another site), so another site cannot make an admin's browser change anything. The first account is not open to everyone the Access policy lets in: set `ACCESS_FIRST_ADMIN` to the one e-mail address that may create it, or, without it, enter `ADMIN_TOKEN` in the page when creating it, so the Access policy alone never decides who becomes admin. `ADMIN_TOKEN` keeps working next to the accounts. Without the two values there are no admin accounts and the token is the only way in. Docker has no Access, so there the token is the only way in. The tables are created and updated by the files in `migrations/` on every deploy.

### From your computer

```sh
cp cloudflare.example.env .cloudflare.env
```

Fill in `.cloudflare.env` (git ignores every `*.env` file except the example), sign in once and deploy:

```sh
npx wrangler login
```

```sh
sh tools/deploy.sh .cloudflare.env
```

Run the last command again whenever you want to deploy a newer version. `tools/deploy.sh` fills the values into a temporary copy, builds the documentation into `/docs` if python3 is installed, applies new database migrations, deploys the copy and removes it. Extra arguments go to `wrangler deploy`; `sh tools/deploy.sh .cloudflare.env --dry-run` builds without touching the database or uploading. If `.cloudflare.env` also has the lines `CLOUDFLARE_API_TOKEN=...` and `CLOUDFLARE_ACCOUNT_ID=...`, they are used and `wrangler login` is not needed; if either of the two is already exported in your shell, that value wins over the file.

### Cloudflare Workers Builds

Cloudflare builds and deploys every push to `main` from your repository. Nothing is stored in GitHub, and nothing account specific is committed: `wrangler.jsonc` keeps its `__NAME__` placeholders. `tools/setup.mjs --workers-build` looks up the D1 database by name, creates it only if it does not exist, renders the placeholders into `build/` with `tools/render.mjs`, adds the documentation under `/docs` and applies pending D1 migrations. The Worker needs no cron trigger, KV namespace or R2 bucket, so D1 is the only resource created.

In the Cloudflare dashboard:

1. Workers & Pages → Create → Import a repository, and pick this repository. The Worker must be named `plainword`. If the Worker already exists, open it, then Settings → Builds → Connect.
2. Settings → Builds → Build configuration:
   - Build command: `npm ci`
   - Deploy command: `node tools/setup.mjs --workers-build && cd build && npx wrangler deploy`
   - Production branch: `main`
3. Settings → Builds → Build variables and secrets: add `PUBLIC_HOST` and the other names from the table above that you use, as plain variables (`D1_DATABASE_NAME`, `ALIAS_HOST`, `TURNSTILE_*`, `THEME_*`, `SITE_FAMILY`, `RELATED_SITE_HTML`). Do not set `D1_DATABASE_ID`; it is looked up. The values are not secret and stay saved for later builds. A name that is not set counts as empty; a value that is set must be correct.
4. Settings → Builds → API token: create a user token (My Profile → API Tokens; Workers Builds supports user tokens only, not account-owned ones) with Account: Workers Scripts: Edit, Account: D1: Edit and, for the host name, Zone: Workers Routes: Edit on your zone, and select it here. The token Cloudflare creates by itself has no D1 permission. Add Account Settings: Read if the token can see more than one account, or set `CLOUDFLARE_ACCOUNT_ID` as a build variable. Setup writes the account it used into the rendered `build/wrangler.jsonc`, so the final deploy uses the same account as the migrations; if it cannot tell the accounts apart it stops before migrating.
5. Settings → Builds → Branch control: Enable Preview Builds may be on. Leave the non-production branch deploy command at its default, `npx wrangler preview`: on a branch other than `main`, the build command's `npm ci` runs `tools/setup.mjs --postinstall`, which renders the copy and makes wrangler use it. Setting the deploy command to `node tools/setup.mjs --preview && npx wrangler preview --config build/wrangler.jsonc` does the same thing explicitly. A preview build needs no build variables (the preview copy never has a route, even if `PUBLIC_HOST` is set) and renders the same copy against a database of its own, `plainword-preview` (created if missing and migrated; `D1_DATABASE_NAME` plus `-preview`), and never touches the production database, and the preview version is served on a preview URL (`preview_urls` is on in `wrangler.jsonc`). The production command refuses to run when Workers Builds names a branch other than `main`, or does not name one, so a preview build with the wrong command stops before it touches anything; the script assumes the production branch is `main`.

   Three things to know before switching previews on. First, Workers Builds runs the code of the branch it builds with the build token (Workers Scripts: Edit, D1: Edit), so anyone who can push a branch to the repository can run commands with that token; the guards above protect against a wrong command, not against a branch whose `tools/setup.mjs` has been changed. Keep push access to the repository to people you trust, or leave previews off. Second, every preview shares the one `plainword-preview` database, so previews of different branches see each other's data; it is separate from production, which a preview never touches. Third, `wrangler.jsonc` keeps both `workers.dev` addresses on (`workers_dev` for production, `preview_urls` for previews), because every production deploy sets both to what the file says and undoes a different setting made in the dashboard. Both addresses are public until Cloudflare Access protects them, and the production one serves the production database without the zone rules of the custom domain. Protect them with Cloudflare Access before a change that turns them on is merged (for a new Worker, right after the first deploy): for all Workers, for this Worker ("All traffic" or "Previews only"), or per host name, under the Worker's Access tab. A Worker-level policy for all traffic also puts the custom domain behind a sign-in. Each Access application signs its tokens with its own audience tag, and the most specific application that matches a host name wins (host name, then Worker, then account), so list the tag of every application that covers one of the addresses in `CF_ACCESS_AUD`, separated by commas; otherwise signing in to `/admin` through Access is refused on that address. A preview does not inherit the production secrets: set the ones it needs with `npx wrangler preview secret put`. Turnstile forms do not work on the `workers.dev` addresses, because `TURNSTILE_HOSTNAMES` lists the custom host names.
6. Once, after the first deploy, set the Worker secrets (see above): `npx wrangler secret put ADMIN_TOKEN --name plainword` and `TURNSTILE_SECRET`. Deploys never remove them.

**From zero to a running site, by command.** Almost everything can be done from a terminal; two steps cannot. The two steps are authorising Cloudflare's GitHub app for the repository (once per Cloudflare account, in the dashboard: Workers & Pages → Create → Import a repository, then pick the repository and stop before the last button) and creating the API tokens (a token cannot create itself). With those done and the repository cloned, export `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (the token needs Workers Scripts: Edit, D1: Edit, Workers CI: Edit and Zone: Workers Routes: Edit). `tools/deploy.sh` does not create the database, so create it first and put its ID in the values file; the Turnstile widget is made in the dashboard, as in the steps above:

```sh
npx wrangler d1 create plainword
```

```sh
cp cloudflare.example.env .cloudflare.env
```

Fill in `.cloudflare.env` with the database ID that the first command printed and your other values, then deploy once. That creates the Worker `plainword`, applies the migrations and uploads the code:

```sh
sh tools/deploy.sh .cloudflare.env
```

Once the build configuration below is in place, Workers Builds looks the database up by name and `D1_DATABASE_ID` is no longer needed. Then the secrets:

```sh
npx wrangler secret put ADMIN_TOKEN --name plainword
```

```sh
npx wrangler secret put TURNSTILE_SECRET --name plainword
```

Then the build configuration, which Wrangler has no command for but the Cloudflare API has. The IDs come from GitHub (`gh api repos/OWNER/REPO --jq '.id'` and `--jq '.owner.id'`) and from Cloudflare (`curl` against `/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts`, the field `tag` of the Worker). The calls are `PUT /accounts/$CLOUDFLARE_ACCOUNT_ID/builds/repos/connections` (repository connection), `POST .../builds/tokens` (build token, from a user token made in the dashboard), `POST .../builds/triggers` (the build and deploy commands and branch `main` from the list above) and `PATCH .../builds/triggers/{trigger_uuid}/environment_variables` (the build variables). The request bodies are in the Cloudflare API reference under Workers Builds. These calls have not been run against a real account in this repository's tests; the dashboard steps above are the tested way.

Safety rules of `tools/setup.mjs`, which must stay true: the database is found only by its exact name (`D1_DATABASE_NAME`, default `plainword`) and reused; it is created only when absent; nothing is deleted, renamed, emptied or recreated; migrations (`wrangler d1 migrations apply DB --remote`) run only against the database it resolved; if `D1_DATABASE_ID` is set and does not match that database, it stops; the token is only sent to the Cloudflare API and wrangler, never printed. `node tools/setup.mjs --check` (with `CLOUDFLARE_API_TOKEN` set) only reads and says what would be created. `--preview` does the same against the separate `-preview` database, and renders no route. A preview stops, before it changes anything, if its database is the pinned production ID or one the production Worker is bound to. Wrangler records applied migrations by file name, so never edit a migration file in `migrations/` that has been applied (also by a preview); add a new numbered file for each change. All API calls go through one function, which the tests in `test/setup.test.js` replace with a mock.

The earlier GitHub Actions deploy was removed. The repository secrets it used (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `PUBLIC_HOST`, `ALIAS_HOST`, `TURNSTILE_SITE_KEY`, `TURNSTILE_HOSTNAMES`, `D1_DATABASE_NAME`, `D1_DATABASE_ID`, `THEME_KEY_PREFIX`, `THEME_COOKIE_DOMAIN`, `SITE_FAMILY`, `RELATED_SITE_HTML`) are no longer used and can be deleted by the owner once Workers Builds has deployed successfully. Never put tokens, IDs or host names in the repository.

## Develop

```sh
npm ci
npm test
```

To try it locally without Docker, render a copy with your values and start it:

```sh
node tools/render.mjs .cloudflare.env build
```

The output directory must be `build` (or `dist`, `site-docs`, `.wrangler`) in the repository or a directory below the system temp directory, and an overlay directory must be below the working directory, the repository or the temp directory. The tool empties the whole output directory before it writes: everything in it is deleted, so keep none of your own files there. The directories on the way to it must belong to you and must not be writable by others (`chmod go-w`); a directory the tool creates itself is private.

```sh
(cd build && npx wrangler d1 migrations apply DB --local && npx wrangler dev)
```

## How the repository is organised

- `src/index.js` is the Worker entry point: routing, protection of `/admin` and the response policy (`src/response-policy.js`). `src/worker.js` holds the public terms and the review flow.
- `public/` holds the static pages (home page, admin, PWA files and themes).
- `migrations/` holds the D1 migrations in order, `wrangler.jsonc` the Worker configuration with `__NAME__` placeholders and `cloudflare.example.env` the names of all values.
- `tools/` has `deploy.sh`, `render.mjs`, `check-addresses.mjs` and the documentation tools (`docs-cloudflare.sh`); `scripts/check-production-domain.mjs` checks the production domain.
- `test/` holds the tests for `node --test`. `.githooks/pre-push` runs the tests, the deployment dry run and the address check before a push (enable it with `git config core.hooksPath .githooks`).
- `docker/` and `Dockerfile` run the app in a container. The documentation is written in English; `docs/sv` is the Swedish copy and `site/` the generated documentation site.

## Continuous integration

| Workflow | Runs on | What it does |
|---|---|---|
| `ci.yml` | non-Draft pull requests targeting `main`, excluding Markdown- and docs-only changes | Runs npm tests and coverage, dry-runs deployment, and checks addresses |
| `docs.yml` | non-Draft pull requests changing `docs/**`, `zensical.toml`, `requirements-docs.txt` or this workflow; matching pushes to `main`; manual dispatch | Builds with Zensical in the repository-local `.venv-docs/`; publishes to GitHub Pages only from `main` |

Action versions and resolved commit SHAs are recorded in `.github/workflows/actions.lock`. The runners are `ubuntu-latest` (Ubuntu 26.04), and Node.js, npm and Python come from Ubuntu APT without manual version pins; Zensical and its Python dependencies are pinned separately in `requirements-docs.txt`. Merging uses GitHub auto-merge with squash; there is no merge queue. A PR needs a completed CodeRabbit review of its current head and all checks and reviews required by the repository rulesets. Dependabot and repository rules are described in `docs/agents/repository-automation.md`.

Svenska: se [docs/sv/README.md](docs/sv/README.md).

## Sponsors & open-source support

<p align="center">
  <a href="https://coderabbit.link/er-kam">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/company-dark.svg">
      <img src="docs/assets/sponsors/company-light.svg" width="800" alt="Company sponsor: CodeRabbit">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://deepsource.com/pricing/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/deepsource-dark.svg">
      <img src="docs/assets/sponsors/deepsource-light.svg" width="800" alt="Open-source support: DeepSource">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://developers.openai.com/community/codex-for-oss">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/openai-dark.svg">
      <img src="docs/assets/sponsors/openai-light.svg" width="800" alt="Open-source support: OpenAI / Codex">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://claude.com/contact-sales/claude-for-oss">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/anthropic-dark.svg">
      <img src="docs/assets/sponsors/anthropic-light.svg" width="800" alt="Open-source support: Anthropic / Claude">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://semgrep.dev/pricing/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/semgrep-dark.svg">
      <img src="docs/assets/sponsors/semgrep-light.svg" width="800" alt="Open-source support: Semgrep">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://socket.dev/use-case/open-source-security">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/socket-dark.svg">
      <img src="docs/assets/sponsors/socket-light.svg" width="800" alt="Open-source support: Socket">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.sonarsource.com/open-source/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/sonarsource-dark.svg">
      <img src="docs/assets/sponsors/sonarsource-light.svg" width="800" alt="Open-source support: SonarSource">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/apps/renovate">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/renovate-dark.svg">
      <img src="docs/assets/sponsors/renovate-light.svg" width="800" alt="Open-source support: Renovate">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.cloudflare.com/lp/project-alexandria/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/cloudflare-dark.svg">
      <img src="docs/assets/sponsors/cloudflare-light.svg" width="800" alt="Open-source support: Cloudflare">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://www.docker.com/community/open-source/-application/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/docker-dark.svg">
      <img src="docs/assets/sponsors/docker-light.svg" width="800" alt="Open-source support: Docker">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/github-dark.svg">
      <img src="docs/assets/sponsors/github-light.svg" width="800" alt="Open-source support: GitHub">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://slack.com/pricing">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/slack-dark.svg">
      <img src="docs/assets/sponsors/slack-light.svg" width="800" alt="Open-source support: Slack">
    </picture>
  </a>
</p>

<p align="center"><sub>Free plans and open-source program access are not direct financial sponsorship or endorsement.</sub></p>
