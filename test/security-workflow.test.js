import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const text = readFileSync(join(import.meta.dirname, "..", ".github", "workflows", "security.yml"), "utf8");
const jobsAt = text.indexOf("\njobs:\n");
const jobs = text.slice(jobsAt).split(/\n(?=  [a-z][\w-]*:\n)/).slice(1);
const forkFallback = "github.event.pull_request.head.repo.fork == true";

test("every job that writes a SARIF report summarizes it on fork pull requests", () => {
  let checked = 0;
  for (const job of jobs) {
    for (const [, file] of job.matchAll(/^\s+output: (\S+\.sarif)\s*$/gm)) {
      checked++;
      const step = job
        .split(/\n(?=      - name:)/)
        .find((s) => s.includes(`SARIF_FILE: ${file}`));
      assert.ok(step, `${file} has no summary step`);
      assert.ok(step.includes(forkFallback), `${file} summary does not run for fork pull requests`);
      assert.ok(step.includes(`hashFiles('${file}')`), `${file} summary does not check the report exists`);
    }
  }
  assert.ok(checked >= 2, "expected at least the Trivy and license reports");
});

