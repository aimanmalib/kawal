# syntax=docker/dockerfile:1.7
# Kawal: one image with the API, the built web app and a pinned anvil for the preview forks.
# Built from a clean `git archive` of HEAD (deploy/deploy.sh); no secrets are baked in, they arrive as
# environment at run time.

ARG NODE_IMAGE=node:22-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee

# anvil 1.8.7 from the official Foundry release, checked against its SHA-256 before use.
FROM ${NODE_IMAGE} AS anvil
ARG FOUNDRY_VERSION=v1.8.7
ARG FOUNDRY_SHA256=ba470eb718e779e4b0e3f1520b5284231b1bf98e9a39de07fb8f77ed70525bcf
ADD --checksum=sha256:${FOUNDRY_SHA256} \
  https://github.com/foundry-rs/foundry/releases/download/${FOUNDRY_VERSION}/foundry_${FOUNDRY_VERSION}_linux_amd64.tar.gz /tmp/foundry.tgz
RUN tar -xzf /tmp/foundry.tgz -C /usr/local/bin anvil && /usr/local/bin/anvil --version

FROM ${NODE_IMAGE} AS build
ENV CI=1
ARG PNPM_VERSION=12.9.1
RUN npm install -g --no-fund --no-audit pnpm@${PNPM_VERSION}
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/sdk/package.json packages/sdk/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @kawal/api... --filter @kawal/web... --filter kawal-sdk...
COPY tsconfig.base.json LICENSE llms.txt ./
COPY config config
COPY apps apps
COPY packages packages
COPY examples/preview-before-sign.ts examples/
COPY docs/MEASURED.md docs/deck.pdf docs/
# The pitch deck source and the screenshots its slides show (/pitch renders the same slides as docs/deck.pdf).
COPY deck/kandungan.json deck/kandungan.ms.json deck/
# Slide pictures /pitch shows (apps/web/src/lib/deck.ts bundles deck/img/*.png).
COPY deck/img deck/img
COPY docs/hantar/img/0*.png docs/hantar/img/
COPY docs/guide docs/guide
COPY contracts/src/KawalRouter.sol contracts/src/
RUN pnpm --filter @kawal/web build && pnpm --filter @kawal/api build
# The SDK tarball the site serves at /sdk/kawal-sdk-<version>.tgz.
RUN pnpm --filter kawal-sdk run pack:site /src/apps/web/dist/sdk
# The Kawal Guard browser extension the site serves at /guard/kawal-guard-<version>.zip.
RUN pnpm --filter kawal-sdk run pack:guard /src/apps/web/dist/guard
# Runtime dependencies of the API only.
RUN rm -rf node_modules apps/*/node_modules \
  && pnpm install --frozen-lockfile --ignore-scripts --prod --filter @kawal/api...

FROM ${NODE_IMAGE}
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 \
  KAWAL_CONFIG_DIR=/app/config KAWAL_WEB_DIR=/app/web KAWAL_ANVIL_BIN=/usr/local/bin/anvil KAWAL_DATA_DIR=/data
# anvil (Rust, rustls) reads the system CA store to reach the RPC over https; the slim image has none.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=anvil /usr/local/bin/anvil /usr/local/bin/anvil
WORKDIR /app
COPY --from=build /src/node_modules node_modules
COPY --from=build /src/apps/api/node_modules apps/api/node_modules
COPY --from=build /src/apps/api/package.json apps/api/package.json
COPY --from=build /src/apps/api/dist apps/api/dist
COPY --from=build /src/apps/web/dist web
# The demo video, served at /demo.mp4 (byte ranges, so Safari can play it).
COPY docs/hantar/video/kawal-demo.mp4 web/demo.mp4
COPY --from=build /src/config config
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
# A check every two minutes keeps its CPU low; during the start period it runs every two seconds, so a deploy sees the
# container healthy within seconds. http.get starts faster than fetch, which loads its own HTTP client on each check.
HEALTHCHECK --interval=120s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:8080/healthz',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node", "apps/api/dist/server.js"]
