FROM node:20-alpine

WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev

WORKDIR /app
COPY . .

# Ensure runtime data folders exist inside the image.
RUN mkdir -p /app/backend/data/forms /app/backend/data/sessions

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "backend/server.js"]
