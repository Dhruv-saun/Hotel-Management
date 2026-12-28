# Multi-stage production Dockerfile for Hotel Table Manager
# Builds the React frontend and serves it together with the Express + Socket.IO API on one port.

# Stage 1: Build frontend static bundle
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
# Leave VITE_API_URL empty so the built app calls same-origin /api and /socket.io
ENV VITE_API_URL=""
RUN npm run build

# Stage 2: Production backend + static frontend
FROM node:22-alpine AS production
WORKDIR /app/backend
ENV NODE_ENV=production

COPY backend/package*.json ./
RUN npm ci --omit=dev

COPY backend/src ./src
COPY --from=frontend-builder /app/frontend/dist ./public

EXPOSE 4000
CMD ["node", "src/server.js"]
