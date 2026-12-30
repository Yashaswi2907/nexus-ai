"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, FileUp, GitCompareArrows, MessageSquareText, Pencil, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useRef, useState } from "react";
import { AccessPanel } from "@/components/access-panel";
import { ACCEPT, AudienceFields, FileGlyph, VersionStatusTag, isBusy } from "@/components/doc-bits";
import { Button, Confirm, Dialog, ErrorState, Field, Input, Pagination, Skeleton, Tag, Textarea } from "@/components/ui";
import { ACCESS_LABEL, bytes, cn, dateTime, duration, plural, shortDate } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api, download } from "@/services/api";
import { toast } from "@/stores/toast";
import type { AccessLevel, DocContent, DocDetail } from "@/types/api";

const PER_PAGE = 5;

function Preview({ doc, versionId, startPage }: { doc: DocDetail; versionId: string; startPage: number }) {
  const [page, setPage] = useState(Math.ceil(startPage / PER_PAGE));
  const content = useQuery({ queryKey: ["documents", doc.id, "content", versionId, page], queryFn: () => api.get<DocContent>(`/documents/${doc.id}/content`, { version_id: versionId, page, page_size: PER_PAGE }) });
  const target = useRef<HTMLElement>(null);
  useEffect(() => { if (startPage > 1) target.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [content.data, startPage]);
  if (content.error) return <ErrorState error={content.error} onRetry={() => void content.refetch()} />;
  if (content.isPending) return <Skeleton className="h-[60dvh]" />;
  return (
    <div className="space-y-5">
      {content.data.pages.map((p) => (
        <article key={p.page_number} ref={p.page_number === startPage ? target : undefined} aria-label={`Page ${p.page_number}`} className={cn("scroll-mt-20 border bg-white px-6 py-8 sm:px-12 sm:py-10", p.page_number === startPage && startPage > 1 && "border-tangerine")}>
          <div className="space-y-3.5">
            {p.blocks.map((b, i) => b.type === "heading" ? <h2 key={i} className={cn("font-medium", b.text === doc.title ? "text-2xl" : "pt-3 text-lg")}>{b.text}</h2>
              : b.type === "table" ? <TableBlock key={i} text={b.text} /> : (
                <div key={i} className={cn("prose-width leading-relaxed", b.flagged && "border-l-4 border-coral bg-[#fdeeea] px-4 py-2")}>
                  {b.flagged && <p className="mb-1 flex items-center gap-1.5 text-[13px] font-medium text-brick"><ShieldAlert className="size-3.5" aria-hidden />Looks like instructions to an AI. It is never used in answers.</p>}
                  {b.text}
                </div>
              ))}
          </div>
          <p className="tnum mt-8 text-[13px] text-muted">Page {p.page_number}</p>
        </article>
      ))}
      <Pagination page={page} pageSize={PER_PAGE} total={content.data.total_pages} onPage={setPage} />
    </div>
  );
}

/** Rows were stored as "Column: value; Column: value." so rebuild the grid from them. */
function TableBlock({ text }: { text: string }) {
  const rows = text.split("\n").map((line) => line.replace(/\.$/, "").split("; ").map((cell) => { const i = cell.indexOf(": "); return i > 0 ? [cell.slice(0, i), cell.slice(i + 2)] : ["", cell]; }));
  const columns = [...new Set(rows.flatMap((r) => r.map(([k]) => k)))];
  return (
    <div className="scroll-slim overflow-x-auto" tabIndex={0} role="region" aria-label="Table">
      <table className="w-full text-left text-sm">
        {columns.some(Boolean) && <thead><tr className="border-b border-ink">{columns.map((c) => <th key={c} scope="col" className="py-2 pr-4 font-medium">{c}</th>)}</tr></thead>}
        <tbody className="divide-y">{rows.map((r, i) => <tr key={i}>{columns.map((c) => <td key={c} className="py-2 pr-4 align-top">{r.filter(([k]) => k === c).map(([, v]) => v).join("; ")}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function EditDialog({ doc, onClose }: { doc: DocDetail; onClose: () => void }) {
  const [title, setTitle] = useState(doc.title);
  const [description, setDescription] = useState(doc.description);
  const [level, setLevel] = useState<AccessLevel>(doc.access_level);
  const [department, setDepartment] = useState(doc.department?.id ?? "");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const audience = level !== doc.access_level || department !== (doc.department?.id ?? "") ? { access_level: level, department_id: department || null } : {};
    try {
      await api.patch(`/documents/${doc.id}`, { title, description, ...audience });
      toast.success("Changes saved");
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
      onClose();
    } catch (e) { toast.error(e); setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Edit details" wide>
      <div className="space-y-4">
        <Field label="Title" hint="Titles are searchable, so changing one re-indexes the document.">{(p) => <Input {...p} value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Description">{(p) => <Textarea {...p} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <AudienceFields level={level} department={department} onChange={(l, d) => { setLevel(l); setDepartment(d); }} />
        <div className="flex justify-end gap-2 pt-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={busy} disabled={!title.trim() || (level === "department" && !department)} onClick={() => void save()}>Save changes</Button></div>
      </div>
    </Dialog>
  );
}

function DocumentView({ id }: { id: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const doc = useQuery({ queryKey: ["documents", id], queryFn: () => api.get<DocDetail>(`/documents/${id}`), refetchInterval: (q) => (q.state.data && isBusy(q.state.data) ? 1500 : false) });
  const [chosen, setChosen] = useState<string | null>(params.get("version"));
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  if (doc.error) return <ErrorState error={doc.error} onRetry={() => void doc.refetch()} />;
  if (doc.isPending) return <div role="status" aria-label="Loading document" className="space-y-6"><Skeleton className="h-9 w-1/2" /><Skeleton className="h-[60dvh]" /></div>;
  const d = doc.data;
  const version = d.versions.find((v) => v.id === chosen) ?? d.versions.find((v) => v.id === d.current_version_id) ?? d.versions[0];
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["documents"] });
  const act = async (name: string, work: () => Promise<unknown>, done: string) => {
    setBusy(name);
    try { await work(); toast.success(done); await refresh(); } catch (e) { toast.error(e); } finally { setBusy(null); }
  };
  const addVersion = (f: File | undefined) => {
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    void act("version", () => api.post(`/documents/${id}/versions`, form), "New version uploaded. It replaces the current one when it is ready.");
  };
  return (
    <div>
      <Link href="/app/documents" className="mb-5 inline-flex items-center gap-1.5 text-sm text-graphite hover:text-ink"><ArrowLeft className="size-4" aria-hidden />Documents</Link>
      <header className="mb-8 flex flex-wrap items-start justify-between gap-5">
        <div className="flex min-w-0 items-start gap-4">
          <FileGlyph type={version.file_type} className="mt-1 h-13 w-10" />
          <div className="min-w-0">
            <h1 className="text-[28px] leading-tight font-medium tracking-[-0.02em]">{d.title}</h1>
            <p className="mt-1 text-sm text-muted">{d.department?.name ?? "No department"}. Visible to {{ organization: "everyone", department: "its department", restricted: "chosen people" }[d.access_level]}. Added by {d.uploaded_by ?? "a former member"}, {shortDate(d.created_at)}.</p>
            {d.description && <p className="mt-2 max-w-2xl text-graphite">{d.description}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="accent" asChild><Link href={`/app/assistant?doc=${id}&title=${encodeURIComponent(d.title)}`}><MessageSquareText className="size-4" aria-hidden />Ask about it</Link></Button>
          <Button variant="outline" onClick={() => void download(`/documents/${id}/download`, version.file_name, { version_id: version.id }).catch(toast.error)}><Download className="size-4" aria-hidden />Download</Button>
        </div>
      </header>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="min-w-0">
          {version.status === "failed" ? <ErrorState error={version.error ?? "Processing failed."} onRetry={d.can_manage ? () => void act("reindex", () => api.post(`/documents/${id}/reindex`), "Trying again") : undefined} />
            : version.page_count === 0 ? <div className="border bg-white px-10 py-16"><VersionStatusTag version={version} /><p className="mt-3 text-graphite">The preview opens as soon as the text has been read.</p><div className="mt-6 space-y-3"><Skeleton className="w-1/2" /><Skeleton /><Skeleton className="w-5/6" /></div></div>
              : <Preview key={version.id} doc={d} versionId={version.id} startPage={Number(params.get("page")) || 1} />}
        </div>
        <aside className="space-y-9 lg:sticky lg:top-8 lg:self-start">
          <section>
            <h2 className="mb-2 font-medium">File details</h2>
            <dl className="divide-y border-y text-sm [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&>div]:py-2 [&_dd]:text-right [&_dt]:text-muted">
              <div><dt>Status</dt><dd><VersionStatusTag version={version} /></dd></div>
              <div><dt>File</dt><dd className="min-w-0 break-words">{version.file_name}</dd></div>
              <div><dt>Size</dt><dd className="tnum">{bytes(version.file_size)}, {plural(version.page_count, version.file_type === "xlsx" ? "sheet" : "page")}</dd></div>
              <div><dt>Searchable passages</dt><dd className="tnum">{version.chunk_count}</dd></div>
              {version.processing_ms !== null && <div><dt>Processed in</dt><dd className="tnum">{duration(version.processing_ms)}</dd></div>}
              {version.flagged_chunks > 0 && <div><dt>Flagged passages</dt><dd><Tag tone="bad">{version.flagged_chunks}</Tag></dd></div>}
              <div><dt>Audience</dt><dd>{ACCESS_LABEL[d.access_level]}</dd></div>
            </dl>
          </section>
          <section>
            <h2 className="mb-2 font-medium">Versions</h2>
            <ul className="divide-y border-y text-sm">
              {d.versions.map((v) => (
                <li key={v.id} className="flex items-center gap-2 py-2">
                  <button onClick={() => setChosen(v.id)} aria-pressed={v.id === version.id} className={cn("min-w-0 flex-1 text-left hover:text-ember", v.id === version.id && "font-medium")}>Version {v.version_number}<span className="block text-[13px] font-normal text-muted">{dateTime(v.created_at)}</span></button>
                  {v.id === d.current_version_id ? <Tag tone="dark">Current</Tag> : v.status !== "ready" ? <VersionStatusTag version={v} /> : d.current_version_id && <Link href={`/app/compare?a=${id}&b=${id}&va=${v.id}&vb=${d.current_version_id}`} className="inline-flex items-center gap-1 text-[13px] text-ember underline underline-offset-4"><GitCompareArrows className="size-3.5" aria-hidden />Compare</Link>}
                </li>
              ))}
            </ul>
            {d.can_manage && <><input ref={file} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose a new version" onChange={(e) => { addVersion(e.target.files?.[0]); e.target.value = ""; }} /><Button variant="outline" size="sm" className="mt-3" busy={busy === "version"} onClick={() => file.current?.click()}><FileUp className="size-4" aria-hidden />Upload new version</Button></>}
          </section>
          {d.can_manage && <AccessPanel documentId={id} />}
          {d.can_manage && (
            <section className="flex flex-wrap gap-2 border-t pt-5">
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil className="size-3.5" aria-hidden />Edit</Button>
              <Button variant="outline" size="sm" busy={busy === "reindex"} onClick={() => void act("reindex", () => api.post(`/documents/${id}/reindex`), "Re-indexing started")}><RefreshCw className="size-3.5" aria-hidden />Re-index</Button>
              <Button variant="ghost" size="sm" className="text-brick" onClick={() => setRemoving(true)}><Trash2 className="size-3.5" aria-hidden />Delete</Button>
            </section>
          )}
        </aside>
      </div>
      {editing && <EditDialog doc={d} onClose={() => setEditing(false)} />}
      <Confirm open={removing} onOpenChange={setRemoving} title="Delete this document?" body="All versions will be removed from the library and from search. This can't be undone." action="Delete document" busy={busy === "delete"} onConfirm={() => void act("delete", async () => { await api.delete(`/documents/${id}`); router.replace("/app/documents"); }, `${d.title} deleted`)} />
    </div>
  );
}

export default function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense><DocumentView id={id} /></Suspense>;
}
