import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const render = (...args) =>
  spawnSync("node", ["tools/render.mjs", "cloudflare.example.env", ...args], {
    cwd: root,
    encoding: "utf8",
  });
const tempDir = () => mkdtempSync(join(tmpdir(), "plainword-render-"));

// build/ may hold someone's work: tests use a unique directory inside it and remove
// only that, plus build/ itself if the test created it.
const build = join(root, "build");
function inBuild(run) {
  const existed = existsSync(build);
  mkdirSync(build, { recursive: true, mode: 0o700 });
  const fixture = mkdtempSync(join(build, "fixture-"));
  try {
    return run(fixture);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
    if (!existed) rmSync(build, { recursive: true, force: true });
  }
}

test("renders into a nested directory under build/ without copying build into itself", () => {
  inBuild((fixture) => {
    const out = join(fixture, "site");
    const result = render(out);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(out, "package.json")), true);
    assert.equal(existsSync(join(out, "build")), false);
  });
});

test("the rendered wrangler.jsonc keeps the observability settings", () => {
  inBuild((fixture) => {
    const out = join(fixture, "site");
    const result = render(out);
    assert.equal(result.status, 0, result.stderr);
    // The rendered file is JSONC (it can end a list with a trailing comma), so read the text.
    const config = readFileSync(join(out, "wrangler.jsonc"), "utf8");
    const block = config.match(/"observability"\s*:\s*\{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    assert.match(block, /"logs"\s*:\s*\{[^}]*"enabled"\s*:\s*true/);
    assert.match(block, /"traces"\s*:\s*\{[^}]*"enabled"\s*:\s*true/);
    assert.match(block, /"issues"\s*:\s*\{[^}]*"enabled"\s*:\s*true/);
    assert.match(block, /"redact_query_string"\s*:\s*true/);
  });
});

test("the rendered wrangler.jsonc keeps both workers.dev addresses on", () => {
  inBuild((fixture) => {
    const out = join(fixture, "site");
    const result = render(out);
    assert.equal(result.status, 0, result.stderr);
    const config = readFileSync(join(out, "wrangler.jsonc"), "utf8");
    assert.match(config, /"preview_urls"\s*:\s*true/);
    assert.match(config, /"workers_dev"\s*:\s*true/);
  });
});

test("renders into a directory below the temp directory", () => {
  const dir = tempDir();
  try {
    const result = render(join(dir, "site"));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(dir, "site", "package.json")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses output directories outside the allowed ones and deletes nothing", () => {
  const dir = tempDir();
  const victim = join(dir, "keep.txt");
  writeFileSync(victim, "keep");
  try {
    for (const target of ["/", "/etc", root, join(root, "src"), resolve(root, ".."), tmpdir(), "relative-dir"]) {
      const result = render(target);
      assert.notEqual(result.status, 0, `${target} should be refused`);
    }
    assert.equal(existsSync(victim), true);
    assert.equal(existsSync(join(root, "src", "worker.js")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses an output path that passes through a symbolic link", () => {
  const dir = tempDir();
  const elsewhere = join(dir, "elsewhere");
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, "keep.txt"), "keep");
  try {
    inBuild((fixture) => {
      symlinkSync(elsewhere, join(fixture, "link"));
      const result = render(join(fixture, "link", "site"));
      assert.notEqual(result.status, 0);
      assert.equal(existsSync(join(elsewhere, "keep.txt")), true);
      assert.equal(existsSync(join(elsewhere, "site")), false);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses an overlay that is outside the allowed directories or a symbolic link", () => {
  const dir = tempDir();
  const out = join(dir, "site");
  try {
    assert.notEqual(render(out, "/etc").status, 0);
    const link = join(dir, "overlay-link");
    symlinkSync(join(dir, "missing"), link);
    assert.notEqual(render(out, link).status, 0);
    const real = join(dir, "overlay");
    mkdirSync(real);
    writeFileSync(join(real, "logo.txt"), "logo");
    const ok = render(out, real);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(existsSync(join(out, "logo.txt")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses a symbolic link as the allowed output root", (t) => {
  if (existsSync(build)) return t.skip("build/ already exists");
  const dir = tempDir();
  const elsewhere = join(dir, "elsewhere");
  mkdirSync(join(elsewhere, "site"), { recursive: true });
  writeFileSync(join(elsewhere, "site", "keep.txt"), "keep");
  try {
    symlinkSync(elsewhere, build);
    const result = render(join(build, "site"));
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(elsewhere, "site", "keep.txt")), true);
  } finally {
    rmSync(build, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses an overlay that is reached through a symbolic-link directory", () => {
  const dir = tempDir();
  const elsewhere = join(dir, "elsewhere", "assets");
  mkdirSync(elsewhere, { recursive: true });
  writeFileSync(join(elsewhere, "secret.txt"), "secret");
  try {
    symlinkSync(join(dir, "elsewhere"), join(dir, "link"));
    const out = join(dir, "site");
    const result = render(out, join(dir, "link", "assets"));
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(out, "secret.txt")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A copy of the renderer inside a throwaway git repository below the temp directory.
function scaffoldRepo() {
  const repo = tempDir();
  mkdirSync(join(repo, "tools"));
  cpSync(join(root, "tools", "render.mjs"), join(repo, "tools", "render.mjs"));
  cpSync(join(root, "cloudflare.example.env"), join(repo, "cloudflare.example.env"));
  writeFileSync(join(repo, ".gitignore"), "node_modules\nbuild\n");
  writeFileSync(join(repo, "package.json"), "{}");
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src", "a.txt"), "tracked");
  mkdirSync(join(repo, "node_modules"));
  writeFileSync(join(repo, "node_modules", "keep.txt"), "keep");
  writeFileSync(join(repo, ".dev.vars"), "SECRET=1");
  spawnSync("git", ["init", "-q"], { cwd: repo });
  spawnSync("git", ["add", "-A"], { cwd: repo });
  return repo;
}
const renderIn = (repo, ...args) =>
  spawnSync("node", ["tools/render.mjs", "cloudflare.example.env", ...args], {
    cwd: repo,
    encoding: "utf8",
  });

test("a repository below the temp directory may only render into its generated directories", () => {
  const repo = scaffoldRepo();
  try {
    for (const target of ["src/foo", "node_modules", "node_modules/x", "."]) {
      const result = renderIn(repo, join(repo, target));
      assert.notEqual(result.status, 0, `${target} should be refused`);
    }
    assert.equal(existsSync(join(repo, "src", "foo")), false);
    assert.equal(existsSync(join(repo, "node_modules", "keep.txt")), true);
    assert.equal(existsSync(join(repo, "node_modules", "x")), false);
    const ok = renderIn(repo, join(repo, "build", "site"));
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(existsSync(join(repo, "build", "site", "src", "a.txt")), true);
    assert.equal(existsSync(join(repo, "build", "site", ".dev.vars")), false);
    assert.equal(existsSync(join(repo, "build", "site", "build")), false);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("a repository may render into its generated directory itself, also when that does not exist yet", () => {
  const repo = scaffoldRepo();
  try {
    // Like the real .gitignore: "build/" only matches a directory.
    writeFileSync(join(repo, ".gitignore"), "node_modules\nbuild/\n");
    const result = renderIn(repo, join(repo, "build"));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(repo, "build", "src", "a.txt")), true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("refuses an overlay that is the repository or lies inside or around the output", () => {
  const repo = scaffoldRepo();
  const out = join(repo, "build", "site");
  try {
    assert.equal(renderIn(repo, out).status, 0);
    writeFileSync(join(out, "marker.txt"), "marker");
    mkdirSync(join(out, "assets"));
    for (const overlay of [".", repo, join(repo, "build"), join(out, "assets"), out]) {
      const result = renderIn(repo, out, overlay);
      assert.notEqual(result.status, 0, `${overlay} should be refused`);
      assert.equal(existsSync(join(out, "marker.txt")), true, "the output must be left intact");
    }
    const real = join(repo, "images");
    mkdirSync(real);
    writeFileSync(join(real, "logo.txt"), "logo");
    const ok = renderIn(repo, out, real);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(existsSync(join(out, "logo.txt")), true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("refuses an overlay that is a file and leaves the existing output intact", () => {
  const dir = tempDir();
  const out = join(dir, "site");
  try {
    assert.equal(render(out).status, 0);
    writeFileSync(join(out, "marker.txt"), "marker");
    const file = join(dir, "logo.png");
    writeFileSync(file, "not a directory");
    const result = render(out, file);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /must be a directory/);
    assert.equal(existsSync(join(out, "marker.txt")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a rejected overlay or a missing values file creates no output directory", () => {
  const dir = tempDir();
  const out = join(dir, "site");
  try {
    assert.notEqual(render(out, "/etc").status, 0);
    assert.equal(existsSync(out), false);
    const missing = spawnSync("node", ["tools/render.mjs", join(dir, "missing.env"), out], {
      cwd: root,
      encoding: "utf8",
    });
    assert.notEqual(missing.status, 0);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses a parent directory that others can write to, and creates nothing in it", () => {
  const dir = tempDir();
  const shared = join(dir, "shared");
  mkdirSync(shared);
  chmodSync(shared, 0o777);
  try {
    const result = render(join(shared, "site"));
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /other users can write/);
    assert.equal(existsSync(join(shared, "site")), false);
    chmodSync(shared, 0o700);
    assert.equal(render(join(shared, "site")).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the output directory is private whatever the umask is", () => {
  const dir = tempDir();
  const out = join(dir, "site");
  try {
    const result = spawnSync("sh", ["-c", 'umask 0; exec node tools/render.mjs cloudflare.example.env "$0"', out], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(statSync(out).mode & 0o077, 0);
    assert.equal(render(out).status, 0, "rendering again into it works");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("@ references in a symlinked values file are read next to the link, not next to its target", () => {
  const dir = tempDir();
  try {
    mkdirSync(join(dir, "config"));
    mkdirSync(join(dir, "profiles"));
    writeFileSync(join(dir, "config", "note.txt"), "from-link-directory");
    writeFileSync(join(dir, "profiles", "note.txt"), "from-target-directory");
    const values = readFileSync(join(root, "cloudflare.example.env"), "utf8")
      .split("\n")
      .map((line) => (line.startsWith("THEME_KEY_PREFIX=") ? "THEME_KEY_PREFIX=@note.txt" : line))
      .join("\n");
    writeFileSync(join(dir, "profiles", "prod.env"), values);
    symlinkSync(join(dir, "profiles", "prod.env"), join(dir, "config", "current.env"));
    const out = join(dir, "site");
    const result = spawnSync("node", ["tools/render.mjs", join(dir, "config", "current.env"), out], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    const rendered = spawnSync("grep", ["-rl", "--exclude-dir=test", "from-link-directory", out], { encoding: "utf8" });
    assert.notEqual(rendered.stdout.trim(), "", "the value next to the link should be used");
    const wrong = spawnSync("grep", ["-rl", "--exclude-dir=test", "from-target-directory", out], { encoding: "utf8" });
    assert.equal(wrong.stdout.trim(), "", "the value next to the target must not be used");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// os.tmpdir() follows TMPDIR, so a link can stand in for the temp directory that macOS has (/var -> /private/var).
function withLinkedTempDir(run) {
  const dir = tempDir();
  try {
    const real = join(dir, "real");
    mkdirSync(real, { mode: 0o700 });
    const link = join(dir, "link");
    symlinkSync(real, link);
    return run({ link, real });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const renderWithTmpdir = (tmp, valuesFile, out) =>
  spawnSync("node", ["tools/render.mjs", valuesFile, out], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, TMPDIR: tmp },
  });

test("a values file in a temp directory that is a symbolic link is accepted", () => {
  withLinkedTempDir(({ link }) => {
    writeFileSync(join(link, "values.env"), readFileSync(join(root, "cloudflare.example.env")));
    const result = renderWithTmpdir(link, join(link, "values.env"), join(link, "site"));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(link, "site", "package.json")), true);
  });
});

test("a values file in the temp directory that is a link to a file outside every allowed directory is refused", () => {
  withLinkedTempDir(({ link }) => {
    symlinkSync("/etc/passwd", join(link, "values.env"));
    const out = join(link, "site");
    const result = renderWithTmpdir(link, join(link, "values.env"), out);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /values file must (resolve|be an existing)/);
    assert.equal(existsSync(out), false);
  });
});

// Every way of deploying renders here: tools/deploy.sh and Docker go straight to the renderer, without tools/setup.mjs.
const renderWithAlias = (out, alias) =>
  spawnSync("node", ["tools/render.mjs", "-", out], {
    cwd: root,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      ...Object.fromEntries(
        [...readFileSync(join(root, "cloudflare.example.env"), "utf8").matchAll(/^([A-Z][A-Z0-9_]*)=(.*)$/gm)].map((m) => [m[1], m[2]]),
      ),
      PUBLIC_HOST: "words.example.net",
      ALIAS_HOST: alias,
    },
  });

test("renders an alias host written with å, ä or ö as punycode, as Cloudflare stores it", () => {
  const dir = tempDir();
  try {
    const out = join(dir, "site");
    const result = renderWithAlias(out, "Tjänst.example.com");
    assert.equal(result.status, 0, result.stderr);
    const config = readFileSync(join(out, "wrangler.jsonc"), "utf8");
    assert.match(config, /"pattern": "xn--tjnst-hra\.example\.com"/);
    assert.doesNotMatch(config, /tjänst/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a plain ASCII alias host, including a single-label name, is rendered unchanged", () => {
  const dir = tempDir();
  try {
    for (const alias of ["alias.example.com", "localhost"]) {
      const out = join(dir, alias);
      const result = renderWithAlias(out, alias);
      assert.equal(result.status, 0, result.stderr);
      // A plain string check: the host name is data here, not a pattern.
      const config = readFileSync(join(out, "wrangler.jsonc"), "utf8");
      assert.equal(config.includes(`"pattern": "${alias}"`), true, `${alias} should be rendered unchanged`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an alias host whose longest label is exactly 63 characters is rendered unchanged", () => {
  const dir = tempDir();
  try {
    const alias = `${"a".repeat(63)}.example.com`;
    const result = renderWithAlias(join(dir, "out"), alias);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(dir, "out", "wrangler.jsonc"), "utf8").includes(`"pattern": "${alias}"`), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an alias host that is not a plain host name stops the render before anything is written", () => {
  const dir = tempDir();
  try {
    // domainToASCII alone would accept most of these by dropping the part it does not understand.
    const tooLong = `${"ä".repeat(60)}.`.repeat(4) + "com";
    const bad = ["xn--a.example.com", "alias.example.com/x", "tjänst.example.com?x", "alias.example.com#x", "alias.example.com\n", "alias.example.com:8080", "a b.example.com", "user@alias.example.com", tooLong,
      // Characters that would break out of the JSON and JavaScript strings the value is written into.
      'x"y.example.com', "x'y.example.com", "x`y.example.com", "x%22.example.com", "x%41.example.com", "x\uFF02y.example.com",
      "a{b}.example.com", "a;b.example.com", 'x"+(globalThis.PWN=1)+".example.com', "a_b.example.com",
      // Empty labels and a trailing dot, which the Worker never compares equal to.
      "a..example.com", "alias.example.com.", ".example.com",
      // A label longer than 63 characters, as typed and once converted to punycode, in a name well under 253.
      `${"a".repeat(64)}.example.com`, `${"ä".repeat(60)}.example.com`];
    for (const [index, alias] of bad.entries()) {
      const out = join(dir, `bad-${index}`);
      const result = renderWithAlias(out, alias);
      assert.equal(result.status, 1, `${JSON.stringify(alias)} should be refused`);
      assert.match(result.stderr, /ALIAS_HOST is not a valid host name/);
      assert.equal(existsSync(out), false, `${JSON.stringify(alias)} must not create the output directory`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
