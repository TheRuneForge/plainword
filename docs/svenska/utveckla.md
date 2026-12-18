# Utveckla

```sh
npm ci
npm test
```

Prova lokalt utan Docker genom att kopiera exempelfilen, fylla i `.cloudflare.env` och sedan rendera en kopia. Filen ignoreras av Git.

```sh
cp cloudflare.example.env .cloudflare.env
# Fyll i .cloudflare.env med dina lokala värden. För en lokal Turnstile-widget ska du
# sätta TURNSTILE_SITE_KEY till dess webbplatsnyckel och TURNSTILE_HOSTNAMES=localhost.
node tools/render.mjs .cloudflare.env build
```

Skapa en Turnstile-widget i Cloudflare med `localhost` som tillåtet värdnamn. Lägg dess hemlighet i `build/.dev.vars` tillsammans med en genererad admin-token. Wrangler läser filen automatiskt. Appen kontrollerar både Turnstile-åtgärden och värdnamnet, så använd en riktig widget som är konfigurerad för `localhost`, inte Turnstiles generella testnycklar.

```sh
(umask 077; printf 'ADMIN_TOKEN=%s\n' "$(openssl rand -hex 32)" > build/.dev.vars)
printf 'TURNSTILE_SECRET=%s\n' 'din-lokala-widgethemlighet' >> build/.dev.vars
chmod 600 build/.dev.vars
```

Utdatakatalogen måste vara `build` (eller `dist`, `site-docs`, `.wrangler`) i repot eller en katalog under systemets temp-katalog, och en overlay-katalog måste ligga under arbetskatalogen, repot eller temp-katalogen. Verktyget tömmer hela utdatakatalogen innan det skriver: allt som ligger där raderas, så lägg inga egna filer i den. Katalogerna på vägen dit måste ägas av dig och får inte vara skrivbara för andra (`chmod go-w`); en katalog som verktyget skapar själv är privat.

```sh
(cd build && npx wrangler d1 migrations apply DB --local && npx wrangler dev)
```
