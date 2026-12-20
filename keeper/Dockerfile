# Tremor keeper: runs races on every track around the clock.
# Secrets come from env: KEEPER_KEY (keypair JSON), BOT_KEYS (bot keypairs JSON).
FROM node:22-slim
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY client ./client
COPY keeper/index.ts ./keeper/index.ts
ENV NODE_ENV=production
CMD ["npx", "tsx", "keeper/index.ts", "--bots", "3"]
