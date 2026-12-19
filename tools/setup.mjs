#!/usr/bin/env node
// Setup for Cloudflare Workers Builds. Run it as the first part of the Deploy
// command (see "Cloudflare Workers Builds" in README.md):
//
//   node tools/setup.mjs --workers-build && cd build && npx wrangler deploy
//   node tools/setup.mjs --preview && npx wrangler preview --config build/wrangler.jsonc
//   node tools/setup.mjs --check            only look, change nothing
//   node tools/setup.mjs --postinstall      run by npm after the build command; prepares branch builds
//
// The first line is the Deploy command, for the production branch. The second is the command for
// builds of other branches (preview builds): it renders the same copy, without routes, against a database of its own,
// "<D1_DATABASE_NAME>-preview" (created if missing, migrated), and never touches the production
// database. --workers-build refuses to run
// when Workers Builds says the branch is not main (or does not say), so a preview build run with the
// production command stops before it touches anything. The guard is a safety net against a wrong
// command, not a barrier against a branch whose own copy of this script has been changed: a branch
// build runs that branch's code with the build token.
//
// It finds the D1 database named by D1_DATABASE_NAME (default "plainword") and
// creates it only when no database with exactly that name exists. Nothing is
// ever deleted, renamed, emptied or recreated. It then renders a copy of the
// repo into build/ with tools/render.mjs (values from the Workers Builds build
// variables listed in cloudflare.example.env, plus the database ID it found),
// adds the documentation site and applies pending D1 migrations to that
// database. The Worker needs no cron trigger, KV namespace, R2 bucket or other
// resource, so D1 is the only thing created.
//
// The build token arrives as CLOUDFLARE_API_TOKEN. It is only sent to the
// Cloudflare API and to wrangler through the environment, and is never printed.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { domainToASCII, pathToFileURL, fileURLToPath } from "node:url";

// The same pattern as ALIAS_AS_ASCII in tools/render.mjs (a test keeps them equal): the alias after punycode
// conversion, at most 253 characters, labels of at most 63.
const ALIAS_AS_ASCII = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;

const WORKER = "plainword"; // the "name" in wrangler.jsonc
const PRODUCTION_BRANCH = "main";
const API = "https://api.cloudflare.com/client/v4";
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
// An alias host may be written with å, ä or ö; the Worker compares it in its punycode form.
const ALIAS = /^(?=.{1,253}$)([a-z0-9åäö]([a-z0-9åäö-]*[a-z0-9åäö])?\.)+[a-z]{2,}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT = /^[0-9a-f]{32}$/;

export class SetupError extends Error {}

function declaredNames(root) {
  return [...readFileSync(join(root, "cloudflare.example.env"), "utf8").matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]);
}

// Only these programs are ever started, with an argument list and never a shell.
const PROGRAMS = new Set(["node", "npx", "python3", "sh"]);
export function realRun(command, args, { cwd, env }) {
  if (!PROGRAMS.has(command)) throw new SetupError(`refusing to run ${command}`);
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: `${result.stderr ?? ""}${result.error?.message ?? ""}` };
}

const ANSI_ESCAPE_PATTERN = new RegExp(String.fromCodePoint(27) + String.raw`\[[0-9;]*m`, "g");
const redact = (text, token) => text.split(token).join("***").replace(ANSI_ESCAPE_PATTERN, "");
const lastLines = (text, count = 12) => text.trim().split("\n").slice(-count).join("\n");

// Settings that end up inside quoted strings of wrangler.jsonc, JavaScript or an
// HTML attribute may not hold a quote, a backslash, a newline or any other
// control character. The checked values, trimmed, are what the renderer gets.
const PREVIEW_SUFFIX = "-preview";
const SAFE = {
  PUBLIC_HOST: HOST,
  ALIAS_HOST: ALIAS,
  // Exact host names: the Worker compares them with the host name Turnstile reports, so no wildcards.
  TURNSTILE_HOSTNAMES: /^[A-Za-z0-9.-]+(, ?[A-Za-z0-9.-]+)*$/,
  TURNSTILE_SITE_KEY: /^[A-Za-z0-9_-]+$/,
  // The Access team domain and the application's audience tag; the Worker checks every token against them.
  CF_ACCESS_TEAM_DOMAIN: /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/,
  // One audience tag, or up to ten separated by commas (one per Access application that covers a host).
  CF_ACCESS_AUD: /^[a-f0-9]{16,128}(,[a-f0-9]{16,128}){0,9}$/,
  // The one person who may create the first admin account (the Worker compares it in lower case).
  ACCESS_FIRST_ADMIN: /^[^\s@"'\\<>]+@[^\s@"'\\<>]+\.[^\s@"'\\<>]+$/,
  THEME_KEY_PREFIX: /^[A-Za-z0-9_.-]+$/,
  THEME_COOKIE_DOMAIN: /^[A-Za-z0-9.-]+$/,
};
// Former names of the Access settings. A value left under an old name would otherwise be ignored
// without a word, and /admin would stay locked.
const RENAMED = { ACCESS_TEAM_DOMAIN: "CF_ACCESS_TEAM_DOMAIN", ACCESS_AUD: "CF_ACCESS_AUD" };
function checkSettings(get, build) {
  for (const [old, current] of Object.entries(RENAMED)) {
    if (get(old)) throw new SetupError(`${old} is now called ${current}. Rename the variable (under Settings → Builds for Workers Builds).`);
  }
  if (build && !get("PUBLIC_HOST")) throw new SetupError("PUBLIC_HOST is missing. Add it as a build variable under Settings → Builds.");
  const checked = new Map();
  for (const [name, pattern] of Object.entries(SAFE)) {
    // Host names are not case sensitive, and the Worker compares the team domain in lower case.
    const value = name === "CF_ACCESS_TEAM_DOMAIN" || name === "ACCESS_FIRST_ADMIN" ? get(name).toLowerCase() : get(name);
    if (value && !pattern.test(value)) throw new SetupError(`${name} has an unexpected shape (no quotes, spaces or line breaks; host names as plain names).`);
    checked.set(name, value);
  }
  // tools/render.mjs converts the alias host to punycode, which is how Cloudflare stores it. Check here, before
  // any request is made, that the conversion works and fits in a host name, so setup does not stop after it
  // has created the database.
  const alias = domainToASCII(checked.get("ALIAS_HOST"));
  if (checked.get("ALIAS_HOST") !== "" && !ALIAS_AS_ASCII.test(alias)) throw new SetupError("ALIAS_HOST is not a valid host name.");
  // Shown as text on the page.
  const siteFamily = get("SITE_FAMILY");
  if ([...siteFamily].some((char) => { const code = char.codePointAt(0); return code < 32 || code === 127; }) || /[<>]/.test(siteFamily)) throw new SetupError("SITE_FAMILY may not contain line breaks, control characters, < or >.");
  return checked;
}

// Checks every value that is used, before any request is made.
function readConfig(env, build) {
  const get = (name, fallback = "") => (env[name] ?? "").trim() || fallback;
  const token = get("CLOUDFLARE_API_TOKEN");
  if (!token) throw new SetupError("CLOUDFLARE_API_TOKEN is missing. Workers Builds provides it from the API token chosen under Settings → Builds.");
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) throw new SetupError("CLOUDFLARE_API_TOKEN looks malformed.");
  const account = get("CLOUDFLARE_ACCOUNT_ID");
  if (account && !ACCOUNT.test(account)) throw new SetupError("CLOUDFLARE_ACCOUNT_ID must be 32 hex characters.");
  const dbName = get("D1_DATABASE_NAME", "plainword");
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/i.test(dbName)) throw new SetupError("D1_DATABASE_NAME may only contain letters, digits, _ and -.");
  const pinnedId = get("D1_DATABASE_ID");
  // The example value is a placeholder, not a pin.
  const pinned = pinnedId && !/^0+(-0+)*$/.test(pinnedId) ? pinnedId : "";
  if (pinned && !UUID.test(pinned)) throw new SetupError("D1_DATABASE_ID must be a UUID, or left empty.");
  const checked = checkSettings(get, build);
  return { checked, token, account, dbName, pinned, skipDocs: get("SKIP_DOCS") === "1" };
}

// Everything that talks to the Cloudflare API goes through the function this
// returns. The host is fixed and the path must stay under /accounts, with no
// dot segments.
function makeApi(fetchImpl, token) {
  return async function api(method, path, body) {
    const shown = path.split("?")[0];
    if (!/^\/accounts(\/[A-Za-z0-9_-]+)*(\?[A-Za-z0-9_=&%.-]*)?$/.test(path)) throw new SetupError(`refusing to call ${shown}`);
    let response;
    try {
      response = await fetchImpl(`${API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw new SetupError(`${method} ${shown} failed: ${redact(String(error?.message ?? error), token)}`);
    }
    const json = await response.json().catch(() => ({}));
    if (!response.ok || json.success === false) {
      const errors = Array.isArray(json.errors) ? json.errors : [];
      const detail = errors.map((e) => `${e.message} [code: ${e.code}]`).join("; ");
      const suffix = detail ? `: ${redact(detail, token)}` : "";
      throw new SetupError(`${method} ${shown} -> HTTP ${response.status}${suffix}`);
    }
    return json.result;
  };
}

// A given ID is trusted as it is; otherwise the token must see exactly one
// account, or exactly one account that already holds this Worker.
async function findAccount(api, given) {
  if (given) return given;
  const accounts = await api("GET", "/accounts");
  if (!Array.isArray(accounts) || accounts.some((a) => !ACCOUNT.test(a?.id ?? ""))) throw new SetupError("Unexpected answer from the accounts API.");
  if (accounts.length === 1) return accounts[0].id;
  // Every account must answer: a failed listing could hide the real owner of
  // the Worker, and then no other account may be chosen in its place.
  const holders = await Promise.all(
    accounts.map(async (candidate) => {
      const scripts = await api("GET", `/accounts/${candidate.id}/workers/scripts`).catch(() => undefined);
      if (!Array.isArray(scripts)) throw new SetupError("Could not list the Workers of every account the token sees. Set CLOUDFLARE_ACCOUNT_ID as a build variable.");
      return scripts.some((s) => s.id === WORKER) ? [candidate.id] : [];
    }),
  );
  const matches = holders.flat();
  return matches.length === 1 ? matches[0] : "";
}

// The database is found by its exact name only.
async function findDatabase(api, account, dbName) {
  for (let page = 1; ; page++) {
    const list = await api("GET", `/accounts/${account}/d1/database?name=${encodeURIComponent(dbName)}&per_page=100&page=${page}`);
    if (!Array.isArray(list)) throw new SetupError("Unexpected answer from the D1 API.");
    const found = list.find((d) => d?.name === dbName);
    if (found || list.length < 100) return found;
  }
}

const requireId = (database) => {
  if (!UUID.test(database?.uuid ?? "")) throw new SetupError("The D1 API returned a database without a valid ID.");
  return database;
};

// A pinned ID must belong to the database with that name, so a typo can never
// point the migrations at another database.
function checkPin(database, pinned, dbName) {
  if (database) requireId(database);
  if (database && pinned && database.uuid.toLowerCase() !== pinned.toLowerCase()) {
    throw new SetupError(`D1_DATABASE_ID does not match the database named "${dbName}". Remove one of them from the build variables; nothing was changed.`);
  }
  if (!database && pinned) {
    throw new SetupError(`D1_DATABASE_ID is set but no database named "${dbName}" exists. Fix the name or remove the ID; nothing was created.`);
  }
}

// A preview must never migrate or use the production database, however the name came about (for
// example a production database that was once named "<name>-preview"). It is refused when it is the
// pinned production ID, the database of the production name, or a database the production Worker is
// bound to. Nothing has been changed when this runs.
async function refuseProductionDatabase(api, account, preview, config, dbName) {
  const same = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
  const production = await findDatabase(api, account, config.dbName);
  let bound = [];
  try {
    const settings = await api("GET", `/accounts/${account}/workers/scripts/${WORKER}/settings`);
    bound = Array.isArray(settings?.bindings) ? settings.bindings.filter((b) => b?.type === "d1").map((b) => b.database_id ?? b.id) : [];
  } catch (error) {
    // A Worker that was never deployed has no settings, and so no database to protect.
    if (!/HTTP 404/.test(String(error?.message))) throw error;
  }
  if (same(preview.uuid, config.pinned) || same(preview.uuid, production?.uuid) || bound.some((id) => same(id, preview.uuid))) {
    throw new SetupError(`The preview database "${dbName}" is the production database. Use another D1_DATABASE_NAME; nothing was changed.`);
  }
}

async function createDatabase(api, account, dbName) {
  try {
    return requireId(await api("POST", `/accounts/${account}/d1/database`, { name: dbName }));
  } catch (error) {
    // Another build may have created it a moment ago; use it if so.
    const found = await findDatabase(api, account, dbName).catch(() => undefined);
    if (!found) throw error;
    return requireId(found);
  }
}

// The final `wrangler deploy` runs in a shell without CLOUDFLARE_ACCOUNT_ID and
// must use the account the migrations used, so the rendered copy (never a
// tracked file) names it. Stops if the config has no place for it.
function pinAccount(outDir, account) {
  const file = join(outDir, "wrangler.jsonc");
  const text = readFileSync(file, "utf8");
  const marker = `"name": "${WORKER}",`;
  if (!ACCOUNT.test(account) || text.split(marker).length !== 2 || /"account_id"/.test(text)) {
    throw new SetupError("Could not add the account to the rendered wrangler.jsonc.");
  }
  writeFileSync(file, text.replace(marker, `${marker}\n  "account_id": "${account}",`));
}

// The migration and the preview runtime read the database from the rendered copy, so the copy is checked,
// not only the database that was looked up: every database_id in it must be the resolved database or the
// all-zero placeholder, never a literal some branch left in the template (which could be production).
export function checkRenderedBindings(outDir, database) {
  const text = readFileSync(join(outDir, "wrangler.jsonc"), "utf8");
  const ids = [...text.matchAll(/"database_id"\s*:\s*"([^"]*)"/g)].map((m) => m[1].toLowerCase());
  const allowed = new Set([database.uuid.toLowerCase(), "00000000-0000-0000-0000-000000000000"]);
  if (!ids.includes(database.uuid.toLowerCase()) || ids.some((id) => !allowed.has(id))) {
    throw new SetupError("The rendered wrangler.jsonc binds a database other than the one setup resolved. Nothing was migrated.");
  }
}

// The optional documentation under /docs needs Python 3.11.5+ with venv and ensurepip.
function buildDocs({ run, say, outDir, env }) {
  if (env.WORKERS_CI && env.WORKERS_CI_BRANCH && env.WORKERS_CI_BRANCH !== PRODUCTION_BRANCH) {
    say("Skipping the optional /docs bundle in a Worker preview build; docs.yml validates and publishes the documentation separately.");
    return;
  }
  const path = env.PATH ?? "";
  const python = run("python3", ["-c", "import sys, ensurepip, venv; sys.exit(sys.version_info < (3, 11, 5))"], { cwd: outDir, env: { PATH: path } });
  if (python.status !== 0) {
    say("Python 3.11.5 or newer with venv and ensurepip was not found; deploying without the documentation under /docs.");
    return;
  }
  const docs = run("sh", ["tools/docs-cloudflare.sh", "public"], { cwd: outDir, env: { PATH: path, HOME: env.HOME ?? "" } });
  if (docs.status !== 0) throw new SetupError(`documentation build failed:\n${lastLines(docs.stderr)}`);
  say("Built the documentation under /docs.");
}

export async function setup({
  argv = process.argv.slice(2),
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  run = realRun,
  say = console.log,
  root = resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  outDir = join(root, "build"),
  redirectRoot = root, // where .wrangler/deploy/config.json is written; the tests give it a directory of its own
} = {}) {
  const check = argv.includes("--check");
  const build = argv.includes("--workers-build");
  const previewFlag = argv.includes("--preview");
  const postinstall = argv.includes("--postinstall");
  if ([check, build, previewFlag, postinstall].filter(Boolean).length !== 1) throw new SetupError("Use exactly one of --workers-build, --preview, --postinstall or --check.");
  // Workers Builds names the branch it builds. Production resources are only created and migrated for main.
  // Outside Workers Builds (WORKERS_CI is not set) there is no branch to check. Inside it, a build whose
  // branch is unknown is refused as well, so the guard does not depend on one variable being present.
  const branch = (env.WORKERS_CI_BRANCH ?? "").trim();
  const inWorkersBuilds = (env.WORKERS_CI ?? "").trim() !== "";
  // npm runs --postinstall after "npm install", the build command. It does nothing except in a Workers
  // Builds build of a branch other than main: there it prepares the preview, so the default deploy
  // command for such branches (wrangler preview) finds the rendered copy without any setting.
  if (postinstall && (!inWorkersBuilds || !branch || branch === PRODUCTION_BRANCH)) return;
  const preview = previewFlag || postinstall;
  if (build && ((inWorkersBuilds && !branch) || (branch && branch !== PRODUCTION_BRANCH))) {
    throw new SetupError(
      branch
        ? `This build is for the branch "${branch}", not ${PRODUCTION_BRANCH}. Production is only deployed from ${PRODUCTION_BRANCH}; use node tools/setup.mjs --preview as the command for other branches.`
        : `Workers Builds did not say which branch this build is for (WORKERS_CI_BRANCH), so it is not treated as ${PRODUCTION_BRANCH}. Nothing was changed.`,
    );
  }
  const config = readConfig(env, build);
  const { checked, token, account: givenAccount, skipDocs } = config;
  // A preview has a database of its own, so it never touches the data of the production Worker and does
  // not depend on main having been deployed. D1_DATABASE_ID pins the production database only.
  const dbName = preview ? `${config.dbName}${PREVIEW_SUFFIX}` : config.dbName;
  const pinned = preview ? "" : config.pinned;
  if (dbName.length > 63) throw new SetupError(`D1_DATABASE_NAME is too long for a preview database name ("${dbName}").`);
  const api = makeApi(fetchImpl, token);

  const account = await findAccount(api, givenAccount);
  if (!account) throw new SetupError(`Could not identify the Cloudflare account for Worker "${WORKER}". Set CLOUDFLARE_ACCOUNT_ID as a build variable.`);
  say("Token works, account identified.");

  const found = await findDatabase(api, account, dbName);
  checkPin(found, pinned, dbName);
  if (preview && found) await refuseProductionDatabase(api, account, found, config, dbName);
  if (check) {
    say(`Would ${found ? "reuse" : "create"} D1 database "${dbName}".`);
    say("Nothing was changed.");
    return;
  }
  const database = found ? requireId(found) : await createDatabase(api, account, dbName);
  // Also a database that another build created a moment ago (createDatabase reuses it) is checked,
  // before anything is migrated.
  if (preview && !found) await refuseProductionDatabase(api, account, database, config, dbName);
  say(found ? `D1 database "${dbName}" exists; reusing it.` : `Created D1 database "${dbName}".`);

  // Render a copy with the build variables. The renderer only gets the
  // declared settings, never the token.
  const renderEnv = new Map([["PATH", env.PATH ?? ""]]);
  for (const name of declaredNames(root)) renderEnv.set(name, env[name] ?? "");
  for (const [name, value] of checked) renderEnv.set(name, value);
  // A preview copy never gets a custom-domain route: a stray `wrangler deploy` of it must not take
  // over the production host. render.mjs drops a route whose host is empty.
  if (preview) { renderEnv.set("PUBLIC_HOST", ""); renderEnv.set("ALIAS_HOST", ""); }
  renderEnv.set("D1_DATABASE_NAME", dbName);
  renderEnv.set("D1_DATABASE_ID", database.uuid);
  // wrangler preview reads its database from the previews block. Only a preview build puts a real
  // database there; any other build leaves an all-zero ID, so the block never names production.
  renderEnv.set("D1_PREVIEW_DATABASE_ID", preview ? database.uuid : "00000000-0000-0000-0000-000000000000");
  const rendered = run("node", [join(root, "tools/render.mjs"), "-", outDir], { cwd: root, env: Object.fromEntries(renderEnv) });
  if (rendered.status !== 0) throw new SetupError(`render failed:\n${rendered.stderr.trim()}`);
  pinAccount(outDir, account);
  checkRenderedBindings(outDir, database);
  say("Rendered the Worker into build/.");
  if (!skipDocs) buildDocs({ run, say, root, outDir, env });
  // Migrations run against the database resolved above and nothing else: the
  // rendered config in outDir names exactly that database.
  const wranglerEnv = { ...env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account, CI: "1" };
  const migrated = run("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--remote"], { cwd: outDir, env: wranglerEnv });
  if (migrated.status !== 0) {
    const output = redact(`${migrated.stdout}\n${migrated.stderr}`, token);
    throw new SetupError(`wrangler d1 migrations apply failed:\n${lastLines(output)}`);
  }
  say("Migrations applied.");
  if (postinstall) {
    // wrangler follows this redirect from the repo root, for "preview" as well as "deploy".
    mkdirSync(join(redirectRoot, ".wrangler/deploy"), { recursive: true });
    writeFileSync(join(redirectRoot, ".wrangler/deploy/config.json"), `${JSON.stringify({ configPath: "../../build/wrangler.jsonc" })}\n`);
  }
  say(preview ? "Preview build: the Worker is rendered into build/ and uses its own database." : "The deploy command now uploads the Worker from build/.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await setup();
  } catch (error) {
    console.error(`Setup failed: ${error instanceof SetupError ? error.message : "unexpected error"}`);
    process.exitCode = 1;
  }
}
