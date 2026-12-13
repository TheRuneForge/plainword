# Utveckla

```sh
npm ci
npm test
```

Prova lokalt utan Docker genom att kopiera exempelfilen, fylla i `.cloudflare.env` och sedan rendera en kopia. Filen ignoreras av Git.

```sh
cp cloudflare.example.env .cloudflare.env
# Fyll i .cloudflare.env med dina lokala värden.
node tools/render.mjs .cloudflare.env build
```

Utdatakatalogen måste vara `build` (eller `dist`, `site-docs`, `.wrangler`) i repot eller en katalog under systemets temp-katalog, och en overlay-katalog måste ligga under arbetskatalogen, repot eller temp-katalogen. Verktyget tömmer hela utdatakatalogen innan det skriver: allt som ligger där raderas, så lägg inga egna filer i den. Katalogerna på vägen dit måste ägas av dig och får inte vara skrivbara för andra (`chmod go-w`); en katalog som verktyget skapar själv är privat.

```sh
(cd build && npx wrangler d1 migrations apply DB --local && npx wrangler dev)
```
