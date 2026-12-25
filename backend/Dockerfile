FROM node:20-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY backend/package.json ./package.json
RUN npm install --omit=dev --no-package-lock
COPY backend/src ./src
EXPOSE 4000
CMD ["node", "src/index.js"]
