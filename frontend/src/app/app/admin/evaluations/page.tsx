"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Download, Play, X } from "lucide-react";
import { useState } from "react";
import { MetricGrid } from "@/components/metric-grid";
import { Button, Dialog, EmptyState, ErrorState, Field, Input, LoadingRows, PageHeader, Segmented, Skeleton, Switch, Table, Tag } from "@/components/ui";
import { cn, dateTime, duration, plural } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api, download } from "@/services/api";
import { toast } from "@/stores/toast";
import type { EvalDetail, EvalOptions, EvalRun } from "@/types/api";

const running = (r: EvalRun) => r.status === "queued" || r.status === "running";

function StartDialog({ options, onClose, onStarted }: { options: EvalOptions; onClose: () => void; onStarted: (id: string) => void }) {
  const dataset = options.datasets[0];
  const [strategies, setStrategies] = useState(options.strategies.map((s) => s.key));
  const [topK, setTopK] = useState("5");
  const [answers, setAnswers] = useState(false);
  const [ragas, setRagas] = useState(false);
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    try {
      const run = await api.post<EvalRun>("/evaluations/run", { dataset: dataset.id, strategies, top_k: Number(topK), include_answers: answers, use_ragas: answers && ragas });
      await queryClient.invalidateQueries({ queryKey: ["evaluations"] });
      onStarted(run.id);
    } catch (e) { toast.error(e); setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Run an evaluation" description={dataset.description} wide>
      {dataset.missing_documents.length ? (
        <div className="space-y-3"><ErrorState error="This test set needs the demo library, which isn't loaded in this organization." /><p className="text-sm text-graphite">Missing: {dataset.missing_documents.join(", ")}. Run the seed script, then sign in to the demo organization.</p></div>
      ) : (
        <div className="space-y-5">
          <fieldset><legend className="mb-2 text-sm font-medium">Strategies to compare</legend>
            <div className="divide-y border-y">{options.strategies.map((s) => <label key={s.key} className="flex cursor-pointer items-center gap-3 py-2.5 text-sm"><input type="checkbox" className="size-4 accent-ink" checked={strategies.includes(s.key)} onChange={(e) => setStrategies(options.strategies.map((x) => x.key).filter((k) => (k === s.key ? e.target.checked : strategies.includes(k))))} />{s.label}</label>)}</div>
          </fieldset>
          <Field label="Passages per question (K)">{(p) => <Input {...p} className="w-28" type="number" min={1} max={12} value={topK} onChange={(e) => setTopK(e.target.value)} />}</Field>
          <div className="divide-y border-y">
            <Switch label="Also answer every question" hint={`Runs all five agents ${dataset.questions * strategies.length} times. With a local language model this can take many minutes.`} checked={answers} onCheckedChange={setAnswers} />
            <Switch label="Score answers with RAGAS" hint={options.ragas_installed ? "Adds a local judge model. Slow." : "Not installed on the server. See docs/evaluation.md."} disabled={!options.ragas_installed || !answers} checked={ragas} onCheckedChange={setRagas} />
          </div>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={!strategies.length || !(Number(topK) >= 1 && Number(topK) <= 12)} onClick={() => void start()}>Start evaluation</Button></div>
        </div>
      )}
    </Dialog>
  );
}

function Questions({ detail }: { detail: EvalDetail }) {
  const [strategy, setStrategy] = useState(detail.config.strategies.at(-1)!);
  const rows = detail.results.filter((r) => r.strategy === strategy);
  const mark = (v: unknown) => (v === undefined || v === null ? <span className="text-muted">n/a</span> : Number(v) >= 1 ? <Check className="ml-auto size-4 text-moss" aria-label="Yes" /> : Number(v) <= 0 ? <X className="ml-auto size-4 text-brick" aria-label="No" /> : <span className="tnum">{Number(v).toFixed(2)}</span>);
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-medium">Question by question</h2><Segmented label="Strategy" value={strategy} onChange={setStrategy} options={detail.config.strategies.map((s) => ({ value: s, label: detail.summary[s]?.label ?? s }))} /></div>
      <Table label="Results per question" head={["Question", { label: "Found", right: true }, { label: "First hit", right: true }, ...(detail.config.include_answers ? [{ label: "Right to answer or decline", right: true }] : []), { label: "Retrieval", right: true }]}>
        {rows.map((r) => (
          <tr key={r.question_id} className="align-top">
            <td>
              <details><summary className="font-medium">{r.question}</summary>
                <div className="mt-3 space-y-3 pb-1 text-[13px]">
                  {r.answer && <p className="prose-width border-l-2 border-tangerine pl-3 whitespace-pre-line text-graphite">{r.answer.replace(/\*\*/g, "")}</p>}
                  <ol className="space-y-1">{r.retrieved.map((h, i) => <li key={i} className={cn("flex gap-2", h.relevant ? "font-medium" : "text-muted")}><span className="tnum w-4 text-right">{i + 1}</span><span>{h.title}, page {h.page_number}{h.section && `, ${h.section}`}{h.relevant && <Tag tone="good" className="ml-2">Relevant</Tag>}</span></li>)}</ol>
                </div>
              </details>
            </td>
            <td className="text-right">{mark(r.metrics.recall_at_k)}</td><td className="tnum text-right">{typeof r.metrics.mrr === "number" ? (r.metrics.mrr ? `Rank ${Math.round(1 / r.metrics.mrr)}` : "Missed") : <span className="text-muted">n/a</span>}</td>
            {detail.config.include_answers && <td className="text-right">{mark(r.metrics.abstained_correctly)}</td>}<td className="tnum text-right">{duration(r.metrics.retrieval_ms as number)}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

export default function EvaluationsPage() {
  const [chosen, setChosen] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const options = useQuery({ queryKey: ["evaluations", "options"], queryFn: () => api.get<EvalOptions>("/evaluations/options") });
  const runs = useQuery({ queryKey: ["evaluations", "runs"], queryFn: () => api.get<{ runs: EvalRun[] }>("/evaluations/results"), refetchInterval: (q) => (q.state.data?.runs.some(running) ? 1500 : false) });
  const list = runs.data?.runs ?? [];
  const run = list.find((r) => r.id === chosen) ?? list[0];
  const detail = useQuery({ queryKey: ["evaluations", "detail", run?.id], enabled: run?.status === "completed", queryFn: () => api.get<EvalDetail>(`/evaluations/results/${run!.id}`) });
  return (
    <div>
      <PageHeader title="Evaluations" lead="Test search and answers on a fixed set of questions, and compare strategies on the same evidence." actions={<Button disabled={!options.data || list.some(running)} onClick={() => setStarting(true)}><Play className="size-4" aria-hidden />Run an evaluation</Button>} />
      {runs.error ? <ErrorState error={runs.error} onRetry={() => void runs.refetch()} /> : runs.isPending ? <LoadingRows /> : !run ? (
        <EmptyState title="No evaluation has been run" body={<>Every score here will come from a real run in your workspace. The first one asks {options.data?.datasets[0].questions ?? "a set of"} questions about the demo library with each search strategy, and takes about a minute.</>} action={<Button disabled={!options.data} onClick={() => setStarting(true)}>Run the first evaluation</Button>} />
      ) : (
        <div className="grid gap-12 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav aria-label="Evaluation history"><h2 className="mb-2 font-medium">Runs</h2>
            <ul className="divide-y border-y">{list.map((r) => <li key={r.id}><button onClick={() => setChosen(r.id)} aria-current={r.id === run.id} className={cn("w-full border-l-[3px] py-2.5 pl-3 text-left text-sm", r.id === run.id ? "border-tangerine font-medium" : "border-transparent hover:border-line")}>{dateTime(r.created_at)}<span className="block text-[13px] font-normal text-muted">{running(r) ? `Running, ${Math.round(r.progress * 100)}%` : r.status === "failed" ? "Failed" : `K=${r.config.top_k}${r.config.include_answers ? ", with answers" : ", search only"}`}</span></button></li>)}</ul>
          </nav>
          <div className="min-w-0 space-y-12">
            {running(run) ? (
              <div role="status" className="border-y py-10"><p className="text-lg font-medium">{run.status === "queued" ? "Waiting for the worker" : "Running"}</p><p className="mt-1 text-graphite">{plural(run.config.questions, "question")}, {plural(run.config.strategies.length, "strategy", "strategies")}. You can leave this page.</p>
                <div role="progressbar" aria-label="Evaluation progress" aria-valuenow={Math.round(run.progress * 100)} aria-valuemin={0} aria-valuemax={100} className="mt-5 h-2 bg-sand"><div className="h-full bg-tangerine transition-[width] duration-500" style={{ width: `${run.progress * 100}%` }} /></div></div>
            ) : run.status === "failed" ? <ErrorState error={run.error ?? "The run failed."} /> : (
              <>
                <section>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-medium">Scores by strategy</h2><Button size="sm" variant="outline" onClick={() => void download(`/evaluations/results/${run.id}/export`, "evaluation.csv").catch(toast.error)}><Download className="size-4" aria-hidden />Export CSV</Button></div>
                  <MetricGrid summary={run.summary} />
                  <p className="mt-4 text-[13px] text-muted">
                    {plural(run.config.questions, "question")}, K={run.config.top_k}, finished in {duration(run.duration_ms)}. Embeddings: {run.config.embedding_model.split("/").pop()}. Reranker: {run.config.reranker_model.split("/").pop()}.
                    {run.config.include_answers && options.data && ` Answers by ${String(Object.values(run.summary)[0]?.engine ?? "").replace("ollama:", "") || "unknown"}. Cost assumes ${options.data.cost_assumptions.watts} W at $${options.data.cost_assumptions.price_per_kwh} per kWh.`}
                  </p>
                </section>
                {detail.error ? <ErrorState error={detail.error} onRetry={() => void detail.refetch()} /> : detail.data ? <Questions key={run.id} detail={detail.data} /> : <Skeleton className="h-64" />}
              </>
            )}
          </div>
        </div>
      )}
      {starting && options.data && <StartDialog options={options.data} onClose={() => setStarting(false)} onStarted={(id) => { setStarting(false); setChosen(id); }} />}
    </div>
  );
}
