# Develop

```sh
npm ci
npm test
```

To try it locally without Docker, copy the example values file, fill in `.cloudflare.env`, then render a copy and start it. The values file is ignored by Git.

```sh
cp cloudflare.example.env .cloudflare.env
# Fill in .cloudflare.env with your local values. For a local Turnstile widget,
# set TURNSTILE_SITE_KEY to its site key and TURNSTILE_HOSTNAMES=localhost.
node tools/render.mjs .cloudflare.env build
```

Create a Turnstile widget in Cloudflare with `localhost` as an allowed hostname. Put its secret in `build/.dev.vars` alongside a generated admin token. Wrangler reads that file automatically. The app checks both the Turnstile action and hostname, so use a real widget configured for `localhost`, not Turnstile's generic test keys.

```sh
(umask 077; printf 'ADMIN_TOKEN=%s\n' "$(openssl rand -hex 32)" > build/.dev.vars)
printf 'TURNSTILE_SECRET=%s\n' 'your-local-widget-secret' >> build/.dev.vars
chmod 600 build/.dev.vars
```

The output directory must be `build` (or `dist`, `site-docs`, `.wrangler`) in the repository or a directory below the system temp directory, and an overlay directory must be below the working directory, the repository or the temp directory. The tool empties the whole output directory before it writes: everything in it is deleted, so keep none of your own files there. The directories on the way to it must belong to you and must not be writable by others (`chmod go-w`); a directory the tool creates itself is private.

```sh
(cd build && npx wrangler d1 migrations apply DB --local && npx wrangler dev)
```
