#!/usr/bin/env bash
# Prepare a local development environment. Safe to run again.
#   scripts/setup.sh              everything
#   scripts/setup.sh --env-only   only create .env with generated secrets
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n== %s\n' "$1"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing: $1. $2" >&2; exit 1; }; }

PYTHON=""
for candidate in python3.13 python3.12 python3.11 python3; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 11))'; then PYTHON="$candidate"; break; fi
done
[ -n "$PYTHON" ] || { echo "Python 3.11 or newer is required." >&2; exit 1; }

if [ -f .env ]; then
  say ".env already exists, leaving it unchanged"
else
  say "Creating .env with new secrets"
  "$PYTHON" - <<'PY'
import pathlib, secrets
text = pathlib.Path(".env.example").read_text()
password = secrets.token_hex(16)
text = text.replace("JWT_SECRET=change-me-in-production-this-is-not-a-secret", "JWT_SECRET=" + secrets.token_urlsafe(48))
text = text.replace("POSTGRES_PASSWORD=change-me", "POSTGRES_PASSWORD=" + password).replace("nexus:change-me@", f"nexus:{password}@")
path = pathlib.Path(".env")
path.write_text(text)
path.chmod(0o600)
PY
fi
[ "${1:-}" = "--env-only" ] && exit 0

need docker "Install Docker Desktop or Docker Engine: https://docs.docker.com/get-docker/"
need node "Install Node.js 22: https://nodejs.org"

say "Starting PostgreSQL, Qdrant and Redis"
docker compose --env-file .env -f infrastructure/docker-compose.yml up -d --wait postgres qdrant redis

say "Installing the backend"
[ -d backend/.venv ] || "$PYTHON" -m venv backend/.venv
# shellcheck disable=SC1091
. backend/.venv/bin/activate
pip install -q --upgrade pip
# On Linux the default torch package bundles CUDA, so take the much smaller CPU build unless a GPU is requested.
if [ "$(uname -s)" = "Linux" ] && ! grep -q '^MODEL_DEVICE=cuda' .env; then
  pip install -q torch -c backend/constraints.txt --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple
fi
pip install -q -e "backend[ml,dev]" -c backend/constraints.txt

say "Creating the database tables"
(cd backend && alembic upgrade head)

say "Downloading the search models (about 180 MB, once)"
python scripts/download_models.py

say "Loading the demo organization"
python scripts/seed_data.py

say "Installing the frontend"
(cd frontend && npm ci --no-fund --no-audit)

say "Done"
if command -v ollama >/dev/null 2>&1; then echo "Language model:  ollama pull $(grep '^LLM_MODEL=' .env | cut -d= -f2)"; else echo "Install Ollama for written answers: https://ollama.com/download (without it, answers quote the documents)"; fi
echo "Start the app:   make dev"
