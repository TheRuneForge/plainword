#!/usr/bin/env node
// Assembles the documentation from README.md, docker/README.md and docs/:
//
//   node tools/docs-site.mjs && .venv-docs/bin/zensical build    # the site, in site-docs/
//   node tools/docs-site.mjs <dir>                # the site in another directory, for tests
//   node tools/docs-site.mjs --wiki <dir>         # the GitHub wiki, in <dir>
//
// README.md becomes the start page and docker/README.md the Docker page; docs/
// is included as it is.
// The documentation is written in English. docs/sv/ is the Swedish copy: sv/README.md mirrors
// README.md, and the other pages of the copy keep the file names of the English ones.
// Links between those files are rewritten to the pages they become, and links
// to anything else in the repo point to the file on GitHub, so every link works
// on the site and in the wiki. The repo address is repo_url in zensical.toml,
// and the page titles and their order come from nav there.
//
// The wiki is a one-way mirror: its pages are flat (Home, Docker and one page
// per nav title), with _Sidebar.md for the menu and _Footer.md saying where to
// make changes. No workflow in this repository publishes it; whoever uses --wiki pushes the result.
import {
  cpSync,
  existsSync,
  mkdirSync,
  lstatSync,
  realpathSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, isAbsolute, posix, relative, resolve, sep } from "node:path";

const isWithin = (path, root) => {
  const rel = relative(root, path);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

const assertWithin = (path, root, label, allowRoot = false) => {
  const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (path === root && allowRoot) return;
  if (path === root || !path.startsWith(rootPrefix)) {
    throw new Error(`${label} must be within the current working directory`);
  }
};

const findExistingAncestor = (absolute, root, label, allowRoot = false) => {
  const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (
    (absolute === root && !allowRoot) ||
    (absolute !== root && !absolute.startsWith(rootPrefix))
  ) {
    throw new Error(`${label} must be within the current working directory`);
  }
  let existing = absolute;
  const missing = [];
  while (true) {
    try {
      const canonicalExisting = realpathSync.native(existing);
      return { canonicalExisting, missing };
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      const parent = dirname(existing);
      if (parent === existing) throw error;
      missing.unshift(basename(existing));
      existing = parent;
    }
  }
};

const resolveWithin = (root, candidate, label, allowRoot = false) => {
  if (typeof candidate !== "string" || !candidate.trim() || candidate.split(/[\\/]/).includes("..")) {
    throw new Error(`${label} must be a relative path without parent-directory segments`);
  }
  const absolute = resolve(root, candidate);
  assertWithin(absolute, root, label, allowRoot);
  let current = root;
  for (const component of relative(root, absolute).split(sep).filter(Boolean)) {
    current = resolve(current, component);
    try {
      if (lstatSync(current).isSymbolicLink()) {
        throw new Error(`${label} must not traverse symbolic links`);
      }
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      break;
    }
  }
  const { canonicalExisting, missing } = findExistingAncestor(absolute, root, label, allowRoot);
  const canonicalRoot = realpathSync.native(root);
  const canonical = resolve(canonicalExisting, ...missing);
  assertWithin(canonical, canonicalRoot, label, allowRoot);
  if (relative(absolute, canonical) !== "") {
    throw new Error(`${label} must not traverse symbolic links`);
  }
  return canonical;
};


const wiki = process.argv[2] === "--wiki";
const outArg = wiki ? process.argv[3] : (process.argv[2] ?? "site-docs");
if (!outArg?.trim()) throw new Error("usage: node tools/docs-site.mjs [<dir> | --wiki <dir>]");
const root = realpathSync.native(process.cwd());
const out = resolveWithin(root, outArg, "output directory");
let outputStat = null;
try {
  outputStat = lstatSync(out);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (outputStat && !outputStat.isDirectory()) {
  throw new Error("output path must be a directory");
}
const protectedRoots = [
  ".claude", ".git", ".github", "apps", "docker", "docs", "kontakter",
  "migrations", "node_modules", "packages", "public", "scripts", "src", "test", "tools", ".githooks", ".venv-docs", ".wrangler",
].flatMap((path) => {
  const absolute = resolve(root, path);
  return existsSync(absolute) ? [absolute, realpathSync.native(absolute)] : [absolute];
});
if (protectedRoots.some((path) => out === path || isWithin(out, path) || isWithin(path, out))) {
  throw new Error("output directory must not overlap source directories");
}
// Katalogen töms nedan och får därför inte innehålla något som Git sparar. Utan en
// Git-utcheckning (nedladdad ZIP) är listan ovan det enda skyddet.
const tracked = spawnSync("git", ["ls-files", "--", out], { cwd: root, encoding: "utf8" });
if (tracked.status !== 0 && existsSync(resolve(root, ".git"))) {
  throw new Error("cannot ask Git which files are tracked; nothing was removed");
}
if (tracked.status === 0 && tracked.stdout.trim()) {
  throw new Error("output directory holds files tracked by Git");
}
const config = readFileSync("zensical.toml", "utf8");
const repoUrl = config.match(/^repo_url\s*=\s*"([^"]+)"/m)?.[1];
if (!repoUrl) throw new Error("repo_url is missing in zensical.toml");

// Site path -> title, from the simple top-level MkDocs nav list.
const titles = new Map(
  [...config.matchAll(/\{\s*"([^"]+)"\s*=\s*"([^"]+\.md)"\s*\}/g)].map(([, t, f]) => [f, t]),
);
titles.set("index.md", "Home");

// Repo path -> path on the site.
const pages = new Map();
for (const [src, dst] of [
  ["README.md", "index.md"],
  ["docker/README.md", "docker.md"],
]) {
  if (existsSync(src)) pages.set(src, dst);
}
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else pages.set(path, path.slice("docs/".length));
  }
};
if (existsSync("docs")) walk("docs");

// Wiki page names are flat: the nav title with spaces as hyphens. The Swedish copy in
// docs/sv/ gets a "Svenska-" prefix so its pages never collide with the English ones
// (both have a Home and a Docker page, for example).
const wikiName = (page) => {
  const title = titles.get(page) ?? posix.basename(page, ".md");
  // The Swedish start page is titled "Svenska" already.
  const prefix = page.startsWith("sv/") && !title.startsWith("Svenska") ? "Svenska-" : "";
  return (prefix + title).replace(/[\s/]+/g, "-");
};
const onWiki = (page) => page.endsWith(".md");

const link = (src, dst, target) => {
  if (/^([a-z]+:|#|\/)/i.test(target)) return target;
  const [path, anchor] = target.split("#", 2);
  const suffix = anchor === undefined ? "" : `#${anchor}`;
  const resolved = posix.normalize(posix.join(posix.dirname(src), path)).replace(/\/$/, "");
  const page = pages.get(resolved);
  if (page && !wiki) return posix.relative(posix.dirname(dst), page) + suffix;
  if (page && onWiki(page)) return wikiName(page) + suffix;
  return `${repoUrl}/blob/main/${resolved}${suffix}`;
};

const rewriteAsset = (src, dst, target) => {
  if (/^(?:[a-z]+:|#|\/)/i.test(target)) return target;
  const match = target.match(/^([^?#]*)([?#].*)?$/);
  const path = posix.normalize(posix.join(posix.dirname(src), match[1]));
  const page = pages.get(path);
  if (page && wiki) return `${repoUrl}/blob/main/${path}${match[2] ?? ""}`;
  return page ? posix.relative(posix.dirname(dst), page) + (match[2] ?? "") : target;
};
const rewrite = (src, dst, text) => {
  let fenced = false;
  return text.split("\n").map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return line;
    const markdown = line.replace(/(\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g, (_, open, target, close) => open + link(src, dst, target) + close);
    return markdown.replace(/\b(src|srcset)\s*=\s*"(.*?)"/gi, (_, attr, value) => {
      const rewritten = attr.toLowerCase() === "srcset" ? value.split(",").map((candidate) => {
        const [url, ...descriptor] = candidate.trim().split(/\s+/);
        return [rewriteAsset(src, dst, url), ...descriptor].join(" ");
      }).join(", ") : rewriteAsset(src, dst, value);
      return attr + "=\"" + rewritten + "\"";
    });
  }).join("\n");
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
let count = 0;
for (const [src, dst] of pages) {
  if (wiki && !onWiki(dst)) continue;
  const target = posix.join(out, wiki ? `${wikiName(dst)}.md` : dst);
  mkdirSync(posix.dirname(target), { recursive: true });
  if (src.endsWith(".md")) writeFileSync(target, rewrite(src, dst, readFileSync(src, "utf8")));
  else cpSync(src, target);
  count++;
}
if (wiki) {
  const menu = [...titles.keys()]
    .filter((page) => [...pages.values()].includes(page))
    .map((page) => {
      const title = page === "index.md" ? "Start" : titles.get(page);
      return `- [${page.startsWith("sv/") && !title.startsWith("Svenska") ? `Svenska: ${title}` : title}](${wikiName(page)})`;
    });
  writeFileSync(
    posix.join(out, "_Sidebar.md"),
    [...menu, `- [Source code on GitHub](${repoUrl}#readme)`, ""].join("\n"),
  );
  writeFileSync(
    posix.join(out, "_Footer.md"),
    `This wiki is generated from the [repository](${repoUrl}) (\`README.md\`, \`docker/README.md\` and \`docs/\`) by \`node tools/docs-site.mjs --wiki\`. Change the files there; changes made here are overwritten.\n`,
  );
}
console.log(`${out}/: ${count} pages`);
