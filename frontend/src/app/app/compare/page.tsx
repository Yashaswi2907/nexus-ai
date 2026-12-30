"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, MessageSquareText, Plus, X } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FileGlyph } from "@/components/doc-bits";
import { DocPicker } from "@/components/doc-picker";
import { Button, EmptyState, ErrorState, PageHeader, Segmented, Skeleton, Tag } from "@/components/ui";
import { cn, plural } from "@/lib/format";
import { api } from "@/services/api";
import type { Clause, CompareDoc, CompareResult, DiffKind, DiffRow } from "@/types/api";

const KIND: Record<DiffKind, { label: string; bar: string }> = {
  changed: { label: "Changed", bar: "bg-tangerine" }, added: { label: "Added", bar: "bg-[#1f8a70]" }, removed: { label: "Removed", bar: "bg-coral" }, common: { label: "Same", bar: "bg-sage" },
};

function Side({ clause, row, side, doc }: { clause: Clause | null; row: DiffRow; side: "base" | "target"; doc: CompareDoc }) {
  if (!clause) return <p className="text-sm text-muted italic">{side === "base" ? "Not in this document" : "No longer present"}</p>;
  return (
    <div>
      <p className="leading-relaxed">
        {row.diff ? row.diff.map((d, i) => {
          const text = d[side];
          if (!text) return null;
          return d.op === "equal" ? <span key={i}>{text} </span> : <span key={i}><mark className={cn("px-0.5 text-ink", side === "base" ? "bg-[#f9cfc6]" : "bg-lime")}>{text}</mark> </span>;
        }) : clause.text}
      </p>
      <Link href={`/app/documents/${doc.document_id}?page=${clause.page}&version=${doc.version_id}`} className="mt-1 inline-block text-[13px] text-ember underline underline-offset-4">Page {clause.page}</Link>
    </div>
  );
}

function Comparison({ base, data }: { base: CompareDoc; data: CompareResult["comparisons"][number] }) {
  const [show, setShow] = useState<DiffKind | "differences">("differences");
  const { counts, target } = data;
  const visible = (k: DiffKind) => (show === "differences" ? k !== "common" : k === show);
  const sections = data.sections.map((s) => ({ ...s, rows: s.rows.filter((r) => visible(r.kind)) })).filter((s) => s.rows.length);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <section>
      <div className="mb-3 flex h-3 gap-0.5" role="img" aria-label={(Object.keys(KIND) as DiffKind[]).map((k) => `${counts[k]} ${KIND[k].label.toLowerCase()}`).join(", ")}>
        {(Object.keys(KIND) as DiffKind[]).filter((k) => counts[k]).map((k) => <motion.div key={k} initial={{ width: 0 }} animate={{ width: `${(counts[k] / total) * 100}%` }} transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }} className={KIND[k].bar} />)}
      </div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Show" value={show} onChange={setShow} options={[{ value: "differences", label: `All differences ${counts.changed + counts.added + counts.removed}` }, ...(Object.keys(KIND) as DiffKind[]).map((k) => ({ value: k, label: `${KIND[k].label} ${counts[k]}` }))]} />
        <Button variant="outline" size="sm" asChild><Link href={`/app/assistant?q=${encodeURIComponent(`Compare ${base.title} and ${target.title}`)}`}><MessageSquareText className="size-4" aria-hidden />Discuss with the assistant</Link></Button>
      </div>
      <div className="sticky top-14 z-10 hidden grid-cols-2 gap-10 border-b border-ink bg-ivory py-2 pl-28 text-sm font-medium md:grid lg:top-0">
        {[base, target].map((d, i) => <span key={i}>{d.title} <span className="font-normal text-muted">version {d.version_number}</span></span>)}
      </div>
      {!sections.length && <p className="border-b py-10 text-graphite">{show === "differences" ? "No differences. The text of both documents is the same." : `Nothing ${KIND[show as DiffKind].label.toLowerCase()}.`}</p>}
      {sections.map((s) => (
        <section key={s.title} className="border-b py-6">
          <h2 className="mb-3 text-[17px] font-medium">{s.title === base.title || s.title === target.title ? "Document header" : s.title}</h2>
          <ul className="space-y-6">
            {s.rows.map((r, i) => (
              <li key={i} className="grid gap-x-10 gap-y-3 md:grid-cols-[72px_minmax(0,1fr)_minmax(0,1fr)]">
                <span className="flex h-fit items-center gap-2 text-[13px] font-medium"><span className={cn("size-2", KIND[r.kind].bar)} aria-hidden />{KIND[r.kind].label}</span>
                <Side clause={r.base} row={r} side="base" doc={base} /><Side clause={r.target} row={r} side="target" doc={target} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

function Compare() {
  const params = useSearchParams();
  const router = useRouter();
  const ids = ["a", "b", "c", "d"].map((k) => params.get(k)).filter((x): x is string => !!x);
  const versions = params.get("va") && params.get("vb") ? [params.get("va")!, params.get("vb")!] : null;
  const [picking, setPicking] = useState(false);
  const [tab, setTab] = useState(0);
  const go = (next: string[]) => { setTab(0); router.push(`/app/compare?${new URLSearchParams(next.map((id, i) => ["abcd"[i], id]))}`); };
  const result = useQuery({
    queryKey: ["compare", ids, versions], enabled: ids.length > 1, queryFn: () => api.post<CompareResult>("/compare", { document_ids: ids, ...(versions ? { version_ids: versions } : {}) }),
  });
  const docs = result.data ? [result.data.base, ...result.data.comparisons.map((c) => c.target)] : [];
  return (
    <div>
      <PageHeader
        title="Compare documents" lead="See what was changed, added and removed, clause by clause, with the page for each."
        actions={ids.length > 1 && <>{ids.length === 2 && !versions && <Button variant="outline" onClick={() => go([ids[1], ids[0]])}><ArrowLeftRight className="size-4" aria-hidden />Swap</Button>}<Button onClick={() => setPicking(true)}>Choose other documents</Button></>}
      />
      {ids.length < 2 ? (
        <div className="grid gap-px border bg-line md:grid-cols-2">
          {["The earlier document", "The later document"].map((label, i) => (
            <button key={label} onClick={() => setPicking(true)} className="group flex min-h-64 flex-col items-start justify-between bg-paper p-7 text-left transition-colors hover:bg-white">
              <span className="font-serif text-2xl">{label}</span>
              <span className="flex w-full items-end justify-between"><span className="text-sm text-graphite">{i ? "What it says now" : "What it used to say"}</span><Plus className="size-7 text-tangerine transition-transform group-hover:rotate-90" aria-hidden /></span>
            </button>
          ))}
        </div>
      ) : result.error ? <ErrorState error={result.error} onRetry={() => void result.refetch()} /> : result.isPending ? <div role="status" aria-label="Comparing" className="space-y-6"><Skeleton className="h-3" /><Skeleton className="h-9 w-2/3" />{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div> : (
        <>
          <ul className="mb-8 flex flex-wrap gap-x-8 gap-y-3">
            {docs.map((d, i) => (
              <li key={d.version_id} className="flex items-center gap-3"><FileGlyph type={d.file_type} /><span><span className="block font-medium">{d.title}</span><span className="text-[13px] text-muted">{i ? `${Math.round(result.data.comparisons[i - 1].similarity * 100)}% of clauses unchanged` : "Starting point"}</span></span>
                {docs.length > 2 && i > 0 && <Button size="icon" variant="ghost" aria-label={`Remove ${d.title}`} onClick={() => go(ids.filter((_, j) => j !== i))}><X className="size-4" /></Button>}</li>
            ))}
          </ul>
          {docs.length > 2 && <div className="mb-6"><Segmented label="Compare with" value={String(tab)} onChange={(v) => setTab(Number(v))} options={result.data.comparisons.map((c, i) => ({ value: String(i), label: c.target.title }))} /></div>}
          {result.data.comparisons[tab].sections.length ? <Comparison key={result.data.comparisons[tab].target.version_id} base={result.data.base} data={result.data.comparisons[tab]} /> : <EmptyState title="Nothing to compare" body="No text was found in these documents." />}
        </>
      )}
      <p className="sr-only" aria-live="polite">{result.data && plural(result.data.comparisons[tab].counts.changed, "change")}</p>
      <DocPicker open={picking} onOpenChange={setPicking} title="Choose documents" description="Pick two to four. The first is the starting point for the comparison." max={4} selected={docs.map((d) => ({ id: d.document_id, title: d.title })).filter((d, i, all) => all.findIndex((x) => x.id === d.id) === i)} onDone={(chosen) => chosen.length > 1 ? go(chosen.map((d) => d.id)) : undefined} />
      {ids.length === 1 && <p className="mt-4"><Tag tone="warn">Choose at least two documents</Tag></p>}
    </div>
  );
}

export default function ComparePage() {
  return <Suspense><Compare /></Suspense>;
}
