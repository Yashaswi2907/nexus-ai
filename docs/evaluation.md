# Evaluation

Run it from **Administration > Evaluations**, or with `python scripts/benchmark.py --answers`. Runs are stored with their configuration and can be exported as CSV.

## Recorded result

Demo library, 24 questions, K=5, `all-MiniLM-L6-v2` and `ms-marco-MiniLM-L-6-v2`, answers in quote mode (no language model). Recorded 31 December 2026.

| Metric | Vector only | Hybrid | Hybrid + RRF + reranking |
|---|---|---|---|
| Recall@5 | 0.955 | 0.955 | 1.000 |
| Precision@5 | 0.227 | 0.227 | 0.236 |
| MRR | 0.848 | 0.902 | 0.920 |
| Faithfulness | 1.000 | 1.000 | 1.000 |
| Answer relevancy | 0.629 | 0.594 | 0.654 |
| Citation accuracy | 0.905 | 0.850 | 0.875 |
| Right to answer or decline | 0.917 | 0.833 | 0.917 |
| Retrieval time, 2 CPU cores | 24 ms | 30 ms | 518 ms |

How to read this:

- **The set is small and was written for this library.** One question moves a score by about 0.04. It shows that the pipeline works and lets you compare changes, not how it will do on your documents.
- **The relevance thresholds were chosen while looking at these questions**, so "right to answer or decline" is optimistic. A held-out set would be fairer.
- **Reranking helps most with ordering and with facts the others miss, and costs the most time.** It isn't better on every measure: citation accuracy was highest with vector search alone.
- **Precision@5 is low by design.** Most questions have one relevant passage, so the best possible score is close to 0.2.
- **Faithfulness is 1.0 because quote mode copies sentences.** It becomes informative with a language model.
- The remaining misses are everyday wording far from the document's ("Do I need a doctor's note?" for "medical certificate").

## Metrics

| Metric | Definition | Where |
|---|---|---|
| Recall@K | Expected facts present in the top K, divided by expected facts | `metrics.recall_at_k` |
| Precision@K | Relevant passages in the top K, divided by K | `metrics.precision_at_k` |
| MRR | 1 divided by the rank of the first relevant passage, averaged | `metrics.reciprocal_rank` |
| Faithfulness | Statements in the first complete draft supported by their source | the Verification Agent |
| Answer relevancy | Cosine similarity of question and answer embeddings | `metrics.cosine` |
| Citation accuracy | Citations pointing to a passage the test set marks relevant. Independent of our verifier | `metrics.citation_accuracy` |
| Right to answer or decline | Answered when an answer exists, declined when it doesn't | `evaluation/runner.py` |
| Times, tokens | Measured per run. Tokens come from Ollama's own counts | `agent_runs` |
| Estimated cost | `INFERENCE_WATTS` × time × `ELECTRICITY_PRICE_PER_KWH`. Electricity only, from assumed values | `metrics.estimated_cost` |

A passage is relevant when it comes from the named document and contains the marked text.

## Strategies

| Key | Vector | Keyword | Combined by | Reranked |
|---|---|---|---|---|
| `dense` | yes | | | |
| `hybrid` | yes | yes | normalised scores, half each | |
| `hybrid_rerank` | yes | yes | Reciprocal Rank Fusion | yes |

## When evidence counts as relevant

With reranking, a passage is kept if its score is at least 0.08, or at least 0.02 with a cosine similarity of 0.38 or more. The second rule exists because the reranker is strict about informal wording. Change it with `MIN_RELEVANCE`, and re-run the evaluation if you change models.

## Your own test set

Add a JSON file to `backend/app/evaluation/datasets/` in the format of `demo_library_v1.json`. The document titles must exist in your organization. Include questions your documents can't answer, or you'll only measure half the job.

## RAGAS

```bash
pip install -e "backend[ml,ragas]" -c backend/constraints.txt
```

Then switch on "Score answers with RAGAS". It uses your local model as the judge and makes several calls per answer, so expect minutes per question on a laptop, and noisy scores from small judges. Its usage reporting is switched off in the adapter.
