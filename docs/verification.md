# Verification record

What was run for version 1.0.0 on 31 December 2026, on Linux with 2 CPU cores, Python 3.13 and Node.js 22. The build environment had no access to Hugging Face, Ollama's registry or Docker Hub, which decided what could be tested.

## Ran and passed

| Check | Result |
|---|---|
| Backend tests, against PostgreSQL 16 | 95 passed |
| Migrations: apply, compare with models, undo, apply again | passed |
| Frontend type check and component tests | 16 passed |
| Production frontend build | passed |
| Browser tests against the running app: register, create an organization, upload PDFs, index, ask, inspect the source, follow up, rate, compare, search, invite, delete, cross-organization access refused, no-WebGL fallback | 3 passed |
| Seeding and ingestion of all ten demo documents (PDF, DOCX, XLSX, CSV) | passed |
| Retrieval and benchmark with the real embedding and reranking models. The weights came from Apache-licensed npm packages, because Hugging Face was blocked. They were converted to PyTorch, with outputs equal to the packaged ONNX to about 1e-6, and were not compared with the Hugging Face files | see [evaluation.md](evaluation.md) |
| Every page viewed at 1440 px and 390 px | no overflow or script errors |
| `docker compose config`, shell and workflow syntax | valid |

## Tested with a stand-in

| Part | How | What remains |
|---|---|---|
| Ollama | A scripted server speaking its streaming protocol: good answers, wrong numbers, persistent hallucinations, malformed JSON, refusal to answer, a crash mid-answer | **No real language model was run.** Prompt quality, speed and memory use with `llama3.2:3b` are unknown. Run an evaluation with answers after installing it |
| Qdrant | The official client's embedded engine | Not run against the Qdrant server image |
| RAGAS adapter | Real RAGAS 0.4.4 with the same stand-in | Scores from a real judge |

## Not run

- **Docker images were not built or started.** The Compose file is valid, but the first `make up` is its first real test.
- `scripts/setup.sh` beyond creating `.env`, although its steps were run separately.
- The GitHub Actions workflow.
- Any cloud deployment.
- macOS and Windows.
- Load tests, a screen reader pass, and an independent security review.
