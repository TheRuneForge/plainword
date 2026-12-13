import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(join(root, path), "utf8");

// The tool only writes below the working directory; build/ is where generated output goes.
const build = join(root, "build");
function inBuild(run) {
  const existed = existsSync(build);
  mkdirSync(build, { recursive: true, mode: 0o700 });
  const fixture = mkdtempSync(join(build, "docs-test-"));
  try {
    return run(fixture);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
    if (!existed) rmSync(build, { recursive: true, force: true });
  }
}
test("the documentation is English first, with the Swedish copy in docs/sv", () => {
  assert.ok(existsSync(join(root, "docs/sv/README.md")), "docs/sv/README.md is missing");
  assert.ok(!existsSync(join(root, "docs/eng")), "docs/eng is the old place of the English copy");
  assert.match(read("README.md"), /^# Plainword\n\nA Swedish plain-language reference/);
  assert.match(read("docs/sv/README.md"), /^# Plainword\n/);
  assert.match(read("docs/sv/README.md"), /## Kontinuerlig integration/);
  assert.match(read("README.md"), /\[docs\/sv\/README\.md\]\(docs\/sv\/README\.md\)/);
  assert.match(read("docs/sv/README.md"), /\[README\.md\]\(\.\.\/\.\.\/README\.md\)/);
});

// The code spans of a document: commands, paths and names. They are the same in both languages
// apart from the placeholder syntax (__NAME__ and __NAMN__).
function codeSpans(path) {
  const text = read(path).replace(/```[\s\S]*?```/g, "");
  return [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].replace("__NAMN__", "__NAME__")).sort();
}

test("both languages have the same headings in the same order and the same code spans", () => {
  const headings = (path) => read(path).split("\n").filter((l) => l.startsWith("#")).map((l) => l.match(/^#+/)[0]);
  assert.deepEqual(headings("docs/sv/README.md"), headings("README.md"));
  assert.deepEqual(codeSpans("docs/sv/README.md"), codeSpans("README.md"));
  const node = (path, pattern) => read(path).match(pattern)?.[1];
  assert.equal(node("README.md", /Node\.js (\d+) or newer/), "22");
  assert.equal(node("docs/sv/README.md", /Node\.js (\d+) eller senare/), "22");
});

