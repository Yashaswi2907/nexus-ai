# NEXUS AI

**Enterprise Intelligence Platform.** Turn organizational knowledge into actionable intelligence.

Upload policies, handbooks, reports and spreadsheets, then ask questions in plain language. Every statement in an answer links to the page it came from, is checked against that page before you see it, and is limited to documents you are allowed to read. Everything runs on your own machine. There are no paid APIs and no API keys.

![Landing page](docs/screenshots/landing.webp)

| Answers with sources | Clause-by-clause comparison |
|---|---|
| ![Assistant](docs/screenshots/assistant.webp) | ![Compare](docs/screenshots/compare.webp) |

**Contents:** [Overview](#1-project-overview) · [Architecture](#2-architecture) · [Features](#3-features) · [Stack](#4-technology-stack) · [Prerequisites](#5-prerequisites) · [Installation](#6-installation) · [Configuration](#7-environment-configuration) · [Models](#8-model-installation) · [Database](#9-database-initialization) · [Running](#10-running-the-project) · [Demo accounts](#11-demo-credentials) · [API](#12-api-documentation) · [Testing](#13-testing) · [Troubleshooting](#14-troubleshooting) · [Deployment](#15-deployment) · [Known limits](#known-limits)

## Quick start with Docker

```bash
make up      # creates .env with new secrets, builds and starts everything (first build takes several minutes)
make seed    # loads the demo organization
ollama pull llama3.2:3b   # optional but recommended, runs on your machine, outside Docker
```

Open <http://localhost:3000> and sign in as `admin@nexus.example` with `NexusDemo!2026`.

## 1. Project overview

Answers in most organizations already exist, spread over files nobody can find. NEXUS AI makes them searchable and answerable, and is built around three commitments:

1. **Evidence first.** An answer is only as good as its source, so sources are attached, inspectable and verified. When the documents don't cover a question, it says so.
2. **Permissions before retrieval.** What you may read is worked out before anything is searched, not filtered afterwards.
3. **Honest measurement.** Analytics, monitoring and benchmarks show what was measured. Nothing is filled in for looks, and empty states say how to get data.

## 2. Architecture

```
Browser ── Next.js (3000) ── /api ──► FastAPI (8000) ──► LangGraph agents ──► Ollama (host, 11434)
                                        │      │
                                        │      └─ embeddings + reranker (in process, CPU)
                                        ├─► PostgreSQL   records, permissions, full-text search, job queue
                                        ├─► Qdrant       vectors only, always rebuildable
                                        └─► Redis        rate limits (optional)
```

```
understand ─► plan ─► retrieve ─► research ─► generate ─► verify ─► answer
                         ▲  └─ nothing found: widen once    │  │
                         └────── evidence missing ──────────┘  └─ unsupported: rewrite once
```

Details and design decisions: [docs/architecture.md](docs/architecture.md).

## 3. Features

- **Assistant.** Streaming answers, live agent steps, expandable citations, follow-up questions, limits by document, feedback, copy and export.
- **Retrieval.** Vector search, PostgreSQL full-text search, Reciprocal Rank Fusion, cross-encoder reranking, query rewriting and expansion, decomposition, context compression, metadata filters.
- **Five agents.** Query Planner, Retriever, Researcher, Answer Generator and Verification Agent share one typed LangGraph state, with bounded retries and full traces.
- **Documents.** PDF, DOCX, TXT, CSV and XLSX. Drag and drop, multiple files, progress, versions, duplicate detection, preview, re-indexing, audience and individual access.
- **Comparison.** Common, changed, added and removed clauses for two to four documents or versions, with page links.
- **Administration.** People, invitations, roles, departments, document access, audit log with CSV export, monitoring, model choice.
- **Evaluation.** Recall@K, Precision@K, MRR, faithfulness, relevancy, citation accuracy, latency, tokens and estimated cost, compared across three strategies. Optional RAGAS.
- **Works without a language model.** If Ollama isn't running, answers quote the relevant sentences directly, with the same citations and checks. The interface says when this is happening.

## 4. Technology stack

| Part | Technology |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4, Radix UI, Motion, Three.js, React Three Fiber, Drei, Recharts, Zustand, TanStack Query |
| Backend | Python 3.11+, FastAPI, Pydantic, SQLAlchemy 2 (async), Alembic, LangGraph |
| AI | Ollama, `all-MiniLM-L6-v2` embeddings, `ms-marco-MiniLM-L-6-v2` cross-encoder, optional RAGAS |
| Data | PostgreSQL 16, Qdrant, Redis |
| Operations | Docker Compose, GitHub Actions, OpenTelemetry |

The interface components follow the shadcn/ui approach (Radix primitives, styles owned by the project) in one file, `frontend/src/components/ui.tsx`. GSAP isn't used, because Motion and CSS covered everything.

## 5. Prerequisites

| | For Docker | For local development |
|---|---|---|
| Docker with Compose v2 | yes | yes (databases) |
| Python 3.11 or newer | yes (creates `.env`) | yes |
| Node.js 22 | no | yes |
| [Ollama](https://ollama.com/download) | recommended | recommended |

Plan for 8 GB of memory with the default 3B model and about 6 GB of disk. `make` is preinstalled on macOS and Linux. On Windows use WSL 2.

## 6. Installation

**Docker:** see [Quick start](#quick-start-with-docker).

**Local development:**

```bash
make setup    # .env, databases in Docker, Python and Node packages, search models, tables, demo data
make dev      # API on 8000 and web app on 3000, both with reload
```

`make setup` runs `scripts/setup.sh`, which is safe to run again. The equivalent by hand:

```bash
scripts/setup.sh --env-only
docker compose --env-file .env -f infrastructure/docker-compose.yml up -d --wait postgres qdrant redis

python3 -m venv backend/.venv && . backend/.venv/bin/activate
pip install torch -c backend/constraints.txt --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple   # Linux only
pip install -e "backend[ml,dev]" -c backend/constraints.txt
(cd backend && alembic upgrade head)
python scripts/download_models.py
python scripts/seed_data.py

(cd frontend && npm ci)
```

## 7. Environment configuration

`.env.example` documents every common setting. The ones people change most:

| Variable | Default | Purpose |
|---|---|---|
| `JWT_SECRET` | generated | Signs access tokens. Production refuses the example value |
| `POSTGRES_PASSWORD` | generated | Database password |
| `LLM_MODEL` | `llama3.2:3b` | Default Ollama model. Admins can switch in the app |
| `LLM_FALLBACK` | `extractive` | `extractive` quotes documents when Ollama is down, `error` refuses |
| `EMBEDDING_MODEL`, `RERANKER_MODEL` | MiniLM | Any Sentence Transformers model name or local folder |
| `MODEL_DEVICE` | `cpu` | `cuda` or `mps` for faster search |
| `COOKIE_SECURE` | `false` | Set to `true` behind HTTPS |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | empty | Sends traces to a collector |

All settings, including retrieval limits and retries, are in `backend/app/core/config.py`, and each can be set as an environment variable.

## 8. Model installation

**Language model** (written answers):

```bash
ollama pull llama3.2:3b     # about 2 GB, good default for 8 GB laptops
ollama pull llama3.2:1b     # smaller and faster, weaker answers
ollama pull qwen2.5:7b      # better answers, needs 16 GB
```

Choose between installed models under **Administration > AI configuration**. On Linux, Docker can reach Ollama only if it listens beyond localhost: `OLLAMA_HOST=0.0.0.0 ollama serve`. Use a firewall if the machine is on a shared network.

**Search models** (about 180 MB) download on first use, or ahead of time with `python scripts/download_models.py`. After that they work offline.

## 9. Database initialization

Docker applies migrations on start. Locally:

```bash
make migrate                               # create or update tables
python scripts/seed_data.py                # add the demo organization, keeping existing data
python scripts/seed_data.py --reset        # rebuild the demo organization only
cd backend && alembic revision --autogenerate -m "describe the change"
```

The seed script sends ten synthetic documents through the real ingestion pipeline and lets the agents answer a sample conversation. Meridian Works is fictional, and every demo file says so.

## 10. Running the project

| | Command | Address |
|---|---|---|
| Everything in Docker | `make up`, `make logs`, `make down` | <http://localhost:3000> |
| Development | `make dev`, or `make api` and `make web` | <http://localhost:3000> |
| Separate worker | set `RUN_WORKER_IN_API=false`, then `python -m app.ingestion.worker` in `backend/` | |
| Traces | `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318` and `--profile tracing` | <http://localhost:16686> |

## 11. Demo credentials

Password for all: `NexusDemo!2026`. Set `DEMO_PASSWORD` before seeding to change it. The script refuses to use the published password when `ENVIRONMENT=production`.

| Email | Role | Try |
|---|---|---|
| `admin@nexus.example` | Organization admin | Evaluations, monitoring, document access |
| `manager@nexus.example` | Manager, Engineering | "How do I deploy a service to production?" |
| `employee@nexus.example` | Employee, People Operations | The same question. The handbook is limited to Engineering, so it's declined |
| `superadmin@nexus.example` | Platform super admin | Platform console. No access to any organization's content |

Good first questions for the admin: "How long are security audit logs kept?" (two documents disagree), "Compare the 2024 and 2026 remote work policies", "What is the policy on pets?" (not covered, so it's declined).

## 12. API documentation

Interactive reference: <http://localhost:8000/api/docs>. Overview with examples: [docs/api.md](docs/api.md).

## 13. Testing

```bash
make test            # backend and frontend
make test-backend    # real PostgreSQL, in-process Qdrant, scripted Ollama stand-in, no model downloads
make test-frontend   # type check and component tests
make e2e             # browser tests against a running stack
make benchmark       # compare search strategies on the demo library
```

What was and wasn't run for this release is listed in [docs/verification.md](docs/verification.md).

## 14. Troubleshooting

| Problem | Fix |
|---|---|
| Answers say "Quoted directly, no language model running" | Start Ollama and pull the model. **AI configuration** shows its status. On Linux with Docker, also see [section 8](#8-model-installation) |
| Answers time out | Use a smaller model, lower "Passages per question", or raise `LLM_TIMEOUT_SECONDS` |
| `JWT_SECRET: Copy .env.example to .env first` | Run `make env` |
| `password authentication failed for user "nexus"` | The database volume was created with another password. Restore it in `.env`, or delete the data with `docker compose --env-file .env -f infrastructure/docker-compose.yml down -v` |
| A port is already in use | Set `POSTGRES_PORT`, `QDRANT_PORT`, `REDIS_PORT`, `BACKEND_PORT` or `FRONTEND_PORT` in `.env`, and update the local addresses to match |
| A document stays on "Waiting" | The worker isn't running. Check **Monitoring** and the backend log |
| "No text could be extracted" | The PDF is a scan. Run it through OCR first |
| Search models can't be downloaded | They come from huggingface.co. On a restricted network, copy them over and set `EMBEDDING_MODEL` and `RERANKER_MODEL` to the folders |
| Changed the embedding model and search is empty | Vectors are kept per model. Re-index from **Document access** |
| No 3D on the landing page | Expected with reduced motion, data saver, little memory or no WebGL 2. A still image is shown |

## 15. Deployment

Docker Compose is the tested design for a single server, behind a reverse proxy that provides HTTPS. Set `ENVIRONMENT=production`, `COOKIE_SECURE=true`, your `CORS_ORIGINS`, and back up the `postgres` and `uploads` volumes. Qdrant can always be rebuilt by re-indexing.

[docs/deployment.md](docs/deployment.md) covers that and an outline for Google Cloud Run. **Nothing has been deployed to a cloud provider**, and that route needs a billing account.

## Known limits

- **Small models make mistakes.** Verification catches wrong numbers, missing sources and unsupported statements, but a rephrased sentence that reverses the meaning can pass, especially with a 1B to 3B model. Read the source for decisions that matter.
- **Quote mode is literal.** Without Ollama, answers can be off target when no single sentence answers the question.
- **No OCR.** Scanned PDFs are rejected with an explanation.
- **English.** Full-text search and the rule-based planner are configured for English.
- **Word page numbers are approximate.** They follow saved page breaks, since DOCX has no fixed pages.
- **No email.** Invitations are links that an admin shares. There is no self-service password reset, and Google sign-in isn't included.
- **Local file storage.** Running several API replicas needs a shared volume.

## Project layout

```
backend/app/     api/v1  core  db  schemas  services  ingestion  retrieval  agents  evaluation  observability
backend/tests/   unit, integration and security tests
frontend/src/    app  components  lib  services  stores  types
frontend/tests/  component tests         frontend/e2e/  browser tests
scripts/         setup, seed, benchmark, model download, demo document generator
demo-data/       ten synthetic documents
infrastructure/  docker-compose.yml
docs/            architecture, api, security, evaluation, deployment, verification
```
