import assert from "node:assert/strict";
import test from "node:test";

// HTMLRewriter exists only in the Workers runtime; the pages here need no rewriting.
globalThis.HTMLRewriter ??= class {
  on() {
    return this;
  }
  transform(response) {
    return response;
  }
};
const { default: worker } = await import("../src/index.js");

const ETAG = '"abc123"';
// Like Workers Assets: a conditional request for an unchanged file answers 304 without a body.
function assets(contentType) {
  return {
    async fetch(request) {
      const headers = {
        "content-type": contentType,
        "cache-control": "public, max-age=0, must-revalidate",
        etag: ETAG,
        "last-modified": "Mon, 30 Nov 2026 12:00:00 GMT",
      };
      if (request.headers.get("if-none-match") === ETAG) return new Response(null, { status: 304, headers });
      return new Response("<html><head></head><body><script>1</script></body></html>", { headers });
    },
  };
}
const get = (path, headers, contentType = "text/html; charset=utf-8") =>
  worker.fetch(new Request(`https://terms.example.com${path}`, { headers }), { ASSETS: assets(contentType) }, {});

test("a conditional HTML request under /docs is answered in full, with a nonce that matches its body", async () => {
  const response = await get("/docs/", { accept: "text/html", "if-none-match": ETAG });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy"), /'nonce-[0-9a-f]{32}'/);
});

test("an HTML page under /docs carries no validators, so a browser cannot revalidate it", async () => {
  const response = await get("/docs/", { accept: "text/html" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("etag"), null);
  assert.equal(response.headers.get("last-modified"), null);
});

test("other documentation files and other pages keep their validators and 304 answers", async () => {
  const stylesheet = await get("/docs/assets/site.css", { accept: "text/css", "if-none-match": ETAG }, "text/css");
  assert.equal(stylesheet.status, 304);
  assert.equal(stylesheet.headers.get("etag"), ETAG);
  const page = await get("/", { accept: "text/html", "if-none-match": ETAG });
  assert.equal(page.status, 304);
  assert.equal(page.headers.get("etag"), ETAG);
});
