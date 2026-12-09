import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const dir = join(import.meta.dirname, "..", ".github", "workflows");
const read = (name) => readFileSync(join(dir, name), "utf8");
const on = (text) => text.match(/^on:\n((?:[ #].*\n|\n)*)/m)?.[1] ?? "";

test("development CI runs only for pull requests targeting dev", () => {
  assert.match(on(read("ci.yml")), /pull_request:\n\s+branches: \[dev\]/);
  assert.doesNotMatch(on(read("ci.yml")), /merge_group:|branches:.*main/);
});

test("release pull request CI runs only for pull requests targeting main", () => {
  assert.match(on(read("pr-ci.yml")), /pull_request:\n\s+branches: \[main\]/);
  assert.doesNotMatch(on(read("pr-ci.yml")), /merge_group:|schedule:/);
});

test("the redundant pull-request security workflow is absent", () => {
  assert.equal(existsSync(join(dir, "pr-security.yml")), false);
});

test("the pull request workflows do not use merge-queue concurrency groups", () => {
  assert.match(read("ci.yml"), /group: ci-/);
  assert.match(read("pr-ci.yml"), /group: pr-ci-/);
  assert.doesNotMatch(read("ci.yml") + read("pr-ci.yml"), /merge_group/);
});
