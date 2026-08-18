FROM node:20-slim
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund && npm install tsx --no-audit --no-fund
COPY src ./src
COPY tsconfig.json ./
ENV PORT=4040 COSTWIRE_DB=/data/costwire.db
VOLUME /data
EXPOSE 4040
CMD ["npx", "tsx", "src/index.ts"]
