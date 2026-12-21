FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY public ./public
COPY scripts/expert-rooms.mjs ./scripts/expert-rooms.mjs
ENV PORT=8080 PARLEY_DB=/data/parley.db TRUST_PROXY=1
# Fly volumes are mounted root-owned, so the process runs as root inside the isolated VM.
RUN mkdir -p /data
EXPOSE 8080
CMD ["node", "src/server.js"]
