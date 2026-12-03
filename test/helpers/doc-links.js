// The links to Cloudflare's documentation in a piece of text, such as the comment above a setting.
// Each word that starts with https:// is parsed as a URL and kept only when its host is exactly
// developers.cloudflare.com, so a look-alike host (developers.cloudflare.com.example.net) never counts.
export function documentationLinks(text) {
  return text
    .split(/\s+/)
    .filter((word) => word.startsWith("https://"))
    .flatMap((word) => {
      try {
        return [new URL(word)];
      } catch {
        return [];
      }
    })
    .filter((url) => url.protocol === "https:" && url.hostname === "developers.cloudflare.com" && url.pathname.length > 1);
}
