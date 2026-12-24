import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const root = join(import.meta.dirname, "..");
// Git sätter GIT_DIR med flera i hookar, vilket skulle rikta testets kommandon mot det här repot.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
const read = (path) => readFileSync(join(root, path), "utf8");

// Entrypointens kontroll av hemligheter, körd för sig.
const check = (token) => {
  const script = read("docker/entrypoint.sh").match(/^newline='\n[\s\S]*?^done$/m)[0];
  return spawnSync("sh", ["-euc", script], { env: { PATH: process.env.PATH, ADMIN_TOKEN: token } }).status;
};

test("the entrypoint accepts characters that the env file keeps as they are", () => {
  for (const token of ["a".repeat(32), "ab cd", 'ab"cd', "ab'cd", "ab`cd", "ab\\cd"])
    assert.equal(check(token), 0, JSON.stringify(token));
});

test("the entrypoint refuses values that the env file would change", () => {
  for (const token of ["ab#cd", "ab$cd", "ab\ncd", "ab\rcd", '"abcd', "'abcd", "`abcd", " abcd", "abcd ", '"abcd"', "'abcd'", "`abcd`"])
    assert.equal(check(token), 1, JSON.stringify(token));
});

// import-settings.sh med /data flyttad till en tillfällig katalog.
const importSettings = (dir, command = "") =>
  spawnSync("sh", ["-euc", `${read("docker/import-settings.sh").replaceAll("/data/", `${dir}/`)}\n${command}`], {
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
const inDir = (run) => {
  const dir = mkdtempSync(join(tmpdir(), "import-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("Windows line endings are removed from imported and saved settings", () => {
  inDir((dir) => {
    writeFileSync(join(dir, "import.env"), "TURNSTILE_SECRET=abc\r\n");
    const imported = importSettings(dir, 'printf %s "$TURNSTILE_SECRET"');
    assert.ok(imported.stdout.endsWith("\nabc"), JSON.stringify(imported.stdout));
    assert.equal(readFileSync(join(dir, "settings.env"), "utf8"), "TURNSTILE_SECRET=abc\n");
    writeFileSync(join(dir, "settings.env"), "TURNSTILE_SECRET=def\r\n");
    assert.equal(importSettings(dir, 'printf %s "$TURNSTILE_SECRET"').stdout, "def");
  });
});

test("a byte order mark is dropped, and a file with unreadable lines is kept", () => {
  inDir((dir) => {
    const file = join(dir, "import.env");
    writeFileSync(file, "\ufeffPORT=1\n# comment\n  # indented comment\n\n");
    assert.equal(importSettings(dir).status, 0);
    assert.equal(readFileSync(join(dir, "settings.env"), "utf8"), "PORT=1\n");
    for (const content of [Buffer.from("\ufeffPORT=2\n", "utf16le"), "PORT = 2\n"]) {
      writeFileSync(file, content);
      assert.equal(importSettings(dir).status, 1);
      assert.ok(existsSync(file));
    }
  });
});

test("unreadable saved settings are not overwritten", { skip: process.getuid?.() === 0 && "root reads everything" }, () => {
  inDir((dir) => {
    writeFileSync(join(dir, "settings.env"), "PORT=1\n", { mode: 0o000 });
    writeFileSync(join(dir, "import.env"), "PORT=2\n");
    assert.equal(importSettings(dir).status, 1);
    assert.ok(existsSync(join(dir, "import.env")));
    chmodSync(join(dir, "settings.env"), 0o600);
    assert.equal(readFileSync(join(dir, "settings.env"), "utf8"), "PORT=1\n");
  });
});

test("an unreadable import.env is kept", { skip: process.getuid?.() === 0 && "root reads everything" }, () => {
  inDir((dir) => {
    const file = join(dir, "import.env");
    writeFileSync(file, "PORT=1\n");
    chmodSync(file, 0o000);
    assert.equal(importSettings(dir).status, 1);
    assert.ok(existsSync(file));
  });
});

// Kör aldrig mot själva repot: ett verktyg utan spärren tömmer katalogen.
test("the docs tool refuses to empty a source directory", () => {
  inDir((dir) => {
    for (const source of ["src", "public", "scripts", ".wrangler", "kept"]) {
      mkdirSync(join(dir, source));
      writeFileSync(join(dir, source, "file"), "x");
    }
    writeFileSync(join(dir, "zensical.toml"), 'repo_url = "https://example.com/x"\n');
    for (const args of [["init", "-q"], ["add", "kept"]]) assert.equal(spawnSync("git", args, { cwd: dir, env }).status, 0);
    for (const source of ["src", "public", "scripts", ".wrangler", "kept"]) {
      const run = spawnSync("node", [join(root, "tools/docs-site.mjs"), source], { cwd: dir, env, encoding: "utf8" });
      assert.notEqual(run.status, 0, source);
      assert.ok(existsSync(join(dir, source, "file")), source);
    }
  });
});

test("the review queue shows what was sent in and publishes none of it by itself", () => {
  const admin = read("public/admin.js");
  for (const field of ["foreslagen_exempel", "inskickare_namn", "inskickare_kommentar"])
    assert.match(admin, new RegExp(`submitted\\("[^"]+", x\\.${field}\\)`));
  assert.doesNotMatch(admin, /x\.notering \|\| x\.foreslagen_exempel/);
});

test("redrawing the admin lists carries unsaved edits over", () => {
  const admin = read("public/admin.js");
  assert.match(admin, /const edits = unsavedEdits\(saved\);[\s\S]*renderTerms[\s\S]*restoreEdits\(edits\)/);
});

test("primary buttons have readable text in every theme", () => {
  const luminance = (hex) => {
    const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join("") : hex.slice(1);
    const [r, g, b] = [0, 2, 4].map((i) => {
      const c = parseInt(full.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
  const blocks = [...read("public/theme.css").matchAll(/:root\[data-theme="\w+"\] \{([\s\S]*?)\}/g)].map((m) => m[1]);
  assert.equal(blocks.length, 3);
  for (const block of blocks) {
    const color = (name) => block.match(new RegExp(`--${name}: (#[0-9a-f]+);`))[1];
    for (const background of ["accent", "institution"])
      assert.ok(contrast(color("on-accent"), color(background)) >= 4.5, `${background} ${color(background)}`);
  }
  for (const page of ["public/admin.html", "public/index.html"]) assert.doesNotMatch(read(page), /^\s*color: #fff;/m);
});

test("the image drops the unused pebble binary from the base image", () => {
  assert.match(read("Dockerfile"), /^RUN rm -f \/usr\/bin\/pebble$/m);
});
