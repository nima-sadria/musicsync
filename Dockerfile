FROM cloudflare/cloudflared:latest AS tunnel
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src ./src
COPY server ./server
COPY index.html vite.config.ts tsconfig.json ./
COPY public ./public
RUN npm run build && npm prune --omit=dev
FROM node:24-bookworm-slim
RUN npm install -g --no-audit --no-fund @openai/codex@0.174.0 && codex --version
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssh-client ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=tunnel /usr/local/bin/cloudflared /usr/local/bin/cloudflared
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY src/core.ts ./src/core.ts
COPY server ./server
RUN mkdir /data && chown node:node /data
RUN node -e "require('node:fs').writeFileSync('/app/roots.pem',require('node:tls').rootCertificates.join('\\n'))"
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=5 CMD ["node","-e","fetch('http://127.0.0.1:8080/manifest.webmanifest').then(async r=>{if(!r.ok||(await r.json()).short_name!=='MusicSync')process.exit(1)})"]
USER node
ENV MUSICSYNC_CODEX_HOME=/data/assistant-login
ENV SSL_CERT_FILE=/app/roots.pem DOCKER=1 DATA_DIR=/data
EXPOSE 8080
CMD ["node","--experimental-transform-types","server/index.ts"]
