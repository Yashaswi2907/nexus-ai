"use client";

import { motion } from "motion/react";
import { cn, duration } from "@/lib/format";
import type { EvalSummary } from "@/types/api";

const percent = (v: number) => v.toFixed(3);
export const METRICS: { key: string; label: string; help: string; format: (v: number) => string; max?: number; lowerIsBetter?: boolean }[] = [
  { key: "recall_at_k", label: "Recall@K", help: "Expected facts found in the top K passages", format: percent, max: 1 },
  { key: "precision_at_k", label: "Precision@K", help: "Share of the top K that is relevant. Most questions have one relevant passage, so 1/K is typical", format: percent, max: 1 },
  { key: "mrr", label: "MRR", help: "How high the first relevant passage ranks", format: percent, max: 1 },
  { key: "faithfulness", label: "Faithfulness", help: "Drafted statements supported by their source", format: percent, max: 1 },
  { key: "answer_relevancy", label: "Answer relevancy", help: "Similarity in meaning between question and answer", format: percent, max: 1 },
  { key: "citation_accuracy", label: "Citation accuracy", help: "Citations that point to a passage marked relevant in the test set", format: percent, max: 1 },
  { key: "abstained_correctly", label: "Right to answer or decline", help: "Answers when it should, and declines when the library has no answer", format: percent, max: 1 },
  { key: "ragas_faithfulness", label: "RAGAS faithfulness", help: "Scored by a local judge model", format: percent, max: 1 },
  { key: "ragas_answer_relevancy", label: "RAGAS relevancy", help: "Scored by a local judge model", format: percent, max: 1 },
  { key: "retrieval_ms", label: "Retrieval time", help: "Per question", format: duration, lowerIsBetter: true },
  { key: "generation_ms", label: "Generation time", help: "Per question", format: duration, lowerIsBetter: true },
  { key: "verification_ms", label: "Verification time", help: "Per question", format: duration, lowerIsBetter: true },
  { key: "latency_ms", label: "Total latency", help: "Per question", format: duration, lowerIsBetter: true },
  { key: "tokens", label: "Tokens", help: "Per question", format: (v) => Math.round(v).toLocaleString("en-US"), lowerIsBetter: true },
  { key: "estimated_cost_usd", label: "Estimated cost", help: "Electricity only, from assumed power draw and price", format: (v) => `$${v.toFixed(6)}`, lowerIsBetter: true },
];

/** Rows are metrics and columns are strategies, so each comparison reads across. The best value is bold. */
export function MetricGrid({ summary, keys, dark }: { summary: Record<string, EvalSummary>; keys?: string[]; dark?: boolean }) {
  const strategies = Object.entries(summary);
  const rows = METRICS.filter((m) => (!keys || keys.includes(m.key)) && strategies.some(([, s]) => typeof s[m.key] === "number"));
  return (
    <div className="scroll-slim overflow-x-auto" tabIndex={0} role="region" aria-label="Results by strategy">
      <table className="w-full min-w-[620px] table-fixed border-collapse text-left text-sm">
        <thead><tr className={cn("border-b", dark ? "border-ivory/50" : "border-ink")}><th scope="col" className="w-[30%] pb-2 font-medium"><span className="sr-only">Metric</span></th>{strategies.map(([k, s]) => <th key={k} scope="col" className="pr-6 pb-2 align-bottom font-medium">{s.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((m) => {
            const values = strategies.map(([, s]) => (typeof s[m.key] === "number" ? (s[m.key] as number) : null));
            const present = values.filter((v): v is number => v !== null);
            const best = m.lowerIsBetter ? Math.min(...present) : Math.max(...present);
            const top = m.max ?? (Math.max(...present) || 1);
            const tie = present.every((v) => m.format(v) === m.format(best));
            return (
              <tr key={m.key} className={cn("border-b", dark ? "border-ivory/15" : "border-line")}>
                <th scope="row" className="py-3 pr-4 font-normal"><span className="font-medium">{m.label}</span><span className={cn("block text-[13px]", dark ? "text-ivory/65" : "text-muted")}>{m.help}</span></th>
                {values.map((v, i) => (
                  <td key={i} className="py-3 pr-6">{v === null ? <span className="text-muted">Not measured</span> : (
                    <>
                      <span className={cn("tnum", !tie && m.format(v) === m.format(best) && "font-semibold")}>{m.format(v)}</span>
                      <span className={cn("mt-1.5 block h-1.5", dark ? "bg-ivory/12" : "bg-sand")}><motion.span initial={{ width: 0 }} whileInView={{ width: `${Math.min(100, (v / top) * 100)}%` }} viewport={{ once: true }} transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }} className={cn("block h-full rounded-r-[2px]", dark ? "bg-tangerine" : "bg-chart-1")} /></span>
                    </>
                  )}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
