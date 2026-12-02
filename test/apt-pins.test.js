import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const files = tracked.filter((f) => /(^|\/)Dockerfile[^/]*$/.test(f) || /^\.github\/.*\.ya?ml$/.test(f));

// Packages that carry a date or hash as their version, not a major.minor series.
const UNPINNED = new Set(["ca-certificates"]);

// Every package named in an `apt` or `apt-get` install command, as written.
function installed(text) {
  const joined = text.replace(/\\\n\s*/g, " ");
  const words = [];
  for (const [, args] of joined.matchAll(/\bapt(?:-get)?\b[^\n]*?\binstall\b([^\n&|;]*)/g)) {
    const list = args.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < list.length; i++) {
      // Options with a value in the next word, such as -o Acquire::Retries=3 and -t resolute.
      if (["-o", "-t", "--target-release", "--option"].includes(list[i])) i++;
      else if (!list[i].startsWith("-")) words.push(list[i]);
    }
  }
  return words.map((word) => {
    const [name, ...rest] = word.replace(/['"]/g, "").split("=");
    return { name, version: rest.join("="), quoted: /['"]/.test(word) };
  });
}

// What each file installs. A new install in another file fails the test until it is listed here.
const EXPECTED = {
  ".github/workflows/ci.yml": ["nodejs", "npm"],
  ".github/workflows/security.yml": ["nodejs", "npm"],
  ".github/workflows/pr-ci.yml": ["nodejs", "npm"],
  ".github/workflows/pr-security.yml": ["nodejs", "npm"],
  ".github/workflows/pages.yml": [
    "libpython3.14-minimal",
    "libpython3.14-stdlib",
    "nodejs",
    "python3",
    "python3-venv",
    "python3.14",
    "python3.14-minimal",
    "python3.14-venv",
  ],
  Dockerfile: ["ca-certificates", "nodejs", "npm"],
};

test("the files that install APT packages are the ones listed here, with exactly these packages", () => {
  const found = {};
  for (const file of files) {
    const names = installed(readFileSync(join(root, file), "utf8")).map((p) => p.name);
    if (names.length) found[file] = [...new Set(names)].sort();
  }
  assert.deepEqual(found, Object.fromEntries(Object.entries(EXPECTED).map(([f, n]) => [f, [...n].sort()])));
});

test("every package installed with apt is pinned to major.minor with a quoted trailing wildcard", () => {
  for (const file of files) {
    for (const { name, version, quoted } of installed(readFileSync(join(root, file), "utf8"))) {
      if (UNPINNED.has(name)) {
        assert.equal(version, "", `${file}: ${name} must stay unpinned`);
        continue;
      }
      assert.match(version, /^\d+\.\d+\.\*$/, `${file}: ${name}${version ? `=${version}` : ""} is not pinned as major.minor.*`);
      assert.ok(quoted, `${file}: ${name} must be quoted, or the shell may expand the *`);
    }
  }
});

test("a pin that is not major.minor, unquoted or missing is recognised as such", () => {
  const bad = installed("sudo apt install -y jq 7zip nodejs=22.22.1-1 npm=9.2.* 'python3=3.14.*'");
  assert.deepEqual(
    bad.map((p) => [p.name, p.version, p.quoted]),
    [["jq", "", false], ["7zip", "", false], ["nodejs", "22.22.1-1", false], ["npm", "9.2.*", false], ["python3", "3.14.*", true]],
  );
  assert.deepEqual(installed("apt-get -o Acquire::Retries=3 install -t resolute --yes 'x=1.2.*'").map((p) => p.name), ["x"]);
});

test("no toolchain comes from a setup action", () => {
  for (const file of files.filter((f) => f.startsWith(".github/"))) {
    const text = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(text, /uses:\s*(?:actions\/setup-[\w-]+|dtolnay\/rust-toolchain|actions-rs\/toolchain|[\w-]+\/setup-(?:ruby|bun|deno|dotnet|java|go|node|python))\b/, file);
  }
});
