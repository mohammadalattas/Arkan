FROM node:22-slim

WORKDIR /app

ENV NODE_ENV=production
ENV WS_ONLY=true

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY server.ts ./

EXPOSE 8080

CMD ["node", "server.ts"]
