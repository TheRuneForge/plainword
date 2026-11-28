// node:test reporter for CI: Node's own JUnit reporter, with the top-level
// tests of each test file grouped in a <testsuite> named after the file.
// Node's reporter puts top-level tests directly under <testsuites>, which
// JUnit parsers such as Mergify's reject.
//   node --test --test-reporter=./tools/junit-reporter.mjs --test-reporter-destination=junit.xml
import { relative, sep } from "node:path";
import { junit } from "node:test/reporters";

const RESULTS = new Set(["test:start", "test:pass", "test:fail"]);

function suiteName(file) {
  return relative(process.cwd(), file).split(sep).join("/");
}

const isGrouped = (event) =>
  Boolean(event.data?.file) && (RESULTS.has(event.type) || event.type === "test:diagnostic");

const closingEvent = ({ name, file, failed, duration }) => ({
  type: failed ? "test:fail" : "test:pass",
  data: { name, nesting: 0, file, details: { type: "suite", duration_ms: duration } },
});

// Adds a top-level test's result to the totals of its file suite.
function tally(open, event) {
  const { data, type } = event;
  if (data.nesting !== 0 || type === "test:start" || type === "test:diagnostic") return;
  open.duration += data.details?.duration_ms ?? 0;
  if (type === "test:fail") open.failed = true;
}

// Rewrites the event stream: each file's events move one level down, under a
// synthetic suite that starts before the file's first event and ends after its
// last. Events without a file (the run's summary diagnostics) stay on top. The
// file changes only at a top-level boundary: a subtest created by a helper in
// another file reports that file, but belongs to its parent's file suite.
export async function* groupByFile(source) {
  let open = null;
  for await (const event of source) {
    if (!isGrouped(event)) {
      if (open && event.type === "test:diagnostic") {
        yield closingEvent(open);
        open = null;
      }
      yield event;
      continue;
    }
    const { data } = event;
    if (open && data.nesting === 0 && open.file !== data.file) {
      yield closingEvent(open);
      open = null;
    }
    if (!open) {
      open = { name: suiteName(data.file), file: data.file, failed: false, duration: 0 };
      yield { type: "test:start", data: { name: open.name, nesting: 0, file: data.file } };
    }
    tally(open, event);
    yield { ...event, data: { ...data, nesting: data.nesting + 1 } };
  }
  if (open) yield closingEvent(open);
}

const xmlUnescape = (text) =>
  text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");
const xmlEscape = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const SUITE_OPEN = /^(\s*)<testsuite name="([^"]*)"/;
const SUITE_CLOSE = /^\s*<\/testsuite>/;
const TESTCASE = /^(\s*<testcase name="[^"]*" time="[^"]*") classname="[^"]*"( file="([^"]*)")?/;
// Mergify identifies a test by classname plus name. Node reports the innermost
// describe name (or "test") as classname, so same-named tests in different files
// or describe blocks collide. Rewrites each testcase line so its classname is the
// full path of enclosing suites ("file > describe > describe"), and its file
// attribute relative to the working directory like the file suite's name.
export function qualifyTestcases(lines) {
  const stack = [];
  return lines.map((line) => {
    const opened = SUITE_OPEN.exec(line);
    if (opened) stack.push(opened[2]);
    else if (SUITE_CLOSE.test(line)) stack.pop();
    else {
      const match = TESTCASE.exec(line);
      if (match && stack.length > 0) {
        const file = match[3] === undefined ? "" : ` file="${xmlEscape(suiteName(xmlUnescape(match[3])))}"`;
        return `${match[1]} classname="${stack.join(" > ")}"${file}${line.slice(match[0].length)}`;
      }
    }
    return line;
  });
}

export default async function* junitByFile(source) {
  let pending = "";
  for await (const chunk of junit(groupByFile(source))) {
    pending += chunk;
    const lines = pending.split("\n");
    pending = lines.pop();
    if (lines.length > 0) yield qualifyTestcases(lines).join("\n") + "\n";
  }
  if (pending) yield qualifyTestcases([pending])[0];
}
