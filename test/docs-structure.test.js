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
const docsSite = (...args) => spawnSync("node", ["tools/docs-site.mjs", ...args], { cwd: root, encoding: "utf8" });

test("the documentation is in Swedish, without a second language copy", () => {
  assert.ok(!existsSync(join(root, "docs/sv")), "docs/sv is the old place of the Swedish copy");
  assert.ok(!existsSync(join(root, "docs/eng")), "docs/eng is the old place of the English copy");
  assert.match(read("README.md"), /^# Plainword\n\nEtt svenskt uppslagsverk/);
  assert.match(read("README.md"), /## Kontinuerlig integration/);
  assert.match(read("README.md"), /Node\.js 22 eller senare/);
});

test("the site has every page in the navigation", () => {
  inBuild((out) => {
    const built = docsSite(out.slice(root.length + 1));
    assert.equal(built.status, 0, built.stderr);
    const nav = [...read("zensical.toml").matchAll(/\{\s*"[^"]+"\s*=\s*"([^"]+\.md)"\s*\}/g)].map((m) => m[1]);
    assert.ok(nav.length > 0, "zensical.toml has no Markdown navigation destinations");
    for (const page of nav) assert.ok(existsSync(join(out, page)), `${page} is in the navigation but not in the site`);
  });
});

test("the wiki is Swedish and keeps the sponsor images", () => {
  inBuild((out) => {
    const built = docsSite("--wiki", out.slice(root.length + 1));
    assert.equal(built.status, 0, built.stderr);
    const wiki = (name) => readFileSync(join(out, name), "utf8");
    assert.ok(existsSync(join(out, "Home.md")));
    assert.match(wiki("_Sidebar.md"), /\[Källkod på GitHub\]/);
    assert.match(wiki("_Footer.md"), /^Wikin genereras från/);
    const sponsorRefs = [...wiki("Home.md").matchAll(/(?:src|srcset)="([^"]*sponsors\/[^"]+)"/g)];
    assert.ok(sponsorRefs.length >= 12, "wiki Home page must retain every sponsor image reference");
    for (const [, ref] of sponsorRefs) {
      assert.match(ref, /^https:\/\/github\.com\/TheRuneForge\/plainword\/blob\/main\/docs\/assets\/sponsors\//,
        `wiki sponsor image must use a repository URL: ${ref}`);
    }
  });
});


test("the published start page uses the copied sponsor assets", () => {
  inBuild((out) => {
    const built = docsSite(out.slice(root.length + 1));
    assert.equal(built.status, 0, built.stderr);
    const page = readFileSync(join(out, "index.md"), "utf8");
    assert.match(page, /src="assets\/sponsors\/company-light\.svg"/);
    assert.match(page, /srcset="assets\/sponsors\/company-dark\.svg"/);
    assert.doesNotMatch(page, /(?:src|srcset)="docs\/assets\/sponsors\//);
    const refs = [...page.matchAll(/(?:src|srcset)="([^"]*assets\/sponsors\/[^"]+)"/g)];
    for (const [, ref] of refs) {
      const asset = ref.split(",")[0].trim().split(/\s+/)[0];
      assert.ok(existsSync(join(out, asset)), `${asset} is referenced but missing from the site`);
    }
  });
});
