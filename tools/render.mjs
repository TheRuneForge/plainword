#!/usr/bin/env node
// Renders a deployable copy of this repo with your own values.
//
//   node tools/render.mjs <values.env | -> <out-dir> [overlay-dir]
//
// The repo holds only placeholders (__NAME__). Every NAME listed in
// cloudflare.example.env must have a value in <values.env> (it may be empty);
// each __NAME__ in the copied text files is replaced with its value. With "-"
// the values are read from environment variables instead, e.g. the build
// variables of Cloudflare Workers Builds or a container's environment.
// Values may use \n for line breaks, or "@path" to read a file. Files in the
// optional overlay directory are copied on top (e.g. your own images). The
// output goes to build/ (or dist/, site-docs/, .wrangler/) in the repository,
// to a directory below the system temp directory, or to /srv/site; the overlay
// must be below the working directory, the repository or the temp directory.
// Routes whose pattern ends up empty, and Secrets Store bindings whose store
// id ends up empty, are dropped from wrangler.jsonc. tools/deploy.sh renders
// and deploys in one step.
import { execFileSync } from "node:child_process";
import {
  closeSync,
  constants,
  cpSync,
  lstatSync,
  mkdirSync,
  fstatSync,
  ftruncateSync,
  openSync,
  readFileSync,
  realpathSync,
  readdirSync,
  statSync,
  rmSync,
  symlinkSync,
  writeSync,
} from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { domainToASCII, fileURLToPath } from "node:url";

const [valuesFile, outArg, overlayArg] = process.argv.slice(2);
if (!valuesFile || !outArg) {
  console.error("usage: node tools/render.mjs <values.env | -> <out-dir> [overlay-dir]");
  process.exit(2);
}
const source = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
// Where a values file may live: the repository, the working directory and the temp directory, each
// as written and with its links resolved (the temp directory is a link on some systems).
const valuesRoots = [source, process.cwd(), tmpdir()].flatMap((dir) => {
  const written = resolve(dir);
  try {
    return [written, realpathSync(written)];
  } catch {
    return [written];
  }
});
const resolveValuesFile = (candidate) => {
  const absolute = resolve(candidate);
  let lexicallyInside = false;
  for (const root of valuesRoots) {
    if (absolute === root || absolute.startsWith(root.endsWith(sep) ? root : root + sep)) lexicallyInside = true;
  }
  if (!lexicallyInside) {
    throw new Error("values file must be inside the repository, working directory, or system temp directory");
  }
  let path;
  try {
    path = realpathSync(absolute);
  } catch {
    throw new Error("values file must be an existing file inside the repository, working directory, or system temp directory");
  }
  // The file is only returned from inside the check, so nothing outside the roots is ever read.
  // A values file is never a root directory itself, so a plain prefix test is enough.
  for (const root of valuesRoots) {
    const prefix = root.endsWith(sep) ? root : root + sep;
    if (path.startsWith(prefix)) return path;
  }
  throw new Error("values file must resolve inside the repository, working directory, or system temp directory");
};


// Read and check the values first: a missing file or value must not leave a
// created or emptied directory behind.
const declared = [...parseEnv(join(source, "cloudflare.example.env")).keys()];
const values =
  valuesFile === "-"
    ? new Map(
        declared
          .filter((name) => name in process.env)
          .map((name) => [name, process.env[name].replace(/\\n/g, "\n")]),
      )
    : parseEnv(resolveValuesFile(valuesFile), dirname(resolve(valuesFile)));
const missing = declared.filter((name) => !values.has(name));
if (missing.length) {
  console.error(
    `${valuesFile === "-" ? "the environment" : valuesFile} is missing: ${missing.join(", ")}`,
  );
  process.exit(1);
}

// Cloudflare stores a custom domain in its ASCII (punycode) form. A route written with å, ä or ö never
// equals the stored one, so wrangler would try to create the record again. Every way of deploying
// renders here (tools/deploy.sh, Workers Builds through tools/setup.mjs, Docker), so the conversion lives
// here, and it is checked before anything is created or emptied. The value is written into a JSON string and
// a JavaScript string, so the converted result must be a plain host name: letters, digits and hyphens in
// dot-separated labels of at most 63 characters, no empty label, no trailing dot. That is a whitelist on the result, because
// domainToASCII accepts quotes, semicolons and braces, decodes %22 to a quote and turns a fullwidth quote
// into a real one. The input is checked as well, because domainToASCII silently drops a path, query,
// fragment, port or trailing line break and would turn a malformed value into a usable host. An empty value
// means "no alias" and stays empty. A plain ASCII host name such as localhost passes through unchanged.
const ALIAS_AS_ASCII = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
function aliasToAscii(alias) {
  const ascii = /[\s/?#@:%\\]/.test(alias) ? "" : domainToASCII(alias);
  if (alias !== "" && !ALIAS_AS_ASCII.test(ascii)) throw new Error("ALIAS_HOST is not a valid host name.");
  return ascii;
}
values.set("ALIAS_HOST", aliasToAscii(values.get("ALIAS_HOST")));

// Paths from the command line are only used after they have been resolved and
// checked against a fixed list of directories. "self" means the directory
// itself is allowed too; for the temp directory only subdirectories are.
function insideRoots(arg, roots, what) {
  const abs = resolve(arg);
  for (const { dir, self } of roots) {
    const prefix = dir.endsWith(sep) ? dir : dir + sep;
    if (abs.startsWith(prefix)) return { path: abs, root: dir, self };
    if (self && abs === dir) return { path: dir, root: dir, self };
  }
  throw new Error(`${what} must be inside one of: ${roots.map((r) => r.dir).join(", ")}`);
}
// A lexical check says nothing about links on the way, so every existing
// directory from the root down to the path must be a real directory. The root
// itself is only checked when asked: the temp directory may be a link set up by
// the operating system.
function refuseLinks(root, path, includeRoot) {
  const dirs = includeRoot ? [root] : [];
  let dir = root;
  for (const part of relative(root, path).split(sep).filter(Boolean)) {
    dir = join(dir, part);
    dirs.push(dir);
  }
  for (const entry of dirs) {
    let info;
    try {
      info = lstatSync(entry);
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    if (info.isSymbolicLink()) throw new Error(`Refusing to use ${entry}: it is a symbolic link.`);
  }
}
const tempDirs = [...new Set([tmpdir(), realpathSync(tmpdir())])].map((dir) => ({ dir, self: false }));
const GENERATED = ["dist", ".wrangler", "site-docs", "build"];
const outputRoots = [
  ...GENERATED.map((name) => ({ dir: join(source, name), self: true })),
  ...tempDirs,
  // Where the container image renders the site.
  { dir: "/srv/site", self: true },
];
const { path: out, root: outRoot, self: rootIsOurs } = insideRoots(
  outArg,
  outputRoots,
  "The output directory",
);
const isWithin = (parent, candidate) => {
  const rel = relative(parent, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};
if (isWithin(out, source))
  throw new Error("Output path cannot be the source directory or one of its parent directories.");

// Inside the repository only the generated directories may be used, whatever
// root matched (the repository itself may lie below the temp directory).
if (isWithin(source, out)) {
  const outputRelative = relative(source, out);
  if (!GENERATED.includes(outputRelative.split(sep)[0]))
    throw new Error("An output directory inside the repository must be a dedicated generated directory.");
  try {
    // The trailing slash says it is a directory, which the ignore patterns (build/) need when it does not exist yet.
    execFileSync("git", ["check-ignore", "--quiet", "--no-index", "--", `${outputRelative}/`], {
      cwd: source,
      stdio: "ignore",
    });
  } catch {
    throw new Error("An output directory inside the repository must be ignored by Git.");
  }
  const trackedFiles = execFileSync("git", ["ls-files", "--", outputRelative], {
    cwd: source,
    encoding: "utf8",
  }).trim();
  if (trackedFiles) throw new Error("Refusing to delete tracked files from the output directory.");
}

// Validate the overlay before anything is created or deleted, so a rejected
// input leaves the existing output (or its absence) untouched. It must be below the working directory, the
// repository or the temp directory.
let overlay = null;
if (overlayArg) {
  const overlayRoots = [
    { dir: process.cwd(), self: true },
    { dir: source, self: false },
    ...tempDirs,
  ];
  const { path: checked, root: overlayRoot } = insideRoots(
    overlayArg,
    overlayRoots,
    "The overlay directory",
  );
  refuseLinks(overlayRoot, checked, false);
  // The overlay is copied into the output, so it must not be the repository (that
  // would copy .git and .dev.vars), contain the output, or lie inside the output
  // (which is emptied first).
  if (isWithin(checked, source) || isWithin(checked, out) || isWithin(out, checked))
    throw new Error("The overlay directory cannot contain or lie inside the repository or the output.");
  let overlayInfo;
  try {
    overlayInfo = lstatSync(checked);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  // lstat sees a dangling link that existsSync would report as missing.
  if (overlayInfo?.isSymbolicLink()) throw new Error("Overlay directory cannot be a symbolic link.");
  if (overlayInfo && !overlayInfo.isDirectory()) throw new Error("The overlay must be a directory.");
  if (overlayInfo) {
    try {
      readdirSync(checked);
    } catch (error) {
      throw new Error(`The overlay directory cannot be read: ${error.code}`);
    }
    overlay = checked;
  }
}

// Nobody else may be able to swap a directory on the way for a link after the
// checks: every existing directory from the output up to its allowed root must
// belong to the current user and not be writable by others, and the root itself
// must not be writable by others either (a sticky directory such as /tmp is
// fine). The check runs before the output is created and again afterwards.
const writableByOthers = (mode) => (mode & 0o022) !== 0 && (mode & 0o1000) === 0;
function checkPrivateDirs() {
  if (typeof process.getuid !== "function") return;
  for (let dir = out; dir !== outRoot; dir = dirname(dir)) {
    let info;
    try {
      info = lstatSync(dir);
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    if (info.uid !== process.getuid())
      throw new Error(`Refusing to use ${dir}: it belongs to another user.`);
    if (writableByOthers(info.mode))
      throw new Error(`Refusing to use ${dir}: other users can write to it (try chmod go-w).`);
  }
  let rootInfo;
  try {
    rootInfo = statSync(outRoot);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  if (writableByOthers(rootInfo.mode))
    throw new Error(`Refusing to use ${outRoot}: other users can write to it (try chmod go-w).`);
}

// Create the directory if needed, after making sure no symbolic link leads out
// of the allowed directory on the way there.
refuseLinks(outRoot, out, rootIsOurs);
checkPrivateDirs();
mkdirSync(out, { recursive: true, mode: 0o700 });
checkPrivateDirs();
const realOut = realpathSync(out);
const realRoot = realpathSync(outRoot);
if (realOut !== realRoot && !realOut.startsWith(realRoot + sep))
  throw new Error("Refusing to use an output path that passes through a symbolic link.");
if (lstatSync(out).isSymbolicLink()) throw new Error("Refusing to replace a symbolic-link output path.");
const SKIP = new Set(["node_modules", ".wrangler", "dist", "build", "site-docs", "coverage", ".dev.vars", ".git", ".github", ".venv-docs"]);
const TEXT = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".html",
  ".css",
  ".txt",
  ".xml",
  ".json",
  ".jsonc",
  ".webmanifest",
  ".toml",
  ".sh",
  ".py",
  ".sql",
  ".md",
  ".svg",
  "",
]);

// "@path" values are read relative to baseDir, which is the directory of the file
// as it was named, not of the target of a symbolic link.
function parseEnv(file, baseDir = dirname(resolve(file))) {
  const values = new Map();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2];
    if (value.startsWith("@")) {
      const valuesRoot = realpathSync(baseDir);
      const candidate = resolve(valuesRoot, value.slice(1));
      const resolved = realpathSync(candidate);
      const rel = relative(valuesRoot, resolved);
      if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
        throw new Error("A values-file reference must stay within the values file directory.");
      }
      value = readFileSync(resolved, "utf8").trimEnd();
    }
    values.set(match[1], value.replace(/\\n/g, "\n"));
  }
  return values;
}

// Last look before the output is replaced: open it without following a link and
// check that it is still the same directory that was verified, still below the
// allowed root and still ours. Every directory above it belongs to the current
// user (checked earlier), so nobody else can swap it between this check and the
// removal; the same check runs again once it has been created anew.
function assertOutputIntact() {
  const fd = openSync(out, constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fstatSync(fd);
    const linked = lstatSync(out);
    if (!opened.isDirectory() || linked.isSymbolicLink() || opened.dev !== linked.dev || opened.ino !== linked.ino)
      throw new Error("The output directory changed while it was being checked.");
    if (typeof process.getuid === "function" && opened.uid !== process.getuid())
      throw new Error("The output directory belongs to another user.");
  } finally {
    closeSync(fd);
  }
  const real = realpathSync(out);
  if (real !== realRoot && !real.startsWith(realRoot + sep))
    throw new Error("The output directory no longer lies inside the allowed directory.");
}
assertOutputIntact();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true, mode: 0o700 });
assertOutputIntact();
const keep = (path) => {
  const outRelative = relative(out, path);
  const isOutput = outRelative === "" ||
    (outRelative !== ".." && !outRelative.startsWith(`..${sep}`) && !isAbsolute(outRelative));
  const sourceRelative = relative(source, path);
  // A directory that contains the output cannot be copied into itself.
  return !isOutput && !isWithin(path, out) &&
    !sourceRelative.split(sep).some((part) => SKIP.has(part));
};
for (const name of readdirSync(source)) {
  const path = join(source, name);
  if (keep(path))
    cpSync(path, join(out, name), {
      recursive: true,
      filter: (candidate) => keep(candidate) && !lstatSync(candidate).isSymbolicLink(),
    });
}
if (overlay) {
  cpSync(overlay, out, {
    recursive: true,
    filter: (candidate) => !lstatSync(candidate).isSymbolicLink(),
  });
}

// Dependencies stay in the repo; link them instead of copying.
(function linkModules(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (
      !entry.isDirectory() ||
      entry.name.startsWith(".") ||
      (SKIP.has(entry.name) && entry.name !== "node_modules") ||
      isWithin(join(dir, entry.name), out)
    )
      continue;
    const path = join(dir, entry.name);
    if (entry.name === "node_modules") {
      symlinkSync(path, join(out, relative(source, path)));
    } else if (relative(source, path).split(sep).length < 3) {
      linkModules(path);
    }
  }
})(source);

let replaced = 0;
(function substitute(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      substitute(path);
      continue;
    }
    if (!TEXT.has(extname(entry.name)) && entry.name !== "_headers") continue;
    // Size check, read and write all go through one descriptor, so the file
    // cannot be swapped between them.
    const fd = openSync(path, "r+");
    try {
      const descriptorInfo = fstatSync(fd);
      const pathInfo = lstatSync(path);
      if (
        !descriptorInfo.isFile() ||
        !pathInfo.isFile() ||
        pathInfo.isSymbolicLink() ||
        descriptorInfo.dev !== pathInfo.dev ||
        descriptorInfo.ino !== pathInfo.ino ||
        descriptorInfo.size > 5_000_000
      ) continue;
      let text = readFileSync(fd, "utf8");
      const before = text;
      for (const name of declared) text = text.split(`__${name}__`).join(values.get(name));
      if (entry.name === "wrangler.jsonc") {
        text = text.replace(/\{\s*"pattern":\s*""[^}]*\},?\s*/g, "");
        text = text.replace(/\{[^{}]*"store_id":\s*""[^{}]*\},?\s*/g, "");
      }
      if (text !== before) {
        // writeSync may write less than asked, so loop until every byte is out.
        const bytes = Buffer.from(text, "utf8");
        ftruncateSync(fd);
        for (let done = 0; done < bytes.length;) {
          done += writeSync(fd, bytes, done, bytes.length - done, done);
        }
        replaced++;
      }
    } finally {
      closeSync(fd);
    }
  }
})(out);

console.log(`rendered into ${out} (${replaced} files filled in)`);
