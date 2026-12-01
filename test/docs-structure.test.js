import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(root, path), "utf8");

test("the documentation is English first, with the Swedish copy in docs/sv", () => {
  assert.ok(existsSync(join(root, "docs/sv/README.md")), "docs/sv/README.md is missing");
  assert.ok(!existsSync(join(root, "docs/eng")), "docs/eng is the old place of the English copy");
  assert.match(read("README.md"), /^# Plainword\n\nA Swedish plain-language reference/);
  assert.match(read("docs/sv/README.md"), /^# Plainword\n/);
  assert.match(read("docs/sv/README.md"), /## Kontinuerlig integration/);
  assert.match(read("README.md"), /\[docs\/sv\/README\.md\]\(docs\/sv\/README\.md\)/);
  assert.match(read("docs/sv/README.md"), /\[README\.md\]\(\.\.\/\.\.\/README\.md\)/);
});

test("both languages state the same Node.js requirement", () => {
  const english = read("README.md").match(/Node\.js (\d+)( or newer)?/)?.[1];
  const swedish = read("docs/sv/README.md").match(/Node\.js (\d+)( eller senare)?/)?.[1];
  assert.equal(english, "22");
  assert.equal(swedish, english);
});

test("every page in the navigation is produced by the documentation tool", () => {
  // The tool writes to site-docs/ (git ignores it); leave it as it was found.
  const out = join(root, "site-docs");
  const existed = existsSync(out);
  try {
    const built = spawnSync("node", ["tools/docs-site.mjs"], { cwd: root, encoding: "utf8" });
    assert.equal(built.status, 0, built.stderr);
    const nav = [...read("zensical.toml").matchAll(/\{\s*"[^"]+"\s*=\s*"([^"]+\.md)"\s*\}/g)].map((m) => m[1]);
    assert.deepEqual(nav, ["index.md", "sv/README.md"]);
    for (const page of nav) assert.ok(existsSync(join(out, page)), `${page} is in the navigation but not in the site`);
    assert.doesNotMatch(readFileSync(join(out, "sv/README.md"), "utf8"), /\]\(\.\.\/\.\.\/README\.md\)/, "the link to the English page is not rewritten");
  } finally {
    if (!existed) rmSync(out, { recursive: true, force: true });
  }
});
