FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV TZ=Asia/Shanghai

COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js store.js ./
COPY lib ./lib
COPY public ./public

ENV PORT=5273
EXPOSE 5273

# 数据目录务必挂载持久卷，否则容器重建会丢数据
VOLUME ["/app/data"]

CMD ["node", "server.js"]
