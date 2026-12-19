import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const english = readFileSync("README.md", "utf8");
const swedish = readFileSync("docs/sv/README.md", "utf8");

test("the documentation is English first, with the Swedish copy in docs/sv", () => {
  assert.ok(existsSync("docs/sv/README.md"), "docs/sv/README.md is missing");
  assert.ok(!existsSync("docs/eng"), "docs/eng is the old place of the English copy");
  assert.match(english, /^# Plainword\n\nA Swedish plain-language reference/);
  assert.match(swedish, /^# Plainword\n/);
  assert.match(swedish, /## Kontinuerlig integration/);
  assert.match(english, /\[docs\/sv\/README\.md\]\(docs\/sv\/README\.md\)/);
  assert.match(swedish, /\[README\.md\]\(https:\/\/github\.com\/TheRuneForge\/plainword\/blob\/main\/README\.md\)/);
});

// The code spans of a document: commands, paths and names. They are the same in both languages
// apart from the placeholder syntax (__NAME__ and __NAMN__).
function codeSpans(text) {
  const withoutFences = text.replace(/```[\s\S]*?```/g, "");
  return [...withoutFences.matchAll(/`([^`\n]+)`/g)]
    .map((match) => match[1].replace("__NAMN__", "__NAME__"))
    .sort();
}

function headings(text) {
  return text.split("\n").filter((line) => line.startsWith("#")).map((line) => line.match(/^#+/)[0]);
}

test("both languages have the same headings in the same order and the same code spans", () => {
  assert.deepEqual(headings(swedish), headings(english));
  assert.deepEqual(codeSpans(swedish), codeSpans(english));
  assert.equal(english.match(/Node\.js (\d+) or newer/)?.[1], "22");
  assert.equal(swedish.match(/Node\.js (\d+) eller senare/)?.[1], "22");
});
