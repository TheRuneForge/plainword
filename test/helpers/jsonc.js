// Reads JSONC (JSON with // and /* */ comments and trailing commas), the format of wrangler.jsonc.
// Comments and trailing commas are removed outside strings only, so a URL or a ",]" inside a
// string value stays intact. A comment becomes whitespace, so it never joins two tokens.
function skipInsignificant(text, i) {
  while (i < text.length) {
    if (/\s/.test(text[i])) i += 1;
    else if (text.startsWith("//", i)) {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (text.startsWith("/*", i)) {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new SyntaxError("Unterminated comment");
      i = end + 2;
    } else break;
  }
  return i;
}

export function parseJsonc(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === "\\") out += text[++i] ?? "";
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const end = skipInsignificant(text, i);
      out += " ";
      i = end - 1;
    } else if (c === ",") {
      const next = text[skipInsignificant(text, i + 1)];
      if (next !== "}" && next !== "]") out += c;
    } else out += c;
  }
  return JSON.parse(out);
}
