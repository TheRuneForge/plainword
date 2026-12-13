# Develop

```sh
npm ci
npm test
```

To try it locally without Docker, copy the example values file, fill in `.cloudflare.env`, then render a copy and start it. The values file is ignored by Git.

```sh
cp cloudflare.example.env .cloudflare.env
# Fill in .cloudflare.env with your local values.
node tools/render.mjs .cloudflare.env build
```

The output directory must be `build` (or `dist`, `site-docs`, `.wrangler`) in the repository or a directory below the system temp directory, and an overlay directory must be below the working directory, the repository or the temp directory. The tool empties the whole output directory before it writes: everything in it is deleted, so keep none of your own files there. The directories on the way to it must belong to you and must not be writable by others (`chmod go-w`); a directory the tool creates itself is private.

```sh
(cd build && npx wrangler d1 migrations apply DB --local && npx wrangler dev)
```
