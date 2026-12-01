import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const files = [
  "Dockerfile",
  ...readdirSync(join(root, ".github/workflows"))
    .filter((name) => name.endsWith(".yml"))
    .map((name) => `.github/workflows/${name}`),
];
// Packages that carry a date or hash as their version, not a major.minor series.
const UNPINNED = new Set(["ca-certificates"]);

// Every package named in an `apt-get install` command, with the text after its `=` if it has one.
function installed(text) {
  const joined = text.replace(/\\\n\s*/g, " ");
  const packages = [];
  for (const [, args] of joined.matchAll(/apt-get\b[^\n]*?\binstall\b([^\n&|;]*)/g)) {
    for (const word of args.trim().split(/\s+/)) {
      if (!word || word.startsWith("-") || /^\d/.test(word)) continue;
      const quoted = /^'.*'$/.test(word);
      const [name, version] = word.replace(/^'|'$/g, "").split("=");
      packages.push({ name, version, quoted });
    }
  }
  return packages;
}

test("every package installed with apt is pinned to major.minor with a trailing wildcard", () => {
  let checked = 0;
  for (const file of files) {
    for (const { name, version, quoted } of installed(readFileSync(join(root, file), "utf8"))) {
      if (UNPINNED.has(name)) continue;
      checked++;
      assert.ok(quoted, `${file}: ${name} must be quoted, or the shell may expand the *`);
      assert.match(version ?? "", /^\d+\.\d+\.\*$/, `${file}: ${name}${version ? `=${version}` : ""} is not pinned as major.minor.*`);
    }
  }
  assert.ok(checked >= 12, `expected the workflow and Dockerfile packages, found ${checked}`);
});

test("no toolchain comes from a setup action or an unpinned package manager", () => {
  for (const file of files.filter((f) => f.endsWith(".yml"))) {
    const text = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(text, /uses:\s*actions\/setup-(node|python|go|java)\b/, file);
    assert.doesNotMatch(text, /uses:\s*dtolnay\/rust-toolchain/, file);
  }
});
