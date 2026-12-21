# NEFRUS AI — сервер для хостинга (Node.js 20+, без внешних зависимостей)
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY server.js ./
COPY public ./public
EXPOSE 3000
USER node
CMD ["node", "server.js"]
