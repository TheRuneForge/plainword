// tools/setup.mjs runs in the Workers Builds deploy command. The Cloudflare API
// is replaced by a mocked fetch, and wrangler and the documentation build by a
// recording runner; the renderer (tools/render.mjs) is the real one.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SetupError, checkRenderedBindings, realRun, setup } from "../tools/setup.mjs";

const root = join(import.meta.dirname, "..");
const TOKEN = "tok_abcdefghijklmnopqrstuvwxyz0123456789";
const ACCOUNT = "a".repeat(32);
const UUID = "11111111-2222-3333-4444-555555555555";

function harness(t, { databases = [], env = {}, failCreate, failList, listStatus = 200, migrationStatus = 0, wranglerOutput = "", workerBindings, settingsStatus = 200, pythonStatus = 0 } = {}) {
  const outDir = mkdtempSync(join(tmpdir(), "setup-test-"));
  // The Wrangler redirect goes to a directory of its own, never into the working copy.
  const redirectRoot = mkdtempSync(join(tmpdir(), "setup-redirect-"));
  t.after(() => {
    rmSync(outDir, { recursive: true, force: true });
    rmSync(redirectRoot, { recursive: true, force: true });
  });
  const requests = [];
  const calls = [];
  const lines = [];
  const store = [...databases];
  const fetch = async (url, init = {}) => {
    const path = url.replace("https://api.cloudflare.com/client/v4", "");
    requests.push({ method: init.method, path, auth: init.headers?.Authorization });
    const reply = (status, result, errors) => ({
      ok: status < 400,
      status,
      json: async () => ({ success: status < 400, result, errors }),
    });
    if (path === "/accounts") return reply(200, [{ id: ACCOUNT, name: "x" }]);
    if (path.startsWith(`/accounts/${ACCOUNT}/d1/database?`)) {
      if (failList) return reply(500, null, [{ code: 1, message: failList }]);
      // Like the real API, a name filter also returns longer names that contain it.
      const wanted = new URL(`https://x${path}`).searchParams.get("name");
      return reply(listStatus, store.filter((d) => d.name.includes(wanted)));
    }
    if (path === `/accounts/${ACCOUNT}/d1/database` && init.method === "POST") {
      if (failCreate) return reply(400, null, [{ code: 7502, message: failCreate }]);
      const name = JSON.parse(init.body).name;
      // A new database has an ID of its own, never the one of an existing database.
      const created = { uuid: name.endsWith("-preview") ? PREVIEW_UUID : UUID, name };
      store.push(created);
      return reply(200, created);
    }
    if (path === `/accounts/${ACCOUNT}/workers/scripts/plainword/settings` && workerBindings) {
      return settingsStatus >= 400 ? reply(settingsStatus, null, [{ code: 1, message: "settings failed" }]) : reply(200, { bindings: workerBindings });
    }
    return reply(404, null, [{ code: 7003, message: "no route" }]);
  };
  const run = (command, args, options) => {
    if (command === "node") return spawnSync(command, args, { ...options, encoding: "utf8" });
    calls.push({ command, args, cwd: options.cwd, env: options.env });
    if (command === "python3") return { status: pythonStatus, stdout: "", stderr: "" };
    if (args.includes("migrations")) return { status: migrationStatus, stdout: wranglerOutput, stderr: "" };
    return { status: 0, stdout: "", stderr: "" };
  };
  const base = { PUBLIC_HOST: "terms.example.com", TURNSTILE_HOSTNAMES: "terms.example.com", SKIP_DOCS: "1", PATH: process.env.PATH };
  const go = (flag, extra = {}) =>
    setup({ argv: [flag], env: { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, ...base, ...env, ...extra }, fetch, run, say: (m) => lines.push(m), root, outDir, redirectRoot });
  return { go, requests, calls, lines, outDir, store, redirectFile: join(redirectRoot, ".wrangler/deploy/config.json") };
}
const writes = (h) => h.requests.filter((r) => r.method !== "GET");

test("an existing database is reused, never created, and its ID reaches the rendered config", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build");
  assert.deepEqual(writes(h), []);
  const config = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
  assert.match(config, new RegExp(`"database_id": "${UUID}"`));
  assert.match(config, /"database_name": "plainword"/);
  assert.doesNotMatch(config, /__[A-Z][A-Z0-9_]*__/);
  assert.match(config, /"pattern": "terms\.example\.com"/);
  assert.equal(config.match(/"pattern"/g).length, 1, "the empty alias route is dropped");
});

test("a missing database is created exactly once, under the given name", async (t) => {
  const h = harness(t, { env: { D1_DATABASE_NAME: "words" }, databases: [{ name: "words-old", uuid: "99999999-2222-3333-4444-555555555555" }] });
  await h.go("--workers-build");
  assert.equal(writes(h).length, 1);
  assert.equal(writes(h)[0].method, "POST");
  assert.deepEqual(h.store.map((d) => d.name), ["words-old", "words"]);
  assert.match(readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8"), new RegExp(`"database_id": "${UUID}"`));
  await h.go("--workers-build");
  assert.equal(writes(h).length, 1, "a second run finds it instead of creating another");
});

test("a database whose name only contains the wanted name is not taken for it", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword-staging", uuid: "99999999-2222-3333-4444-555555555555" }] });
  await h.go("--workers-build");
  assert.equal(writes(h).length, 1);
  assert.match(readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8"), new RegExp(UUID));
});

test("migrations run once, against the rendered copy, with the token only in the environment", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build");
  assert.equal(h.calls.length, 1);
  const [call] = h.calls;
  assert.deepEqual([call.command, ...call.args], ["npx", "wrangler", "d1", "migrations", "apply", "DB", "--remote"]);
  assert.equal(call.cwd, h.outDir);
  assert.equal(call.env.CLOUDFLARE_API_TOKEN, TOKEN);
  assert.equal(call.env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
  assert.ok(!call.args.some((a) => a.includes(TOKEN)));
});

test("--check only reads: nothing is created, rendered or migrated", async (t) => {
  for (const databases of [[], [{ name: "plainword", uuid: UUID }]]) {
    const h = harness(t, { databases });
    await h.go("--check");
    assert.deepEqual(writes(h), []);
    assert.deepEqual(h.calls, []);
    assert.deepEqual(readdirOrEmpty(h.outDir), []);
    assert.match(h.lines.join("\n"), databases.length ? /Would reuse/ : /Would create/);
  }
});
function readdirOrEmpty(dir) {
  return existsSync(dir) ? spawnSync("ls", ["-A", dir], { encoding: "utf8" }).stdout.split("\n").filter(Boolean) : [];
}

test("--check does not need PUBLIC_HOST, a build does", async (t) => {
  await harness(t).go("--check", { PUBLIC_HOST: "" });
  await assert.rejects(harness(t).go("--workers-build", { PUBLIC_HOST: "" }), /PUBLIC_HOST is missing/);
});

test("malformed input is rejected before any request is made", async (t) => {
  const cases = [
    [{ CLOUDFLARE_API_TOKEN: "" }, /CLOUDFLARE_API_TOKEN is missing/],
    [{ CLOUDFLARE_API_TOKEN: "short token!" }, /malformed/],
    [{ CLOUDFLARE_ACCOUNT_ID: "xyz" }, /32 hex/],
    [{ D1_DATABASE_NAME: "a/../b" }, /D1_DATABASE_NAME/],
    [{ D1_DATABASE_NAME: "" + "x".repeat(70) }, /D1_DATABASE_NAME/],
    [{ D1_DATABASE_ID: "nope" }, /UUID/],
    [{ PUBLIC_HOST: "bad host/x" }, /PUBLIC_HOST has an unexpected shape/],
    [{ ALIAS_HOST: "-x" }, /ALIAS_HOST/],
    [{ TURNSTILE_HOSTNAMES: 'a.example.com","x":"' }, /TURNSTILE_HOSTNAMES/],
    [{ CF_ACCESS_TEAM_DOMAIN: "team.example.com" }, /CF_ACCESS_TEAM_DOMAIN/],
    [{ CF_ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com","x":"' }, /CF_ACCESS_TEAM_DOMAIN/],
    [{ CF_ACCESS_AUD: "not-hex" }, /CF_ACCESS_AUD/],
    [{ CF_ACCESS_AUD: 'abc"def' }, /CF_ACCESS_AUD/],
    // A list is comma-separated hex tags without spaces, and at most ten.
    [{ CF_ACCESS_AUD: `${"a".repeat(64)}, ${"b".repeat(64)}` }, /CF_ACCESS_AUD/],
    [{ CF_ACCESS_AUD: `${"a".repeat(64)},` }, /CF_ACCESS_AUD/],
    [{ CF_ACCESS_AUD: Array(11).fill("a".repeat(64)).join(",") }, /CF_ACCESS_AUD/],
    // The Access settings were renamed; a value under the old name must not be ignored silently.
    [{ ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com" }, /ACCESS_TEAM_DOMAIN is now called CF_ACCESS_TEAM_DOMAIN/],
    [{ ACCESS_AUD: "a".repeat(64) }, /ACCESS_AUD is now called CF_ACCESS_AUD/],
    // The Worker matches the reported host name exactly, so a wildcard would reject every submission.
    [{ TURNSTILE_HOSTNAMES: "*.example.com" }, /TURNSTILE_HOSTNAMES/],
  ];
  for (const [extra, message] of cases) {
    const h = harness(t);
    await assert.rejects(h.go("--workers-build", extra), message);
    assert.deepEqual(h.requests, []);
  }
  await assert.rejects(harness(t).go("--bogus"), /exactly one/);
  await assert.rejects(setup({ argv: ["--check", "--workers-build"], env: {} }), SetupError);
});

test("a pinned D1_DATABASE_ID that disagrees with the named database stops everything", async (t) => {
  const mismatch = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await assert.rejects(mismatch.go("--workers-build", { D1_DATABASE_ID: "99999999-2222-3333-4444-555555555555" }), /does not match/);
  assert.deepEqual(writes(mismatch), []);
  assert.deepEqual(mismatch.calls, []);
  const absent = harness(t);
  await assert.rejects(absent.go("--workers-build", { D1_DATABASE_ID: UUID }), /nothing was created/);
  assert.deepEqual(writes(absent), []);
  // The placeholder from cloudflare.example.env is not a pin; a matching ID is accepted.
  await harness(t, { databases: [{ name: "plainword", uuid: UUID }] }).go("--workers-build", { D1_DATABASE_ID: "00000000-0000-0000-0000-000000000000" });
  await harness(t, { databases: [{ name: "plainword", uuid: UUID }] }).go("--workers-build", { D1_DATABASE_ID: UUID.toUpperCase() });
});

test("API errors stop the run without leaking the token, and nothing is migrated", async (t) => {
  const h = harness(t, { failList: `denied for ${TOKEN}` });
  await assert.rejects(h.go("--workers-build"), (error) => error instanceof SetupError && /HTTP 500/.test(error.message));
  assert.deepEqual(h.calls, []);
  const refused = harness(t, { listStatus: 403 });
  await assert.rejects(refused.go("--workers-build"), /HTTP 403/);
  const bad = harness(t, { databases: [{ name: "plainword", uuid: "not-a-uuid" }] });
  await assert.rejects(bad.go("--workers-build"), /valid ID/);
  assert.deepEqual(bad.calls, []);
});

test("a failed create that another build won is recovered by looking the database up again", async (t) => {
  const racing = harness(t, { failCreate: "already exists" });
  const outDir = racing.outDir;
  const real = async (url, init = {}) => {
    assert.ok(url.startsWith("https://api.cloudflare.com/client/v4/accounts/"));
    const ok = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result }) });
    if (init.method === "POST") return { ok: false, status: 400, json: async () => ({ success: false, errors: [{ code: 7502, message: "exists" }] }) };
    real.lists = (real.lists ?? 0) + 1;
    return ok(real.lists === 1 ? [] : [{ name: "plainword", uuid: UUID }]);
  };
  await setup({ argv: ["--workers-build"], env: { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, PUBLIC_HOST: "terms.example.com", SKIP_DOCS: "1", PATH: process.env.PATH }, fetch: real, run: (c, a, o) => (c === "node" ? spawnSync(c, a, { ...o, encoding: "utf8" }) : { status: 0, stdout: "", stderr: "" }), say() {}, root, outDir });
  assert.equal(real.lists, 2);
  assert.match(readFileSync(join(outDir, "wrangler.jsonc"), "utf8"), new RegExp(UUID));
  // When the database still cannot be found, the creation error is what is reported.
  const failing = harness(t, { failCreate: "quota" });
  await assert.rejects(failing.go("--workers-build"), /HTTP 400.*quota/);
});

test("a network failure is reported without the token", async (t) => {
  const h = harness(t);
  await assert.rejects(
    setup({ argv: ["--check"], env: { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT }, fetch: async () => { throw new Error(`boom ${TOKEN} \x1b[31mred\x1b[0m`); }, say() {}, root, outDir: h.outDir }),
    (error) => error.message.includes("boom *** red") && !error.message.includes(TOKEN) && !error.message.includes("\x1b"),
  );
});

test("the account is discovered when CLOUDFLARE_ACCOUNT_ID is absent", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", { CLOUDFLARE_ACCOUNT_ID: "" });
  assert.equal(h.requests[0].path, "/accounts");
  assert.equal(h.calls[0].env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
});

test("with several accounts, the one holding the Worker is chosen, otherwise setup stops", async (t) => {
  const other = "b".repeat(32);
  const make = (holder) => async (url, init = {}) => {
    const path = url.replace("https://api.cloudflare.com/client/v4", "");
    const ok = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result }) });
    if (path === "/accounts") return ok([{ id: other }, { id: ACCOUNT }]);
    if (path.endsWith("/workers/scripts")) return ok(path.includes(holder) ? [{ id: "plainword" }] : []);
    if (path.includes("/d1/database?")) return ok([{ name: "plainword", uuid: UUID }]);
    throw new Error(`unexpected ${init.method} ${path}`);
  };
  const outDir = mkdtempSync(join(tmpdir(), "setup-test-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const lines = [];
  const opts = { argv: ["--check"], env: { CLOUDFLARE_API_TOKEN: TOKEN }, say: (m) => lines.push(m), root, outDir };
  await setup({ ...opts, fetch: make(ACCOUNT) });
  assert.match(lines.join(), /Would reuse/);
  await assert.rejects(setup({ ...opts, fetch: make("c".repeat(32)) }), /Could not identify/);
  // One failed listing must not leave the other account as the only candidate.
  const flaky = make(ACCOUNT);
  const fetch = async (url, init) => (url.includes(`/accounts/${other}/workers/scripts`) ? { ok: false, status: 500, json: async () => ({ success: false }) } : flaky(url, init));
  const calls = [];
  await assert.rejects(setup({ ...opts, fetch: (u, i) => (calls.push(i?.method), fetch(u, i)) }), /Could not list the Workers/);
  assert.ok(!calls.includes("POST"));
});

test("a failing migration stops the run and its output has the token removed", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }], migrationStatus: 1, wranglerOutput: `error with ${TOKEN}` });
  await assert.rejects(h.go("--workers-build"), (error) => /migrations apply failed/.test(error.message) && !error.message.includes(TOKEN));
});

test("nothing printed contains the token", async (t) => {
  const h = harness(t);
  await h.go("--workers-build");
  assert.ok(!h.lines.join("\n").includes(TOKEN));
  assert.ok(!readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8").includes(TOKEN));
});

test("the documentation step runs when python3 is new enough and is skipped otherwise", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", { SKIP_DOCS: "" });
  assert.deepEqual(h.calls.map((c) => c.command), ["python3", "sh", "npx"]);
  assert.deepEqual(h.calls[1].args, ["tools/docs-cloudflare.sh", "public"]);
  assert.equal(h.calls[0].args[1], "import sys, ensurepip, venv; sys.exit(sys.version_info < (3, 11, 5))");
  assert.equal(h.calls[1].env.CLOUDFLARE_API_TOKEN, undefined, "the docs build never sees the token");
  assert.equal(h.calls[0].env.CLOUDFLARE_API_TOKEN, undefined);
});

test("the optional docs bundle is skipped when Python lacks the required version, venv or ensurepip", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }], pythonStatus: 1 });
  await h.go("--workers-build", { SKIP_DOCS: "" });
  assert.deepEqual(h.calls.map((c) => c.command), ["python3", "npx"]);
  assert.match(h.lines.join("\n"), /Python 3\.11\.5 or newer with venv and ensurepip was not found/);
});

test("the deploy command in the README is the one this script is built for", () => {
  const doc = readFileSync(join(root, "README.md"), "utf8");
  assert.ok(doc.includes("node tools/setup.mjs --workers-build && cd build && npx wrangler deploy"));
  assert.ok(!existsSync(join(root, ".github/workflows/deploy.yml")));
});

test("the default runner only starts the programs setup needs", () => {
  assert.throws(() => realRun("rm", ["-rf", "x"], { cwd: root, env: {} }), /refusing to run rm/);
  assert.equal(realRun("node", ["-e", "process.exit(0)"], { cwd: root, env: { PATH: process.env.PATH } }).status, 0);
});

test("the rendered config names the account, so the final deploy uses the one the migrations used", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", { CLOUDFLARE_ACCOUNT_ID: "" });
  const config = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
  assert.match(config, new RegExp(`"account_id": "${ACCOUNT}"`));
  assert.equal(config.match(/"account_id"/g).length, 1);
  assert.equal(h.calls[0].env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
  assert.doesNotMatch(readFileSync(join(root, "wrangler.jsonc"), "utf8"), /account_id/, "tracked config stays free of account values");
});

test("line breaks and quotes in settings are rejected before anything is created or migrated", async (t) => {
  const cases = {
    TURNSTILE_HOSTNAMES: ["a.example.com,\nb.example.com", "a.example.com\r\nb", 'a"b', "a.example.com;b", "a b"],
    PUBLIC_HOST: ["terms.example.com\nx.example.com"],
    ALIAS_HOST: ["alias.example.com\nx"],
    TURNSTILE_SITE_KEY: ['key"x', "key\nx"],
    THEME_KEY_PREFIX: ['a";alert(1);"', "a\nb"],
    THEME_COOKIE_DOMAIN: ['.example.com"'],
    SITE_FAMILY: ["Family\nName", "<b>x</b>"],
  };
  for (const [name, values] of Object.entries(cases)) {
    for (const value of values) {
      const h = harness(t);
      await assert.rejects(h.go("--workers-build", { [name]: value }), /unexpected shape|may not contain|PUBLIC_HOST/, `${name}=${JSON.stringify(value)}`);
      assert.deepEqual(writes(h), []);
      assert.deepEqual(h.calls, []);
    }
  }
});

test("an alias host written with å, ä or ö is accepted, as the Worker and the production check expect", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", { ALIAS_HOST: "tjänst.example.com", TURNSTILE_HOSTNAMES: "terms.example.com, xn--tjnst-hra.example.com" });
  // Cloudflare stores the domain as punycode, so the route is written that way: a route with å, ä or ö
  // never equals the stored one and wrangler would try to create the record again.
  const rendered = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
  assert.match(rendered, /"pattern": "xn--tjnst-hra\.example\.com"/);
  assert.doesNotMatch(rendered, /tjänst/);
  await assert.rejects(harness(t).go("--workers-build", { ALIAS_HOST: "tj\u00e4nst.example.com/x" }), /ALIAS_HOST/);
  await assert.rejects(harness(t).go("--workers-build", { ALIAS_HOST: "tj$nst.example.com" }), /ALIAS_HOST/);
});

test("an alias host that cannot be converted to a host name stops setup before any request is made", async (t) => {
  // "xn--a" passes the shape check but is not valid punycode. The second one fits in 253 characters as
  // typed and is longer than that once converted.
  // The third and fourth have a label over 63 characters in a name well under 253.
  for (const alias of ["xn--a.example.com", `${"ä".repeat(60)}.`.repeat(4) + "com", `${"a".repeat(64)}.example.com`, `${"ä".repeat(60)}.example.com`]) {
    const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
    await assert.rejects(h.go("--workers-build", { ALIAS_HOST: alias }), /ALIAS_HOST is not a valid host name/);
    assert.deepEqual(h.calls, [], alias);
    assert.deepEqual(h.requests, [], alias);
  }
});

test("setup and the renderer use the same alias host pattern", () => {
  const pattern = (text) => text.match(/const ALIAS_AS_ASCII = (\/.*\/);/)?.[1];
  const [setup, render] = ["tools/setup.mjs", "tools/render.mjs"].map((f) => readFileSync(join(root, f), "utf8"));
  assert.ok(pattern(render), "render.mjs defines ALIAS_AS_ASCII");
  assert.equal(pattern(setup), pattern(render));
});

test("only the checked, trimmed values are rendered; other settings are passed on untouched", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", {
    PUBLIC_HOST: " terms.example.com\n",
    ALIAS_HOST: "www.example.com ",
    TURNSTILE_HOSTNAMES: "terms.example.com, www.example.com",
    RELATED_SITE_HTML: "  <a href=\"https://x.example\">x</a>\n",
  });
  const config = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
  JSON.parse(config.replace(/^\s*\/\/.*$/gm, ""));
  assert.match(config, /"pattern": "terms\.example\.com"/);
  assert.match(config, /"pattern": "www\.example\.com"/);
  assert.match(config, /"TURNSTILE_HOSTNAMES": "terms\.example\.com, www\.example\.com"/);
  const about = readFileSync(join(h.outDir, "public/varfor.html"), "utf8");
  assert.ok(about.includes('  <a href="https://x.example">x</a>\n'), "RELATED_SITE_HTML is not trimmed");
});

const PREVIEW_UUID = "aaaaaaaa-2222-3333-4444-555555555555";

test("--preview uses a database of its own, never the production one, and migrates only that", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }, { name: "plainword-preview", uuid: PREVIEW_UUID }] });
  await h.go("--preview");
  assert.deepEqual(writes(h), [], "an existing preview database is reused");
  assert.equal(h.calls.length, 1, "the migration runs");
  const config = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
  assert.match(config, new RegExp(`"database_id": "${PREVIEW_UUID}"`));
  assert.match(config, /"database_name": "plainword-preview"/);
  assert.doesNotMatch(config, new RegExp(UUID));
  assert.match(config, new RegExp(`"account_id": "${ACCOUNT}"`));
  assert.doesNotMatch(config, /__[A-Z][A-Z0-9_]*__/);
  assert.match(h.lines.join("\n"), /Preview build: .* its own database/);
});

test("the previews block names the preview database in a preview build, and no real database in a production build", async (t) => {
  const preview = harness(t, { databases: [{ name: "plainword", uuid: UUID }, { name: "plainword-preview", uuid: PREVIEW_UUID }] });
  await preview.go("--preview");
  const previewConfig = JSON.parse(readFileSync(join(preview.outDir, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[\]}])/g, "$1"));
  assert.equal(previewConfig.previews.d1_databases[0].database_id, PREVIEW_UUID);
  assert.equal(previewConfig.previews.vars.TURNSTILE_HOSTNAMES, "terms.example.com");
  const production = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await production.go("--workers-build", { D1_PREVIEW_DATABASE_ID: UUID });
  const productionConfig = JSON.parse(readFileSync(join(production.outDir, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[\]}])/g, "$1"));
  assert.equal(productionConfig.d1_databases[0].database_id, UUID);
  assert.equal(productionConfig.previews.d1_databases[0].database_id, "00000000-0000-0000-0000-000000000000");
});

test("a preview copy has no route even when PUBLIC_HOST and ALIAS_HOST are set", async (t) => {
  for (const flag of ["--preview", "--postinstall"]) {
    const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
    await h.go(flag, { PUBLIC_HOST: "terms.example.com", ALIAS_HOST: "www.example.com", WORKERS_CI: "1", WORKERS_CI_BRANCH: "feature" });
    const config = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
    assert.doesNotMatch(config, /"pattern"/, flag);
    assert.doesNotMatch(config, /"pattern"|custom_domain": true/, flag);
  }
});

test("a preview refuses a database that is the production database, and changes nothing", async (t) => {
  const PREVIEW = "plainword-preview";
  const cases = {
    "the pinned production ID": { databases: [{ name: PREVIEW, uuid: UUID }], env: { D1_DATABASE_ID: UUID } },
    "a database the production Worker is bound to, as the API names it (database_id)": {
      databases: [{ name: PREVIEW, uuid: UUID }],
      workerBindings: [{ type: "d1", name: "DB", database_id: UUID }],
    },
    "a database the production Worker is bound to": {
      databases: [{ name: PREVIEW, uuid: UUID }],
      workerBindings: [{ type: "d1", name: "DB", id: UUID.toUpperCase() }],
    },
  };
  for (const [label, options] of Object.entries(cases)) {
    for (const flag of ["--preview"]) {
      const h = harness(t, options);
      await assert.rejects(h.go(flag), /is the production database/, `${label} ${flag}`);
      assert.deepEqual(writes(h), [], label);
      assert.equal(h.calls.length, 0, `${label}: no migrations`);
    }
  }
});

test("a preview database that another build created in the meantime is checked too", async (t) => {
  const h = harness(t);
  let lists = 0;
  const fetchImpl = async (url, init = {}) => {
    const ok = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result }) });
    if (init.method === "POST") return { ok: false, status: 400, json: async () => ({ success: false, errors: [{ code: 7502, message: "exists" }] }) };
    if (url.includes("/workers/scripts/plainword/settings")) return ok({ bindings: [{ type: "d1", name: "DB", id: PREVIEW_UUID }] });
    if (url.includes("/d1/database")) {
      lists++;
      const name = new URL(url).searchParams.get("name");
      return ok(lists === 1 || name !== "plainword-preview" ? [] : [{ name: "plainword-preview", uuid: PREVIEW_UUID }]);
    }
    return { ok: false, status: 404, json: async () => ({ success: false, errors: [{ code: 7003, message: "no route" }] }) };
  };
  const calls = [];
  await assert.rejects(
    setup({ argv: ["--preview"], env: { CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, PUBLIC_HOST: "terms.example.com", SKIP_DOCS: "1", PATH: process.env.PATH }, fetch: fetchImpl, run: (c, a, o) => (c === "node" ? spawnSync(c, a, { ...o, encoding: "utf8" }) : (calls.push(a), { status: 0, stdout: "", stderr: "" })), say() {}, root, outDir: h.outDir }),
    /is the production database/,
  );
  assert.deepEqual(calls, [], "nothing was migrated");
});

test("a preview database that is not a production database is used, also when the production Worker has bindings", async (t) => {
  const h = harness(t, {
    databases: [{ name: "plainword", uuid: UUID }, { name: "plainword-preview", uuid: PREVIEW_UUID }],
    workerBindings: [{ type: "d1", name: "DB", id: UUID }, { type: "kv_namespace", name: "KV", id: PREVIEW_UUID }],
    env: { D1_DATABASE_ID: UUID },
  });
  await h.go("--preview");
  assert.equal(h.calls.filter((c) => c.args.includes("migrations")).length, 1);
});

test("a failing settings lookup stops a preview instead of skipping the production check", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword-preview", uuid: PREVIEW_UUID }], workerBindings: [], settingsStatus: 500 });
  await assert.rejects(h.go("--preview"), /settings/);
  assert.equal(h.calls.length, 0);
});

test("--preview creates the preview database when it is missing, even if production was never deployed", async (t) => {
  const h = harness(t);
  await h.go("--preview");
  assert.deepEqual(h.store.map((d) => d.name), ["plainword-preview"]);
  assert.equal(h.calls.length, 1);
  assert.match(readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8"), /"database_name": "plainword-preview"/);
});

test("--preview ignores D1_DATABASE_ID, which pins the production database only", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--preview", { D1_DATABASE_ID: "99999999-2222-3333-4444-555555555555" });
  assert.deepEqual(h.store.map((d) => d.name).sort(), ["plainword", "plainword-preview"]);
});

test("--preview refuses a database name that leaves no room for the suffix", async (t) => {
  const h = harness(t);
  await assert.rejects(h.go("--preview", { D1_DATABASE_NAME: "a".repeat(60) }), /too long/);
  assert.deepEqual(writes(h), []);
});

test("the production build refuses a branch other than main before anything is requested", async (t) => {
  for (const branch of ["feature/x", "preview", "Main"]) {
    const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
    await assert.rejects(h.go("--workers-build", { WORKERS_CI_BRANCH: branch }), /not main.*--preview/);
    assert.deepEqual(h.requests, [], `${branch}: no API request`);
    assert.deepEqual(h.calls, []);
    assert.deepEqual(readdirOrEmpty(h.outDir), []);
  }
});

test("inside Workers Builds the production build also refuses an unknown branch", async (t) => {
  for (const extra of [{ WORKERS_CI: "1" }, { WORKERS_CI: "1", WORKERS_CI_BRANCH: "  " }]) {
    const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
    await assert.rejects(h.go("--workers-build", extra), /did not say which branch/);
    assert.deepEqual(h.requests, []);
    assert.deepEqual(h.calls, []);
  }
});

test("--preview works on any branch, and checks the settings like a build", async (t) => {
  for (const branch of ["feature/x", "main", ""]) {
    const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
    await h.go("--preview", { WORKERS_CI: "1", WORKERS_CI_BRANCH: branch });
    assert.equal(h.calls.length, 1, `${JSON.stringify(branch)}: the preview database is migrated`);
    assert.match(h.lines.join("\n"), /Created D1 database "plainword-preview"/);
  }
  await assert.rejects(harness(t).go("--preview", { PUBLIC_HOST: "bad host" }), /PUBLIC_HOST has an unexpected shape/);
});

test("a preview build needs no build variables: without a host name the Worker is rendered without a route", async (t) => {
  for (const flag of ["--preview", "--postinstall"]) {
    const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }], env: { PUBLIC_HOST: "", TURNSTILE_HOSTNAMES: "" } });
    await h.go(flag, { WORKERS_CI: "1", WORKERS_CI_BRANCH: "feature/x" });
    const config = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
    assert.doesNotMatch(config, /"pattern"/, flag);
    assert.doesNotMatch(config, /__[A-Z][A-Z0-9_]*__/, flag);
    assert.match(config, /"database_name": "plainword-preview"/);
  }
  await assert.rejects(harness(t).go("--workers-build", { PUBLIC_HOST: "" }), /PUBLIC_HOST is missing/);
});

test("the production build runs on main, and outside Workers Builds without a branch name", async (t) => {
  for (const extra of [{ WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" }, { WORKERS_CI_BRANCH: "main" }, { WORKERS_CI_BRANCH: " main\n" }, {}]) {
    const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
    await h.go("--workers-build", extra);
    assert.equal(h.calls.length, 1, "the migration runs");
  }
});

test("Worker preview postinstall skips the optional docs bundle", async (t) => {
  const h = harness(t);
  await h.go("--postinstall", { WORKERS_CI: "1", WORKERS_CI_BRANCH: "feature/x", SKIP_DOCS: "" });
  assert.equal(h.calls.length, 1, "only the preview database migration runs");
  assert.match(h.lines.join("\n"), /Skipping the optional \/docs bundle in a Worker preview build/);
});

test("--postinstall on a branch other than main prepares the preview, and points wrangler at the copy", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  const file = h.redirectFile;
  await h.go("--postinstall", { WORKERS_CI: "1", WORKERS_CI_BRANCH: "feature/x" });
  assert.deepEqual(h.store.map((d) => d.name).sort(), ["plainword", "plainword-preview"]);
  assert.equal(h.calls.length, 1, "the preview database is migrated");
  assert.match(readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8"), /"database_name": "plainword-preview"/);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { configPath: "../../build/wrangler.jsonc" });
});

test("--postinstall does nothing outside Workers Builds, on main, and when the branch is unknown", async (t) => {
  for (const extra of [{}, { WORKERS_CI_BRANCH: "feature/x" }, { WORKERS_CI: "1", WORKERS_CI_BRANCH: "main" }, { WORKERS_CI: "1" }, { WORKERS_CI: "1", WORKERS_CI_BRANCH: " " }]) {
    const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
    await h.go("--postinstall", extra);
    const file = h.redirectFile;
    assert.deepEqual(h.requests, [], JSON.stringify(extra));
    assert.deepEqual(h.calls, []);
    assert.deepEqual(readdirOrEmpty(h.outDir), []);
    assert.equal(existsSync(file), false);
  }
});

test("npm install runs --postinstall only inside Workers Builds, and does not need tools/ to exist otherwise", () => {
  const { scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.match(scripts.postinstall, /^node -e "if\(process\.env\.WORKERS_CI\)/);
  assert.match(scripts.postinstall, /tools\/setup\.mjs.*--postinstall/);
});

test("exactly one of --workers-build, --preview and --check is accepted", async () => {
  for (const argv of [["--preview", "--workers-build"], ["--preview", "--check"], ["--postinstall", "--preview"], []]) {
    await assert.rejects(setup({ argv, env: {} }), /exactly one/);
  }
});

test("the README gives the preview command that this script is built for, in both languages", () => {
  for (const file of ["README.md", "docs/sv/README.md"]) {
    const doc = readFileSync(join(root, file), "utf8");
    assert.ok(doc.includes("node tools/setup.mjs --preview && npx wrangler preview --config build/wrangler.jsonc"), file);
    assert.doesNotMatch(doc, /turn off Enable Preview Builds|stäng av Enable Preview Builds/, file);
  }
});

test("the Access team domain and audience reach the rendered config, and an unset pair stays empty", async (t) => {
  const aud = "0123456789abcdef".repeat(4);
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", { CF_ACCESS_TEAM_DOMAIN: "myteam.cloudflareaccess.com", CF_ACCESS_AUD: aud });
  const config = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
  assert.match(config, /"CF_ACCESS_TEAM_DOMAIN": "myteam\.cloudflareaccess\.com"/);
  assert.match(config, new RegExp(`"CF_ACCESS_AUD": "${aud}"`));
  const none = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await none.go("--workers-build");
  assert.match(readFileSync(join(none.outDir, "wrangler.jsonc"), "utf8"), /"CF_ACCESS_AUD": ""/);
});

test("the Access team domain is lower-cased before it is checked and rendered", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", { CF_ACCESS_TEAM_DOMAIN: "MyTeam.CloudflareAccess.com", CF_ACCESS_AUD: "0123456789abcdef".repeat(4) });
  assert.match(readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8"), /"CF_ACCESS_TEAM_DOMAIN": "myteam\.cloudflareaccess\.com"/);
});

test("a rendered config that binds another database than the resolved one is refused", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "setup-bind-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ZERO = "00000000-0000-0000-0000-000000000000";
  const OTHER = "99999999-8888-7777-6666-555555555555";
  const render = (...ids) => writeFileSync(join(dir, "wrangler.jsonc"), `{ "d1_databases": [${ids.map((id) => `{ "binding": "DB", "database_id": "${id}" }`).join(",")}] }`);
  const db = { uuid: UUID };
  render(UUID, ZERO);
  checkRenderedBindings(dir, db); // the resolved database and the placeholder are fine
  render(UUID.toUpperCase());
  checkRenderedBindings(dir, db);
  for (const ids of [[OTHER], [UUID, OTHER], [OTHER, UUID], [ZERO], []]) {
    render(...ids);
    assert.throws(() => checkRenderedBindings(dir, db), /binds a database other than/, ids.join());
  }
});

test("ACCESS_FIRST_ADMIN reaches the rendered config in lower case, and a bad value is refused", async (t) => {
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", { ACCESS_FIRST_ADMIN: "Boss@Example.com" });
  assert.match(readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8"), /"ACCESS_FIRST_ADMIN": "boss@example\.com"/);
  for (const bad of ['a"b@example.com', "a b@example.com", "nobody", "a@b"]) {
    await assert.rejects(harness(t).go("--workers-build", { ACCESS_FIRST_ADMIN: bad }), /ACCESS_FIRST_ADMIN/, bad);
  }
});

test("several Access audience tags reach the rendered config of production and previews", async (t) => {
  const aud = `${"0123456789abcdef".repeat(4)},${"fedcba9876543210".repeat(4)}`;
  const h = harness(t, { databases: [{ name: "plainword", uuid: UUID }] });
  await h.go("--workers-build", { CF_ACCESS_TEAM_DOMAIN: "myteam.cloudflareaccess.com", CF_ACCESS_AUD: aud });
  const config = readFileSync(join(h.outDir, "wrangler.jsonc"), "utf8");
  assert.equal(config.match(new RegExp(`"CF_ACCESS_AUD": "${aud}"`, "g"))?.length, 2);
});
