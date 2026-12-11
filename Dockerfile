FROM node:20-bookworm-slim AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
# Bake DocViewer UI into the production frontend build
ARG VITE_DOCVIEWER_ANNOTATIONS=true
ENV VITE_DOCVIEWER_ANNOTATIONS=$VITE_DOCVIEWER_ANNOTATIONS
RUN cd frontend && npm ci && npm run build

FROM node:20-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# LibreOffice for DocViewer Office→PDF conversion under concurrent annotate load
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    libreoffice-writer \
    libreoffice-calc \
    libreoffice-impress \
    fonts-dejavu-core \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV DOCVIEWER_ANNOTATIONS_ENABLED=true
ENV DOCVIEWER_LIBREOFFICE_PATH=/usr/bin/soffice
ENV DOCVIEWER_CONVERT_CONCURRENCY=2

RUN addgroup --gid 1001 nodejs \
  && adduser --uid 1001 --gid 1001 --disabled-password --gecos "" nodejs
COPY --from=base --chown=nodejs:nodejs /app /app
USER nodejs
EXPOSE 5000
CMD ["node", "server.js"]
