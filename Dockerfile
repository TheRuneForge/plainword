# Self-hosted copy: the Worker runs in wrangler's local runtime and keeps its
# data in /data. No Cloudflare account is needed.
# The latest Ubuntu LTS (26.04) by digest; Dependabot moves the digest. Node and npm come from
# the Ubuntu archive, pinned to major.minor: the revisions with Ubuntu's fixes are taken as
# they are published, a new series is not. A new release needs new pins, and the build says so.
FROM ubuntu:latest@sha256:d66b366dac61b575bee2aef07e9c26e8070096fbe84a3d4d3eb0da069b5d76db
# The Workers runtime refuses to start without the system CA certificates.
# apt-get upgrade applies the maintenance and security fixes Ubuntu has published
# since the base image digest was built.
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends ca-certificates 'nodejs=22.22.*' 'npm=9.2.*' && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN mkdir -p /data && chown ubuntu:ubuntu /data /srv
USER ubuntu
VOLUME /data
EXPOSE 8787
# Node asks the app (the image has no curl); the script reads the port the entrypoint wrote
# and probes /.
# The start period covers the D1 migrations and wrangler's first start.
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "docker/healthcheck.mjs"]
ENTRYPOINT ["sh", "docker/entrypoint.sh"]
