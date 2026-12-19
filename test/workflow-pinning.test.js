// Workflow files use readable release tags; actions.lock records immutable commit resolutions.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const dir = join(import.meta.dirname, "..", ".github", "workflows");
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
// Matches `uses:` in block style, in flow mappings (`- {uses: a/b@v1}`) and with quoted keys.
export function actionRefs(text) {
  return [...text.matchAll(/["']?\buses["']?\s*:\s*["']?([^\s"',}]+)/g)].map((m) => m[1]);
}
const uses = files.flatMap((f) =>
  actionRefs(readFileSync(join(dir, f), "utf8")).map((ref) => `${f}: ${ref}`),
);

test("actionRefs finds block and flow-mapping references", () => {
  assert.deepEqual(actionRefs("- uses: a/b@v1\n- {uses: c/d@v2, with: {x: 1}}\n- {name: x, uses: \"e/f@v3\"}\n- {\"uses\": \"g/h@v4\"}\n- {'uses': 'i/j@v5'}"), [
    "a/b@v1",
    "c/d@v2",
    "e/f@v3",
    "g/h@v4",
    "i/j@v5",
  ]);
});

test("workflows use at least one action", () => {
  assert.ok(uses.length > 0);
});

test("every workflow action has an exact immutable resolution in actions.lock", () => {
  const lock = readFileSync(join(dir, "actions.lock"), "utf8");
  const newline = String.fromCharCode(10);
  const pattern = new RegExp("^    \x27([^\x27]+)\x27:" + newline + "        ref: \x27([^\x27]+)\x27" + newline + "        commit: \x27sha1-([0-9a-f]{40})\x27$", "gm");
  const resolutions = new Map([...lock.matchAll(pattern)].map(([, key, ref, sha]) => [key, { ref, sha }]));
  for (const item of uses) {
    const ref = item.slice(item.indexOf(": ") + 2);
    if (ref.startsWith("./") || ref.startsWith("docker://")) continue;
    const at = ref.lastIndexOf("@");
    assert.ok(at > 0, `${item} has no version`);
    assert.match(ref.slice(at + 1), /^v?\d+\.\d+\.\d+$/, `${item} must use a readable release tag`);
    const resolution = resolutions.get(ref);
    assert.ok(resolution, `${item} has no exact dependency entry in actions.lock`);
    assert.equal(resolution.ref, ref.slice(at + 1), `${item} lock reference does not match`);
    assert.match(resolution.sha, /^[0-9a-f]{40}$/, `${item} has no valid immutable commit resolution`);
  }
});
