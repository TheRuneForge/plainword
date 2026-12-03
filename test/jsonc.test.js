import assert from "node:assert/strict";
import test from "node:test";
import { parseJsonc } from "./helpers/jsonc.js";

test("the JSONC reader removes comments and trailing commas outside strings only", () => {
  const text = `{
    // a line comment with "quotes" and a , ]
    "url": "https://example.com/a//b", /* block */
    "text": "keeps ,] and , } and /* this */",
    "list": [1, 2, /* gone */ ],
    "n": 1/**/,
    "nested": { "a": [ ], },
  }`;
  assert.deepEqual(parseJsonc(text), {
    url: "https://example.com/a//b",
    text: "keeps ,] and , } and /* this */",
    list: [1, 2],
    n: 1,
    nested: { a: [] },
  });
});

test("the JSONC reader never joins two tokens across a comment, and rejects an unterminated one", () => {
  assert.throws(() => parseJsonc("[1/**/2]"), SyntaxError);
  assert.throws(() => parseJsonc('{"a": 1 /* open'), SyntaxError);
  assert.deepEqual(parseJsonc('["a\\"//b"]'), ['a"//b']);
});
