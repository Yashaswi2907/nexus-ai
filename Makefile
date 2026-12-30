COMPOSE = docker compose --env-file .env -f infrastructure/docker-compose.yml
VENV = . backend/.venv/bin/activate &&

.PHONY: help env up down logs seed setup dev api web migrate benchmark test test-backend test-frontend e2e lint

help: ## Show this list
	@grep -E '^[a-z0-9-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

env: ## Create .env with generated secrets
	bash scripts/setup.sh --env-only

# --- everything in Docker ---
up: env ## Build and start the whole stack in Docker
	$(COMPOSE) up -d --build --wait
	@echo "Open http://localhost:3000"

down: ## Stop the Docker stack, keeping its data
	$(COMPOSE) down

logs: ## Follow the backend and frontend logs
	$(COMPOSE) logs -f backend frontend

seed: ## Load the demo organization into the Docker stack
	$(COMPOSE) exec backend python /srv/scripts/seed_data.py

# --- local development ---
setup: ## Install everything for local development
	bash scripts/setup.sh

dev: ## Run the API and the web app with reload (Ctrl+C stops both)
	@trap 'kill 0' INT TERM EXIT; $(MAKE) api & $(MAKE) web & wait

api: ## Run only the API
	$(VENV) cd backend && uvicorn app.main:app --reload --port 8000

web: ## Run only the web app
	cd frontend && npm run dev

migrate: ## Apply database migrations
	$(VENV) cd backend && alembic upgrade head

benchmark: ## Compare the search strategies on the demo library
	$(VENV) python scripts/benchmark.py --answers

# --- checks ---
test: test-backend test-frontend ## Run backend and frontend tests

test-backend: ## Needs a PostgreSQL database named nexus_test (created on first run)
	-@$(COMPOSE) exec -T postgres createdb -U nexus nexus_test 2>/dev/null
	$(VENV) cd backend && TEST_DATABASE_URL="$$(grep '^DATABASE_URL=' ../.env | cut -d= -f2-)_test" python -m pytest -q

test-frontend: ## Type check and component tests
	cd frontend && npm run typecheck && npm test

e2e: ## Browser tests against a running stack
	cd frontend && npx playwright install chromium && npm run e2e

lint: ## Lint the backend and scripts
	$(VENV) ruff check --config backend/pyproject.toml backend scripts
