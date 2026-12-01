import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { probe, readPort } from "../docker/healthcheck.mjs";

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

// A server on a free loopback port that answers every request with `status`.
async function serve(status, run) {
  const server = http.createServer((request, response) => {
    response.writeHead(status, status >= 300 && status < 400 ? { location: "/elsewhere" } : {});
    response.end("x");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    return await run(server.address().port);
  } finally {
    server.close();
  }
}

test("a 2xx answer is healthy", async () => {
  assert.equal(await serve(200, probe), true);
  assert.equal(await serve(204, probe), true);
});

test("a redirect, a client error and a server error are not healthy", async () => {
  for (const status of [302, 404, 500]) assert.equal(await serve(status, probe), false, `status ${status}`);
});

test("nothing listening on the port is not healthy", async () => {
  const port = await serve(200, (p) => p);
  assert.equal(await probe(port), false);
});

test("the port comes from the port file, and falls back to the default for a missing or invalid file", () => {
  const dir = mkdtempSync(join(tmpdir(), "plainword-health-"));
  try {
    const file = join(dir, "port");
    writeFileSync(file, "9123\n");
    assert.equal(readPort(file), 9123);
    for (const content of ["not-a-port", "0", "70000", "1.5", ""]) {
      writeFileSync(file, content);
      assert.equal(readPort(file), 8787, JSON.stringify(content));
    }
    assert.equal(readPort(join(dir, "missing")), 8787);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("importing the script does not run the check", () => {
  const result = spawnSync("node", ["--input-type=module", "-e", 'await import("./docker/healthcheck.mjs")'], {
    cwd: root,
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(result.status, 0, result.stderr);
});
