import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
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
});

// Runs the health check against a server answering with `status`, or against a closed port.
async function check(status, { portFile } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "plainword-health-"));
  const server = http.createServer((request, response) => {
    response.writeHead(status, status >= 300 && status < 400 ? { location: "/elsewhere" } : {});
    response.end("x");
  });
  try {
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address();
    if (status === null) await new Promise((done) => server.close(done));
    const file = join(dir, "port");
    if (portFile === undefined) writeFileSync(file, `${port}\n`);
    else if (portFile !== null) writeFileSync(file, portFile);
    const child = spawn("node", ["docker/healthcheck.mjs"], {
      cwd: root,
      env: { ...process.env, WRANGLER_PORT_FILE: file },
      stdio: "ignore",
    });
    return await new Promise((done) => child.on("exit", done));
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a 200 answer from the port in the port file is healthy", async () => {
  assert.equal(await check(200), 0);
});

test("a redirect, a client error and a server error are not healthy", async () => {
  for (const status of [302, 404, 500]) assert.equal(await check(status), 1, `status ${status}`);
});

test("nothing listening on the port is not healthy", async () => {
  assert.equal(await check(null), 1);
});
