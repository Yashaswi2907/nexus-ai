"use client";

import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { FileGlyph, useDepartments } from "@/components/doc-bits";
import { Button, EmptyState, ErrorState, PageHeader, Select, Skeleton } from "@/components/ui";
import { duration, highlight, plural } from "@/lib/format";
import { api } from "@/services/api";
import type { Doc, Page, SearchHit, SearchResult } from "@/types/api";

const TAB_COLORS = ["#e8753d", "#8c9b82", "#c7f05a", "#f16f61", "#88877f"];

/** Browse mode: one drawer per department, one card per document. */
function Shelves({ department }: { department: string }) {
  const docs = useQuery({ queryKey: ["documents", "shelves", department], queryFn: () => api.get<Page<Doc>>("/documents", { page_size: 100, sort: "title", department_id: department }) });
  if (docs.error) return <ErrorState error={docs.error} onRetry={() => void docs.refetch()} />;
  if (docs.isPending) return <div role="status" aria-label="Loading library" className="grid gap-10 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-52" />)}</div>;
  if (!docs.data.items.length) return <EmptyState title="Nothing on the shelves yet" body="Documents shared with you appear here, grouped by department." action={<Button asChild><Link href="/app/documents">Go to documents</Link></Button>} />;
  const groups = Map.groupBy(docs.data.items, (d) => d.department?.name ?? "No department");
  return (
    <div className="grid items-start gap-x-10 gap-y-12 md:grid-cols-2">
      {[...groups].map(([name, items], g) => (
        <section key={name} aria-label={name}>
          <div className="inline-flex items-baseline gap-2 rounded-t-[5px] px-4 pt-1.5 pb-1" style={{ background: TAB_COLORS[g % TAB_COLORS.length] }}><h2 className="text-[15px] font-medium text-ink">{name}</h2><span className="tnum text-[13px] text-ink/80">{items.length}</span></div>
          <ul className="border-t-2 bg-paper" style={{ borderColor: TAB_COLORS[g % TAB_COLORS.length] }}>
            {items.map((d) => (
              <li key={d.id} className="border-b last:border-b-0">
                <Link href={`/app/documents/${d.id}`} className="group flex items-center gap-4 px-4 py-3 transition-[padding] duration-200 hover:pl-6">
                  <FileGlyph type={d.latest_version.file_type} /><span className="min-w-0"><span className="block truncate font-medium group-hover:text-ember">{d.title}</span><span className="text-[13px] text-muted">{plural(d.latest_version.page_count, "page")}, version {d.latest_version.version_number}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {docs.data.total > 100 && <p className="text-muted md:col-span-2">Showing the first 100 of {docs.data.total}. Search to find the rest.</p>}
    </div>
  );
}

function found(hit: SearchHit): string {
  const both = hit.ranks.dense && hit.ranks.lexical;
  return both ? "Matches your words and their meaning" : hit.ranks.lexical ? "Matches your words" : "Similar in meaning";
}

function Results({ query, department }: { query: string; department: string }) {
  const result = useQuery({ queryKey: ["search", query, department], queryFn: () => api.post<SearchResult>("/search", { query, top_k: 12, ...(department ? { department_id: department } : {}) }) });
  if (result.error) return <ErrorState error={result.error} onRetry={() => void result.refetch()} />;
  if (result.isPending) return <div role="status" aria-label="Searching" className="space-y-8">{[0, 1, 2].map((i) => <div key={i} className="space-y-2"><Skeleton className="w-1/3" /><Skeleton /><Skeleton className="w-4/5" /></div>)}</div>;
  const { hits, timings, searched_documents } = result.data;
  if (!hits.length) return <EmptyState title={`Nothing found for "${query}"`} body="Try fewer or different words. Only documents shared with you are searched." action={<Button variant="outline" asChild><Link href="/app/library">Browse the library</Link></Button>} />;
  const total = Object.values(timings).reduce((a, b) => a + b, 0);
  return (
    <div>
      <p className="mb-5 text-sm text-muted">{plural(hits.length, "passage")} from {plural(searched_documents, "document")} in {duration(total)}</p>
      <ol className="divide-y border-y">
        {hits.map((h, i) => (
          <motion.li key={h.chunk_id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 6) * 0.03 }} className="grid gap-x-8 gap-y-2 py-6 md:grid-cols-[220px_minmax(0,1fr)]">
            <div className="flex gap-3 md:block">
              <FileGlyph type={h.file_type} className="md:mb-2" />
              <div><Link href={`/app/documents/${h.document_id}?page=${h.page_number}&version=${h.version_id}`} className="font-medium hover:text-ember hover:underline hover:underline-offset-4">{h.title}</Link><p className="text-[13px] text-muted">Page {h.page_number}{h.section && h.section !== h.title && `, ${h.section}`}</p></div>
            </div>
            <div>
              <p className="prose-width leading-relaxed whitespace-pre-line">{highlight(h.text, query).map((p, j) => p.hit ? <mark key={j} className="bg-lime px-0.5 text-ink">{p.text}</mark> : p.text)}</p>
              <p className="mt-2 text-[13px] text-muted">{found(h)}</p>
            </div>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

function Library() {
  const params = useSearchParams();
  const router = useRouter();
  const query = params.get("q") ?? "";
  const department = params.get("department") ?? "";
  const [text, setText] = useState(query);
  const departments = useDepartments();
  const go = (q: string, d: string) => router.push(`/app/library?${new URLSearchParams({ ...(q ? { q } : {}), ...(d ? { department: d } : {}) })}`);
  const submit = (e: FormEvent) => { e.preventDefault(); go(text.trim().length > 1 ? text.trim() : "", department); };
  return (
    <div>
      <PageHeader title="Knowledge library" lead="Find the exact passage you need, or browse what each department has shared with you." />
      <form onSubmit={submit} role="search" className="mb-10 flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1"><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" aria-hidden /><input type="search" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search all passages" placeholder="Search inside every document" className="h-12 w-full rounded-control border border-ink bg-paper pr-4 pl-12 text-[16px] placeholder:text-[#77786f]" /></div>
        <Select aria-label="Department" className="h-12" value={department} onChange={(e) => go(query, e.target.value)}><option value="">All departments</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        <Button type="submit" size="lg">Search</Button>
      </form>
      {query ? <Results query={query} department={department} /> : <Shelves department={department} />}
    </div>
  );
}

export default function LibraryPage() {
  return <Suspense><Library /></Suspense>;
}
