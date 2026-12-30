"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { AccessPanel } from "@/components/access-panel";
import { FileGlyph, VersionStatusTag, isBusy, useDepartments } from "@/components/doc-bits";
import { Button, Dialog, EmptyState, ErrorState, Input, LoadingRows, PageHeader, Pagination, Select, Table, Tag } from "@/components/ui";
import { ACCESS_LABEL } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api } from "@/services/api";
import { toast } from "@/stores/toast";
import type { AccessLevel, Doc, Page } from "@/types/api";

export default function KnowledgePage() {
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const [page, setPage] = useState(1);
  const [sharing, setSharing] = useState<Doc | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const departments = useDepartments();
  const term = useDeferredValue(q);
  const docs = useQuery({
    queryKey: ["documents", "access", term, level, page], queryFn: () => api.get<Page<Doc>>("/documents", { q: term, access_level: level, page, page_size: 20, sort: "title" }), placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.items.some(isBusy) ? 1500 : false),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["documents"] });
  async function place(d: Doc, access_level: AccessLevel, department_id: string | null) {
    if (access_level === "department" && !department_id) return toast.error("Choose a department for this document first");
    setBusy(d.id);
    try { await api.patch(`/documents/${d.id}`, { access_level, department_id }); toast.success(`${d.title}: now visible to ${ACCESS_LABEL[access_level].toLowerCase()}`); } catch (e) { toast.error(e); } finally { setBusy(null); await refresh(); }
  }
  async function reindexPage() {
    setAll(true);
    const results = await Promise.allSettled(docs.data!.items.map((d) => api.post(`/documents/${d.id}/reindex`)));
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed) toast.error(`${failed} documents could not be queued. Try again.`);
    else toast.success(`Re-indexing ${results.length} documents`);
    setAll(false);
    await refresh();
  }
  return (
    <div>
      <PageHeader title="Document access" lead="Who can read each document. The same rule applies to browsing, search and answers." actions={!!docs.data?.items.length && <Button variant="outline" busy={all} onClick={() => void reindexPage()}>Re-index this page</Button>} />
      <div className="mb-6 flex flex-wrap gap-2">
        <Input type="search" className="w-full sm:w-72" placeholder="Search documents" aria-label="Search documents" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Select aria-label="Audience" value={level} onChange={(e) => { setLevel(e.target.value); setPage(1); }}><option value="">Any audience</option>{Object.entries(ACCESS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      {docs.error ? <ErrorState error={docs.error} onRetry={() => void docs.refetch()} /> : docs.isPending ? <LoadingRows rows={8} /> : !docs.data.items.length ? <EmptyState title="No documents found" body={q || level ? "Change the search or the audience filter." : "Upload documents first, then decide who can read them."} action={<Button asChild><Link href="/app/documents">Go to documents</Link></Button>} /> : (
        <>
          <Table label="Document access" head={["Document", "Audience", "Department", "Index", { label: "Extra access", right: true }]}>
            {docs.data.items.map((d) => (
              <tr key={d.id}>
                <td className="min-w-60"><Link href={`/app/documents/${d.id}`} className="flex items-center gap-3 hover:text-ember"><FileGlyph type={d.latest_version.file_type} /><span><span className="font-medium">{d.title}</span><span className="block text-[13px] text-muted">Added by {d.uploaded_by ?? "a former member"}</span></span></Link></td>
                <td><Select aria-label={`Audience of ${d.title}`} className="h-9 text-sm" disabled={busy === d.id} value={d.access_level} onChange={(e) => void place(d, e.target.value as AccessLevel, d.department?.id ?? null)}>{Object.entries(ACCESS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></td>
                <td><Select aria-label={`Department of ${d.title}`} className="h-9 text-sm" disabled={busy === d.id} value={d.department?.id ?? ""} onChange={(e) => void place(d, d.access_level, e.target.value || null)}><option value="">None</option>{departments.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></td>
                <td><VersionStatusTag version={d.latest_version} />{d.latest_version.flagged_chunks > 0 && <Tag tone="bad" className="mt-1">{d.latest_version.flagged_chunks} flagged</Tag>}</td>
                <td className="text-right"><Button size="sm" variant="ghost" onClick={() => setSharing(d)}><Users className="size-4" aria-hidden />Manage</Button></td>
              </tr>
            ))}
          </Table>
          <Pagination page={page} pageSize={20} total={docs.data.total} onPage={setPage} />
        </>
      )}
      <Dialog open={!!sharing} onOpenChange={(o) => !o && setSharing(null)} title={sharing?.title ?? ""}>{sharing && <AccessPanel documentId={sharing.id} />}</Dialog>
    </div>
  );
}
