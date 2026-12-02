import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

// ci.yml and security.yml run in the merge queue; the ruleset needs the same checks on the pull
// request head, so pr-ci.yml and pr-security.yml are copies that run on pull requests. The check
// names and SARIF categories must stay equal, or a required check never reports.
const read = (name) => readFileSync(join(import.meta.dirname, "..", ".github", "workflows", name), "utf8");
const lines = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1].trim());
const on = (text) => text.match(/^on:\n((?:[ #].*\n|\n)*)/m)?.[1] ?? "";

for (const [original, copy] of [
  ["ci.yml", "pr-ci.yml"],
  ["security.yml", "pr-security.yml"],
]) {
  test(`${copy} reports the same checks as ${original}, on pull requests`, () => {
    const a = read(original);
    const b = read(copy);
    assert.match(on(a), /merge_group:/);
    assert.match(on(b), /pull_request:/);
    assert.doesNotMatch(on(b), /merge_group:|schedule:|workflow_dispatch:/);
    assert.deepEqual(lines(b, /^ {4}name: (.+)$/gm), lines(a, /^ {4}name: (.+)$/gm));
    assert.deepEqual(lines(b, /^ {10}category: (.+)$/gm), lines(a, /^ {10}category: (.+)$/gm));
    assert.deepEqual(lines(b, /^ {2}([a-z-]+):\n {4}(?:name|runs-on):/gm), lines(a, /^ {2}([a-z-]+):\n {4}(?:name|runs-on):/gm));
  });
}

test("the pull request workflows do not use the merge-queue-only concurrency groups", () => {
  assert.match(read("pr-ci.yml"), /group: pr-ci-/);
  assert.match(read("pr-security.yml"), /group: pr-security-/);
});
