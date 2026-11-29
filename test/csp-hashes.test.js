import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const tool = join(import.meta.dirname, "..", "tools", "csp-hashes.mjs");
const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

function scan(files, argument = "site") {
  const cwd = mkdtempSync(join(tmpdir(), "csp-hashes-"));
  try {
    mkdirSync(join(cwd, "site"), { recursive: true });
    for (const [name, content] of Object.entries(files)) writeFileSync(join(cwd, "site", name), content);
    const result = spawnSync(process.execPath, [tool, argument], { cwd, encoding: "utf8" });
    return { ...result, cwd };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("inline scripts are hashed and external scripts are not", () => {
  const { stdout, status } = scan({
    "index.html": '<script>boot()</script><script src="/a.js"></script><SCRIPT SRC="/b.js">x()</SCRIPT>',
  });
  assert.equal(status, 0);
  assert.equal(stdout.trim(), hash("boot()"));
});

test("data-src does not make an inline script external", () => {
  const { stdout } = scan({ "index.html": '<script data-src="x">boot()</script>' });
  assert.equal(stdout.trim(), hash("boot()"));
});

test("attribute values that contain src= or > do not change the decision", () => {
  const { stdout } = scan({
    "index.html": '<script data-note="a src=b">one()</script><script data-x="a>b">two()</script>',
  });
  assert.deepEqual(stdout.trim().split(" ").sort(), [hash("one()"), hash("two()")].sort());
});

test("CRLF and lone CR are hashed as LF, as the HTML parser delivers them", () => {
  const { stdout } = scan({ "index.html": "<script>\r\nboot()\r\n</script><script>a\rb</script>" });
  assert.deepEqual(stdout.trim().split(" ").sort(), [hash("\nboot()\n"), hash("a\nb")].sort());
});

test("scripts in nested pages are found and duplicates are listed once", () => {
  const { stdout } = scan({ "a.html": "<script>same()</script>", "b.html": "<script>same()</script>" });
  assert.equal(stdout.trim(), hash("same()"));
});

test("absolute paths, parent segments and a missing argument are rejected", () => {
  for (const argument of ["/tmp", "../x", "site/../.."]) {
    const { status } = scan({ "index.html": "<script>x()</script>" }, argument);
    assert.notEqual(status, 0, argument);
  }
  const result = spawnSync(process.execPath, [tool], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
});

test("a symbolic link as scan directory is rejected", () => {
  const cwd = mkdtempSync(join(tmpdir(), "csp-hashes-"));
  try {
    mkdirSync(join(cwd, "real"));
    writeFileSync(join(cwd, "real", "index.html"), "<script>x()</script>");
    symlinkSync(join(cwd, "real"), join(cwd, "link"));
    const result = spawnSync(process.execPath, [tool, "link"], { cwd, encoding: "utf8" });
    assert.notEqual(result.status, 0);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("end tags with whitespace, attributes or a slash still close the script", () => {
  const { stdout } = scan({
    "index.html":
      "<script>one()</script\t\n bar><script>two()</script ><script>three()</script/><script>four()</SCRIPT x='>'>",
  });
  assert.deepEqual(
    stdout.trim().split(" ").sort(),
    [hash("one()"), hash("two()"), hash("three()"), hash("four()")].sort(),
  );
});

test("a tag name that merely starts with script is not an end tag", () => {
  const { stdout } = scan({ "index.html": "<script>a()</scripts>b()</script>" });
  assert.equal(stdout.trim(), hash("a()</scripts>b()"));
});

test("src is recognised among other attributes in any spelling", () => {
  const external = [
    '<script type="module" src="/a.js">x()</script>',
    "<script async SRC='/a.js'>x()</script>",
    "<script src = /a.js>x()</script>",
    '<script data-a="1"\n\tsrc\n=\n"/a.js">x()</script>',
    "<script src>x()</script>",
    '<script src/>x()</script>',
  ];
  const inline = [
    '<script data-src="/a.js">x()</script>',
    '<script data-a="src=/a.js">x()</script>',
    "<script data-a=src=1>x()</script>",
    '<script type="text/javascript" nosrc>x()</script>',
  ];
  for (const html of external) assert.equal(scan({ "i.html": html }).stdout.trim(), "", html);
  for (const html of inline) assert.equal(scan({ "i.html": html }).stdout.trim(), hash("x()"), html);
});

test("a long run of attribute-like characters is scanned in linear time", () => {
  const started = Date.now();
  const { status } = scan({ "i.html": `<script ${"a".repeat(200000)}>x()</script>` });
  assert.equal(status, 0);
  assert.ok(Date.now() - started < 5000);
});
