FROM node:24-slim

WORKDIR /app

# ffmpeg: flash analysis of uploaded video (src/media/flash.mjs). Without it uploads are marked unchecked.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

# LOCAL_PROCESSING=true (default): sharp is installed and WORK_BACKEND=local works.
# LOCAL_PROCESSING=false: a lean image without sharp; use WORK_BACKEND=fleet (start-up refuses local without sharp).
ARG LOCAL_PROCESSING=true
COPY package.json package-lock.json ./
RUN if [ "$LOCAL_PROCESSING" = "true" ]; then npm ci --omit=dev; else npm ci --omit=dev --omit=optional; fi

COPY src/ ./src/
COPY public/ ./public/
COPY openapi/ ./openapi/

RUN mkdir -p /app/data && chown node:node /app/data
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then((r) => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"]

CMD ["node", "src/start.mjs"]
