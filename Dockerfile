FROM python:3.12-slim-bookworm AS backend
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt backend/requirements.txt
RUN python -m pip install --no-cache-dir -r backend/requirements.txt
COPY backend backend
COPY database database
CMD ["sh", "-c", "python -m database.init_demo --seed && exec python -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000"]

FROM node:24-bookworm-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src ./src
COPY data/demo_answers.json /app/data/demo_answers.json
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--strictPort"]
