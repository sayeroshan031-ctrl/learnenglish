FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
# Persist this directory (users, payments, price) with a volume: -v zabanyar-data:/app/data
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV DATA_FILE=/app/data/db.json
EXPOSE 3000
CMD ["node", "src/index.js"]
