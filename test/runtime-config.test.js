import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { documentationLinks } from "./helpers/doc-links.js";
import { parseJsonc } from "./helpers/jsonc.js";

test("tracked production config cannot be sanitized into a preview-only config", async () => {
  const config = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");

  assert.match(config, /"name"\s*:\s*"plainword"/);
  assert.match(config, /"observability"\s*:\s*\{[\s\S]*?"enabled"\s*:\s*true/);
  assert.match(config, /"binding"\s*:\s*"DB"/);
  assert.match(config, /"pattern"\s*:\s*"__PUBLIC_HOST__"/);
  assert.match(config, /"pattern"\s*:\s*"__ALIAS_HOST__"/);
  assert.match(config, /"run_worker_first"\s*:\s*true/);
});

test("production config turns on logs, traces and issues, and redacts query strings", async () => {
  const config = parseJsonc(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  const observability = config.observability;

  assert.equal(observability.enabled, true);
  assert.equal(observability.logs.enabled, true);
  assert.equal(observability.logs.invocation_logs, true);
  assert.equal(observability.logs.persist, true);
  assert.equal(observability.traces.enabled, true);
  assert.equal(observability.traces.persist, true);
  assert.ok(observability.traces.head_sampling_rate > 0 && observability.traces.head_sampling_rate <= 1);
  assert.equal(observability.issues.enabled, true);
  assert.equal(observability.redact_query_string, true);
});

test("both workers.dev addresses stay on, so a production deploy never turns them off", async () => {
  const config = parseJsonc(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));

  assert.equal(config.preview_urls, true);
  assert.equal(config.workers_dev, true);
});

test("the lockfile resolves ws to a release without the pong memory exhaustion (GHSA-37g9-w4hg-h9qr)", async () => {
  const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));
  const versions = Object.entries(lock.packages)
    .filter(([path]) => path === "node_modules/ws" || path.endsWith("/node_modules/ws"))
    .map(([, entry]) => entry.version);

  assert.ok(versions.length > 0);
  for (const version of versions) {
    const [major, minor] = version.split(".").map(Number);
    assert.ok(major > 8 || (major === 8 && minor >= 23), `ws ${version} is vulnerable`);
  }
});

test("Previews get the same Access settings, their own observability, and Workers Caching stays off", async () => {
  const config = parseJsonc(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));

  assert.deepEqual(config.cache, { enabled: false });
  assert.deepEqual(config.previews.cache, { enabled: false });
  assert.equal(config.previews.vars.CF_ACCESS_TEAM_DOMAIN, config.vars.CF_ACCESS_TEAM_DOMAIN);
  assert.equal(config.previews.vars.CF_ACCESS_AUD, config.vars.CF_ACCESS_AUD);
  const observability = config.previews.observability;
  assert.equal(observability.enabled, true);
  assert.equal(observability.logs.enabled, true);
  assert.equal(observability.logs.persist, true);
  assert.equal(observability.traces.enabled, true);
  assert.equal(observability.traces.persist, true);
  assert.equal(observability.issues.enabled, true);
  assert.equal(observability.redact_query_string, true);
});

test("every top-level setting in wrangler.jsonc is explained with a link to Cloudflare's documentation", async () => {
  const lines = (await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8")).split("\n");
  const self = new Set(["$schema", "name", "main"]);
  for (const [index, line] of lines.entries()) {
    const key = line.match(/^ {2}"([^"]+)":/)?.[1];
    if (!key || self.has(key)) continue;
    let comment = "";
    for (let i = index - 1; i >= 0 && /^\s*\/\//.test(lines[i]); i -= 1) comment = `${lines[i]}\n${comment}`;
    assert.ok(documentationLinks(comment).length > 0, `${key} has no documented comment`);
  }
});

test("comments in wrangler.jsonc stay clear of what the renderer rewrites by pattern", async () => {
  // tools/render.mjs drops an empty route or Secrets Store entry with a regular expression over the
  // text and fills in every __NAME__; tools/setup.mjs inserts account_id after the "name" line. A
  // brace, a placeholder name or that line inside a comment would change what they remove or fill.
  const text = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  for (const line of text.split("\n").filter((entry) => /^\s*\/\//.test(entry))) {
    assert.doesNotMatch(line, /[{}]|__[A-Z][A-Z0-9_]*__|"name":/, line);
  }
});

test("only a link whose host is exactly developers.cloudflare.com counts as documentation", () => {
  assert.equal(documentationLinks("// https://developers.cloudflare.com/workers/").length, 1);
  for (const text of [
    "// https://developers.cloudflare.com.example.net/workers/",
    "// https://example.net/?https://developers.cloudflare.com/workers/",
    "// https://user@example.net/developers.cloudflare.com/workers/",
    "// http://developers.cloudflare.com/workers/",
    "// https://developers.cloudflare.com/",
    "// see developers.cloudflare.com/workers/",
  ]) {
    assert.deepEqual(documentationLinks(text), [], text);
  }
});
