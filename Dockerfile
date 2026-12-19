# SPDX-License-Identifier: AGPL-3.0-or-later
# specdesk server image (D-118): serves the app directory mounted or copied to /app.
FROM node:22-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /src
COPY . .
# Optional build secret `ca`: an extra CA bundle for builds behind a TLS proxy.
RUN --mount=type=secret,id=ca,required=false \
  export NODE_EXTRA_CA_CERTS=/run/secrets/ca \
  && pnpm install --frozen-lockfile \
  && pnpm -s build \
  && pnpm -s --filter @specdesk/ui build:app \
  && pnpm --filter @specdesk/cli deploy --legacy --prod /out \
  && node scripts/sbom.mjs /out/sbom.cdx.json \
  && cd /out/node_modules/.pnpm \
  && find . -path '*@specdesk*' \( -name '*.test.*' -o -name '*.map' \) -delete \
  && find dejavu-fonts-ttf@*/node_modules/dejavu-fonts-ttf/ttf -type f \
    ! -name DejaVuSans.ttf ! -name DejaVuSans-Bold.ttf -delete

FROM node:22-alpine
# Kept equal to packages/*/package.json by packages/cli/src/release.test.ts.
ARG VERSION=0.2.0
# Set by the release workflow (faz-14/05): the commit and the repository URL.
ARG REVISION=unknown
ARG SOURCE=
LABEL org.opencontainers.image.title="specdesk" \
  org.opencontainers.image.version="${VERSION}" \
  org.opencontainers.image.revision="${REVISION}" \
  org.opencontainers.image.source="${SOURCE}" \
  org.opencontainers.image.licenses="AGPL-3.0-or-later"
# The production dependencies as CycloneDX: /opt/specdesk/sbom.cdx.json.
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 FILES_DIR=/data/files
WORKDIR /opt/specdesk
COPY --from=build /out ./
# Standard app packages (D-127), found by name through SPECDESK_PACKAGES.
COPY --from=build /src/packages-apps ./packages-apps
ENV SPECDESK_PACKAGES=/opt/specdesk/packages-apps
RUN mkdir -p /app /data/files /backups && chown -R node:node /data /backups
USER node
VOLUME ["/data"]
EXPOSE 8080
ENTRYPOINT ["node", "/opt/specdesk/bin/specdesk.js"]
CMD ["serve", "/app", "--migrate"]
