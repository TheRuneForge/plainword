import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("..", import.meta.url);
const tracked = execFileSync("git", ["ls-files", "-z"], {
  cwd: root,
  encoding: "utf8",
}).split("\0").filter(Boolean);

const SOURCES = new Map([
  [".github/workflows/dependabot-automerge.yml", readFileSync(".github/workflows/dependabot-automerge.yml", "utf8")],
  [".github/dependabot.yml", readFileSync(".github/dependabot.yml", "utf8")],
  [".github/workflows/ci.yml", readFileSync(".github/workflows/ci.yml", "utf8")],
  [".github/workflows/docs.yml", readFileSync(".github/workflows/docs.yml", "utf8")],
  [".github/workflows/no-suppressions.yml", readFileSync(".github/workflows/no-suppressions.yml", "utf8")],
  [".github/workflows/release-please.yml", readFileSync(".github/workflows/release-please.yml", "utf8")],
  ["Dockerfile", readFileSync("Dockerfile", "utf8")],
  ["tools/docs-cloudflare.sh", readFileSync("tools/docs-cloudflare.sh", "utf8")],
]);

const files = tracked.filter(
  (file) =>
    /(^|\/)Dockerfile[^/]*$/.test(file) ||
    /^\.github\/.*\.ya?ml$/.test(file) ||
    file === "tools/docs-cloudflare.sh",
);

// Every package named in an `apt` or `apt-get` install command, as written.
function installed(text) {
  const joined = text.replace(/\\\n\s*/g, " ");
  const words = [];
  for (const [, args] of joined.matchAll(/\bapt(?:-get)?\b[^\n]*?\binstall\b([^\n&|;]*)/g)) {
    const list = args.trim().split(/\s+/).filter(Boolean);
    let skipNext = false;
    for (const word of list) {
      if (skipNext) {
        skipNext = false;
        continue;
      }
      // Options with a value in the next word, such as -o Acquire::Retries=3 and -t resolute.
      if (["-o", "-t", "--target-release", "--option"].includes(word)) {
        skipNext = true;
        continue;
      }
      if (!word.startsWith("-")) words.push(word);
    }
  }
  return words.map((word) => {
    const [name, ...rest] = word.replace(/['"]/g, "").split("=");
    return { name, version: rest.join("="), quoted: /['"]/.test(word) };
  });
}

// What each file installs. A new install in another file fails the test until it is listed here.
const EXPECTED = new Map([
  [".github/workflows/ci.yml", ["nodejs", "npm"]],
  [".github/workflows/docs.yml", ["python3", "python3-venv"]],
  ["Dockerfile", ["ca-certificates", "libbrotli1", "nodejs", "npm"]],
]);

test("the files that install APT packages are the ones listed here, with exactly these packages", () => {
  const found = new Map();
  for (const [file, text] of SOURCES) {
    const names = installed(text).map((packageInfo) => packageInfo.name);
    if (names.length) found.set(file, [...new Set(names)].sort());
  }
  assert.deepEqual([...files].sort(), [...SOURCES.keys()].sort());
  assert.deepEqual(
    [...found].sort(([left], [right]) => left.localeCompare(right)),
    [...EXPECTED].map(([file, names]) => [file, [...names].sort()]).sort(([left], [right]) => left.localeCompare(right)),
  );
});

test("APT packages are installed without version pins", () => {
  for (const [file, text] of SOURCES) {
    for (const { name, version } of installed(text)) {
      assert.equal(version, "", file + ": " + name + " must follow the Ubuntu archive");
    }
  }
});

test("Node.js and npm are installed without version pins", () => {
  for (const [file, text] of SOURCES) {
    for (const { name, version } of installed(text)) {
      if (name === "nodejs" || name === "npm") {
        assert.equal(version, "", file + ": " + name + " must float with Ubuntu APT");
      }
    }
  }
});

test("a pin that is not major.minor, unquoted or missing is recognised as such", () => {
  const bad = installed("sudo apt install -y jq=1.2.1 7zip 'python3=3.14.*'");
  assert.deepEqual(
    bad.map((packageInfo) => [packageInfo.name, packageInfo.version, packageInfo.quoted]),
    [["jq", "1.2.1", false], ["7zip", "", false], ["python3", "3.14.*", true]],
  );
  assert.deepEqual(installed("apt-get -o Acquire::Retries=3 install -t resolute --yes 'x=1.2.*'").map((packageInfo) => packageInfo.name), ["x"]);
});

test("no toolchain comes from a setup action", () => {
  for (const [file, text] of SOURCES) {
    if (!file.startsWith(".github/")) continue;
    assert.doesNotMatch(text, /uses:\s*(?:actions\/setup-[\w-]+|dtolnay\/rust-toolchain|actions-rs\/toolchain|[\w-]+\/setup-(?:ruby|bun|deno|dotnet|java|go|node|python))\b/, file);
  }
});
