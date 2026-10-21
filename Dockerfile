# --- Stage 1: build the Mini App ---
FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- Stage 2: API + bot ---
FROM python:3.13-slim
WORKDIR /app

RUN useradd -m -u 1000 botuser && chown -R botuser:botuser /app

COPY src/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY src/ /app/
COPY --from=web /web/dist /app/web_dist
ENV WEB_DIST=/app/web_dist

RUN mkdir -p /app/logs && chown -R botuser:botuser /app/logs

USER botuser
EXPOSE 8000
CMD ["python", "main.py"]
