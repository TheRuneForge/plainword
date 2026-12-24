# Self-hosted copy: the Worker runs in wrangler's local runtime and keeps its
# data in /data. No Cloudflare account is needed.
# The latest Ubuntu LTS (26.04) by digest; Dependabot moves the digest. Node and npm come
# from Ubuntu APT without manual version pins. Ubuntu's Node.js uses system libbrotli1,
# so install that distro library explicitly to receive Ubuntu's security updates.
FROM ubuntu:latest@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd
# The Workers runtime refuses to start without the system CA certificates.
# apt-get upgrade applies the maintenance and security fixes Ubuntu has published
# since the base image digest was built.
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends ca-certificates libbrotli1 nodejs npm && rm -rf /var/lib/apt/lists/*
# Basimagens tjänstehanterare pebble används inte, och dess inbyggda Go-bibliotek
# har kända sårbarheter.
RUN rm -f /usr/bin/pebble
WORKDIR /opt/app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN mkdir -p /data && chown ubuntu:ubuntu /data /srv
USER 1000:1000
VOLUME /data
EXPOSE 8787
# Node asks the app (the image has no curl); the script reads the port the entrypoint wrote
# and probes /.
# The start period covers the D1 migrations and wrangler's first start.
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "docker/healthcheck.mjs"]
ENTRYPOINT ["sh", "docker/entrypoint.sh"]
