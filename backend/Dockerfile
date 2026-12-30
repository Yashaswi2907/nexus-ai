# Build context is the repository root, so the seed script and demo files are included.
FROM python:3.13-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HF_HOME=/models STORAGE_DIR=/data/uploads TOKENIZERS_PARALLELISM=false HF_HUB_DISABLE_TELEMETRY=1

WORKDIR /srv/backend
RUN useradd --create-home --uid 10001 nexus && mkdir -p /models /data/uploads && chown -R nexus /models /data

COPY backend/pyproject.toml backend/constraints.txt ./
# The CPU build of torch is about ten times smaller than the default CUDA build.
RUN pip install torch -c constraints.txt --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple
RUN mkdir app && touch app/__init__.py && pip install ".[ml]" -c constraints.txt && pip uninstall -y nexus-ai-backend && rm -rf app build

COPY backend/ ./
COPY scripts/ /srv/scripts/
COPY demo-data/ /srv/demo-data/

USER nexus
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/health/ready', timeout=4)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "20"]
