FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY public ./public
ENV PORT=8080 PARLEY_DB=/data/parley.db TRUST_PROXY=1
# Volume Fly dipasang milik root, jadi proses berjalan sebagai root di dalam VM terisolasi.
RUN mkdir -p /data
EXPOSE 8080
CMD ["node", "src/server.js"]
