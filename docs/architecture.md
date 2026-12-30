# Architecture

## Components

| Component | Responsibility | If it fails |
|---|---|---|
| Next.js | Interface. Forwards `/api` to the backend, so the browser sees one origin | The API keeps working |
| FastAPI | HTTP, authentication, authorization, streaming | |
| Worker | Ingestion, vector deletion, evaluations. Runs inside the API by default | Uploads wait in the queue |
| PostgreSQL | Every record and permission, page text, full-text index, job queue | Nothing works |
| Qdrant | Vectors, plus organization, document and version IDs | Uploads retry. Search and chat return errors |
| Ollama | Language model | Answers quote the documents instead |
| Redis | Shared rate-limit counters | Counters fall back to memory |

## A question, step by step

1. `POST /api/v1/chat/stream` rebuilds the caller's identity, role and department from the database, checks any selected documents, and saves the question.
2. The graph runs. Each node emits an event when it starts and when it ends. The browser's timeline is a plain list of those events, and there are no timers in it.
3. **Understand** makes a follow-up self-contained and classifies it as a question, comparison, summary or small talk.
4. **Plan** finds documents named in the question, among titles the caller may read, and splits questions with several parts.
5. **Retrieve** runs the pipeline below for each part. Comparisons search each named document separately, so neither crowds out the other. Weak results are dropped. If nothing is left, it widens the query once.
6. **Research** runs for complex questions or evidence from several documents. It reads neighbouring passages and lists findings, agreements and conflicts.
7. **Generate** writes from the evidence with `[S1]` references and streams tokens as a draft.
8. **Verify** checks every sentence (see below), then approves, asks for one rewrite, searches again, or abstains.
9. The answer, citations, verdict and timings are stored. The draft is replaced by the verified text.

Loops are bounded by `MAX_RETRIEVAL_RETRIES` and `MAX_GENERATION_RETRIES` (both 1), with LangGraph's recursion limit as a backstop.

## Retrieval

```
permitted version IDs (PostgreSQL)
        ├─► dense: query embedding ─► Qdrant, filtered by organization and version
        └─► lexical: expanded query ─► tsvector, headings weighted above body text
                      ▼
        Reciprocal Rank Fusion, k = 60:  score(d) = Σ 1 / (k + rank(d))
                      ▼
        load text from PostgreSQL, applying the access rule again
                      ▼
        cross-encoder reads question and passage together ─► top K
```

Strategies are data (`STRATEGIES` in `retrieval/pipeline.py`), so benchmarks run the same code as chat.

## Verification

For each sentence, in order:

1. Cited references must exist. A missing or wrong one is repaired only if one passage clearly contains the sentence.
2. Every number must appear in the cited passage. "Three" and "3" are treated as equal.
3. At least 60% of the content words must appear in the cited passage.
4. With a language model, a second call judges each statement. It can accept a fair paraphrase or reject a loose match, but it can't overrule steps 1 and 2.

Unsupported sentences trigger one rewrite with specific feedback. Whatever still fails is removed and shown to the reader as removed. If nothing survives, the system abstains.

## Rules and models

Every agent has a rule-based path (`agents/rules.py`). It runs when Ollama is unavailable, when the model returns malformed output, and if the model stops partway. This keeps a small local model from breaking the product, and lets tests cover the graph without one.

## Ingestion

`validate ─► extract ─► clean ─► chunk ─► embed ─► index ─► switch current version`

- Chunks never cross a page or section, so a citation names exactly one of each. Table rows repeat their column names, so a row makes sense alone.
- Jobs are claimed with `FOR UPDATE SKIP LOCKED`. Temporary failures retry three times with increasing delays. Problems with the file itself fail at once, with an explanation.
- A new version becomes current only when it's ready. Older versions stay available for comparison.

## Decisions

| Decision | Why | Cost |
|---|---|---|
| Permissions computed in PostgreSQL, sent to Qdrant as a filter | One rule, always current. Changing access needs no re-indexing | The filter grows with the number of documents. Beyond tens of thousands per person, index access groups instead |
| PostgreSQL as the job queue | Durable, transactional with uploads, one less service | Throughput of hundreds, not thousands, of jobs per second |
| One Qdrant collection per embedding model | Vectors from different models can't be mixed | Switching models means re-indexing |
| Access token in memory, refresh token in an HttpOnly cookie | Scripts can't steal a lasting credential | One refresh request per page load |
| Comparison without a language model | Every line is a real sentence, so nothing needs verifying | Reports textual changes, not their significance |

## Data model

```
organizations ─┬─ memberships ── users ── refresh_tokens
               ├─ departments      invitations
               ├─ documents ─┬─ document_versions ─┬─ document_pages
               │             └─ document_permissions └─ document_chunks (tsvector, GIN)
               ├─ conversations ── messages ─┬─ feedback
               ├─ agent_runs ◄───────────────┘
               ├─ evaluation_runs ── evaluation_results
               └─ audit_logs   jobs   request_metrics
```

UUID keys throughout, except the high-volume `request_metrics`. Deleting an organization or document cascades. Deleting a user keeps their documents and audit entries.
