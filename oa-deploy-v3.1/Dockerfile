FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV TZ=Asia/Shanghai

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --chown=node:node server.js store.js ./
COPY --chown=node:node lib ./lib
COPY --chown=node:node public ./public
RUN mkdir -p /app/data/files && chown -R node:node /app/data

USER node
EXPOSE 5273
CMD ["node", "server.js"]
