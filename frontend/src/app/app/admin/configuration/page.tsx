"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button, ErrorState, Field, Input, PageHeader, Select, Skeleton, Tag } from "@/components/ui";
import { queryClient } from "@/lib/query";
import { api } from "@/services/api";
import { toast } from "@/stores/toast";
import type { OrgSettings } from "@/types/api";

function Form({ data }: { data: OrgSettings }) {
  const [form, setForm] = useState({ name: data.name, llm_model: data.llm_model, strategy: data.strategy, top_k: String(data.top_k) });
  const [busy, setBusy] = useState(false);
  const models = [...new Set([data.llm_model, data.default_model, ...data.installed_models])];
  const ready = data.installed_models.some((m) => m === form.llm_model || m === `${form.llm_model}:latest`);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await api.patch("/admin/settings", { ...form, top_k: Number(form.top_k) }); toast.success("Configuration saved"); await queryClient.invalidateQueries({ queryKey: ["admin"] }); } catch (error) { toast.error(error); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} className="grid gap-12 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
      <div className="space-y-6">
        <Field label="Organization name">{(p) => <Input {...p} required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
        <Field label="Language model" hint={data.ollama_reachable ? "Installed models are listed. Add more with ollama pull." : "Start Ollama to see installed models."}>
          {(p) => <Select {...p} className="w-full" value={form.llm_model} onChange={(e) => setForm({ ...form, llm_model: e.target.value })}>{models.map((m) => <option key={m}>{m}</option>)}</Select>}
        </Field>
        <Field label="Search strategy" hint="Measure the difference yourself under Evaluations.">{(p) => <Select {...p} className="w-full" value={form.strategy} onChange={(e) => setForm({ ...form, strategy: e.target.value })}>{data.strategies.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>}</Field>
        <Field label="Passages per question" hint="2 to 12. More context can help with broad questions but makes local models slower.">{(p) => <Input {...p} type="number" min={2} max={12} required value={form.top_k} onChange={(e) => setForm({ ...form, top_k: e.target.value })} />}</Field>
        <Button type="submit" busy={busy}>Save configuration</Button>
      </div>
      <aside className="self-start border-l-4 border-sage bg-paper p-6">
        <h2 className="flex flex-wrap items-center gap-3 font-medium">Language model status <Tag tone={ready ? "good" : "warn"}>{ready ? "Ready" : data.ollama_reachable ? "Not installed" : "Ollama not running"}</Tag></h2>
        {ready ? <p className="mt-2 text-graphite">Answers are written by {form.llm_model} on this machine.</p> : (
          <div className="mt-2 space-y-3 text-graphite"><p>Until it is ready, answers quote sentences from your documents instead of being written in new words. Citations and checks work the same way.</p>
            <pre className="scroll-slim overflow-x-auto rounded-[3px] bg-ink px-4 py-3 text-[13px] text-ivory">{data.ollama_reachable ? "" : "ollama serve\n"}ollama pull {form.llm_model}</pre></div>
        )}
        <dl className="mt-6 space-y-2 border-t pt-4 text-sm"><div><dt className="text-muted">Embedding model</dt><dd className="break-all">{data.embedding_model}</dd></div><div><dt className="text-muted">Reranker</dt><dd className="break-all">{data.reranker_model}</dd></div></dl>
        <p className="mt-3 text-[13px] text-muted">These two are set in the server&apos;s environment file. Changing the embedding model means re-indexing every document.</p>
      </aside>
    </form>
  );
}

export default function ConfigurationPage() {
  const settings = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api.get<OrgSettings>("/admin/settings") });
  return (
    <div>
      <PageHeader title="AI configuration" lead="Which local model writes answers, and how evidence is found." />
      {settings.error ? <ErrorState error={settings.error} onRetry={() => void settings.refetch()} /> : settings.isPending ? <Skeleton className="h-80" /> : <Form data={settings.data} />}
    </div>
  );
}
