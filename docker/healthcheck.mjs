// Container health check. The image has no curl, so Node asks. wrangler listens on the
// port docker/entrypoint.sh wrote to /tmp/wrangler-port: PORT can come from
// /data/settings.env, which only the entrypoint reads, so this process cannot see it
// in its own environment. The request goes to the loopback address with a fixed path,
// and node:http is used because fetch refuses some ports (6000, for one).
import { readFileSync } from "node:fs";
import http from "node:http";
import { pathToFileURL } from "node:url";

const PORT_FILE = "/tmp/wrangler-port";
const DEFAULT_PORT = 8787;
const PATH = "/";

// The port the entrypoint wrote, or the default while it has not started wrangler yet.
export function readPort(file = PORT_FILE) {
  try {
    const written = Number(readFileSync(file, "utf8").trim());
    if (Number.isInteger(written) && written >= 1 && written <= 65535) return written;
  } catch {
    // No file yet: use the default port.
  }
  return DEFAULT_PORT;
}

// A redirect is not a healthy answer: only a 2xx status from the path itself counts.
export function probe(port) {
  return new Promise((resolve) => {
    const request = http.get({ host: "127.0.0.1", port, path: PATH, timeout: 4000 }, (response) => {
      response.resume();
      resolve(response.statusCode >= 200 && response.statusCode < 300);
    });
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(false));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit((await probe(readPort())) ? 0 : 1);
}
