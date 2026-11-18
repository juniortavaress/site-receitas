# --- build the React app
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- Flask API + static frontend in one image
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 DATA_DIR=/data TRUST_PROXY=1 STATIC_DIR=/app/static PORT=8000
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=web /web/dist /app/static
VOLUME /data
EXPOSE 8000
# Few workers + threads: SQLite in WAL mode handles this load easily and memory stays low.
CMD ["sh", "-c", "exec gunicorn wsgi:app -b 0.0.0.0:${PORT} --workers 2 --threads 4 --access-logfile -"]
