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

test("the site has every page in the navigation, with the link between the languages rewritten", () => {
  inBuild((out) => {
    const built = docsSite(out.slice(root.length + 1));
    assert.equal(built.status, 0, built.stderr);
    const nav = [];
    let inNav = false;
    for (const line of read("mkdocs.yml").split("\n")) {
      if (!inNav) { if (line.trim() === "nav:") inNav = true; continue; }
      if (line.trim() && !line.startsWith(" ") && !line.startsWith("\t")) break;
      const match = line.trim().match(/^-\s*[^:]+:\s*(\S+\.md)$/);
      if (match) nav.push(match[1]);
    }
    assert.ok(nav.length > 0, "mkdocs.yml has no Markdown navigation destinations");
    for (const page of nav) assert.ok(existsSync(join(out, page)), `${page} is in the navigation but not in the site`);
    assert.match(readFileSync(join(out, "sv/README.md"), "utf8"), /\]\(\.\.\/index\.md\)/);
    assert.match(readFileSync(join(out, "index.md"), "utf8"), /\]\(sv\/README\.md\)/);
  });
});

test("the wiki is English, links the two languages to each other and has no doubled Swedish prefix", () => {
  inBuild((out) => {
    const built = docsSite("--wiki", out.slice(root.length + 1));
    assert.equal(built.status, 0, built.stderr);
    const wiki = (name) => readFileSync(join(out, name), "utf8");
    assert.ok(existsSync(join(out, "Home.md")) && existsSync(join(out, "Svenska.md")));
    assert.ok(!existsSync(join(out, "Svenska-Svenska.md")));
    assert.match(wiki("Home.md"), /\]\(Svenska\)/);
    assert.match(wiki("Svenska.md"), /\]\(Home\)/);
    const sidebar = wiki("_Sidebar.md");
    assert.match(sidebar, /- \[Svenska\]\(Svenska\)/);
    assert.match(sidebar, /\[Source code on GitHub\]/);
    assert.doesNotMatch(sidebar + wiki("_Footer.md"), /Källkod|Wikin speglas/);
    assert.match(wiki("_Footer.md"), /^This wiki is generated from the/);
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
