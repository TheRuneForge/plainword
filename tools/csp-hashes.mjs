#!/usr/bin/env node
import { createHash } from "node:crypto";
import { lstatSync, realpathSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, posix, relative, resolve, sep } from "node:path";

const root = realpathSync.native(process.cwd());
const scanArg = process.argv[2];
if (!scanArg?.trim()) throw new Error("scan directory is required");

const assertWithin = (path, allowedRoot) => {
  const prefix = allowedRoot.endsWith(sep) ? allowedRoot : allowedRoot + sep;
  if (path !== allowedRoot && !path.startsWith(prefix)) {
    throw new Error("scan directory must be within the current working directory");
  }
};

const rejectSymlinkComponents = (absolute) => {
  let current = root;
  for (const component of relative(root, absolute).split(sep).filter(Boolean)) {
    current = resolve(current, component);
    try {
      if (lstatSync(current).isSymbolicLink()) {
        throw new Error("scan directory must not traverse symbolic links");
      }
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      break;
    }
  }
};

const findExistingAncestor = (absolute) => {
  let existing = absolute;
  const missing = [];
  while (true) {
    try {
      return { canonicalExisting: realpathSync.native(existing), missing };
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      const parent = dirname(existing);
      if (parent === existing) throw error;
      missing.unshift(basename(existing));
      existing = parent;
    }
  }
};

const resolveWithin = (candidate) => {
  if (typeof candidate !== "string" || !candidate.trim() || isAbsolute(candidate) || candidate.split(/[\\/]/).includes("..")) {
    throw new Error("scan directory must be within the current working directory and must not contain parent-directory segments");
  }
  const absolute = resolve(root, candidate);
  assertWithin(absolute, root);
  rejectSymlinkComponents(absolute);
  const { canonicalExisting, missing } = findExistingAncestor(absolute);
  const canonical = resolve(canonicalExisting, ...missing);
  assertWithin(canonical, realpathSync.native(root));
  if (relative(absolute, canonical) !== "") {
    throw new Error("scan directory must not traverse symbolic links");
  }
  return canonical;
};

// An opening <script> tag, allowing quoted attribute values that contain ">".
// The end tag follows the HTML tokenizer: "</script" followed by whitespace, "/" or ">",
// then anything (attributes are ignored) up to the closing ">".
const scriptPattern = /<script((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/script(?:[\s/][^>]*)?>/gi;
// Only a real src attribute makes a script external; names such as data-src and
// attribute values that merely contain "src=" do not. Scanned by hand in one pass
// (no backtracking): names end at whitespace, "=", "/" or ">", values are quoted or bare.
const isSpace = (c) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
const skipWhile = (text, from, test) => {
  let i = from;
  while (i < text.length && test(text[i])) i++;
  return i;
};
const isNameEnd = (c) => isSpace(c) || c === "=" || c === "/" || c === ">";
// Index just after the attribute value that starts at `from` (quoted or bare).
const skipValue = (text, from) => {
  const quote = text[from];
  if (quote !== '"' && quote !== "'") return skipWhile(text, from, (c) => !isSpace(c));
  const close = text.indexOf(quote, from + 1);
  return close === -1 ? text.length : close + 1;
};
const hasSource = (attributes) => {
  let i = 0;
  while (i < attributes.length) {
    i = skipWhile(attributes, i, (c) => isSpace(c) || c === "/");
    const nameEnd = skipWhile(attributes, i, (c) => !isNameEnd(c));
    if (attributes.slice(i, nameEnd).toLowerCase() === "src") return true;
    const afterName = skipWhile(attributes, nameEnd, isSpace);
    if (attributes[afterName] !== "=") {
      // A name without a value; step over a stray character so the scan always advances.
      i = afterName === i ? i + 1 : afterName;
      continue;
    }
    i = skipValue(attributes, skipWhile(attributes, afterName + 1, isSpace));
  }
  return false;
};
// HTML parsing turns CRLF and lone CR into LF before CSP hashes the script text.
const normalizeNewlines = (code) => code.replace(/\r\n?/g, "\n");

const scanRoot = resolveWithin(scanArg);
const hashes = new Set();
const scan = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) scan(path);
    else if (entry.isFile() && path.endsWith(".html")) {
      for (const [, attributes, raw] of readFileSync(path, "utf8").matchAll(scriptPattern)) {
        const code = normalizeNewlines(raw);
        if (code && !hasSource(attributes)) {
          hashes.add("'sha256-" + createHash("sha256").update(code).digest("base64") + "'");
        }
      }
    }
  }
};
scan(scanRoot);
console.log([...hashes].sort((a, b) => a.localeCompare(b)).join(" "));
