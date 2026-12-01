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

test("results that a nosemgrep comment suppresses are not uploaded as alerts", () => {
  const step = text
    .split(/\n(?=      (?:#.*\n      )*- name:)/)
    .find((s) => s.includes("Drop results suppressed in the source"));
  assert.ok(step, "the Semgrep job has no step that drops suppressed results");
  const order = ["Run Semgrep", "Drop results suppressed in the source", "Validate Semgrep SARIF report", "Preserve Semgrep SARIF"];
  const positions = order.map((name) => text.indexOf(`- name: ${name}`));
  assert.ok(positions.every((at, i) => at > 0 && (i === 0 || at > positions[i - 1])), "the filter must run between the scan and the upload");
  const filter = step.match(/jq '([^']+)' semgrep\.sarif/)?.[1];
  assert.ok(filter, "the step does not filter semgrep.sarif with jq");
  const sarif = JSON.stringify({
    runs: [
      {
        results: [
          { ruleId: "kept" },
          { ruleId: "dropped", suppressions: [{ kind: "inSource" }] },
          { ruleId: "also-kept", suppressions: [] },
        ],
      },
      { tool: {} },
    ],
  });
  const result = spawnSync("jq", ["-c", filter], { input: sarif, encoding: "utf8" });
  if (result.error?.code === "ENOENT") return;
  assert.equal(result.status, 0, result.stderr);
  const [first, second] = JSON.parse(result.stdout).runs;
  assert.deepEqual(first.results.map((r) => r.ruleId), ["kept", "also-kept"]);
  assert.deepEqual(second, { tool: {} });
});
