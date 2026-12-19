import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { join, resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");

test("the image defines a HEALTHCHECK that runs docker/healthcheck.mjs after a start period", () => {
  const dockerfile = readFileSync(join(root, "Dockerfile"), "utf8").replace(/\\\n\s*/g, " ");
  const line = dockerfile.split("\n").find((l) => l.startsWith("HEALTHCHECK "));
  assert.ok(line, "Dockerfile has no HEALTHCHECK");
  assert.match(line, /--start-period=\d+s/);
  assert.match(line, /CMD \["node", "docker\/healthcheck\.mjs"\]/);
});

test("the entrypoint writes the port wrangler binds to, where the health check reads it", () => {
  const entrypoint = readFileSync(join(root, "docker/entrypoint.sh"), "utf8");
  assert.match(entrypoint, /printf '%s\\n' "\$\{PORT:-8787\}" >\/tmp\/wrangler-port/);
  assert.ok(entrypoint.indexOf(">/tmp/wrangler-port") < entrypoint.indexOf("exec npx wrangler dev"));
  assert.match(readFileSync(join(root, "docker/healthcheck.mjs"), "utf8"), /"\/tmp\/wrangler-port"/);
});

// Without the entrypoint's port file the script probes the default port, 8787: the tests serve
// there, and are skipped where that port is taken or the file exists.
async function check(t, status) {
  if (existsSync("/tmp/wrangler-port")) return t.skip("/tmp/wrangler-port exists");
  const server = http.createServer((request, response) => {
    response.writeHead(status, status >= 300 && status < 400 ? { location: "/elsewhere" } : {});
    response.end("x");
  });
  if (status !== null) {
    const listening = await new Promise((done) => {
      server.once("error", () => done(false));
      server.listen(8787, "127.0.0.1", () => done(true));
    });
    if (!listening) return t.skip("port 8787 is in use");
  }
  try {
    const child = spawn("node", ["docker/healthcheck.mjs"], { cwd: root, stdio: "ignore" });
    return await new Promise((done) => { child.on("exit", done); });
  } finally {
    server.close();
  }
}

test("a 2xx answer is healthy", async (t) => {
  const code = await check(t, 200);
  if (code !== undefined) assert.equal(code, 0);
});

test("a redirect, a client error and a server error are not healthy", async (t) => {
  for (const status of [302, 404, 500]) {
    const code = await check(t, status);
    if (code !== undefined) assert.equal(code, 1, `status ${status}`);
  }
});

test("nothing listening on the port is not healthy", async (t) => {
  const probe = http.createServer();
  const free = await new Promise((done) => {
    probe.once("error", () => done(false));
    probe.listen(8787, "127.0.0.1", () => probe.close(() => done(true)));
  });
  if (!free || existsSync("/tmp/wrangler-port")) return t.skip("port 8787 is in use");
  const child = spawn("node", ["docker/healthcheck.mjs"], { cwd: root, stdio: "ignore" });
  assert.equal(await new Promise((done) => { child.on("exit", done); }), 1);
});
