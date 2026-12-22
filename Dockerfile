FROM node:20-alpine
WORKDIR /app
COPY package.json server.js ./
COPY public ./public
COPY config ./config
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV NODE_ENV=production PORT=3000 DATA_DIR=/app/data
EXPOSE 3000
CMD ["node", "server.js"]
