FROM node:20-slim

WORKDIR /app

# Copy manifests first for better layer caching.
COPY package.json ./
COPY backend/package.json backend/package-lock.json ./backend/

RUN npm install --prefix backend --omit=dev

# Copy the rest of the app.
COPY backend ./backend
COPY frontend ./frontend

EXPOSE 5000

CMD ["npm", "start", "--prefix", "backend"]