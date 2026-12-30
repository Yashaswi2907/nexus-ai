"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, MessageSquareText, MoreHorizontal, Plus, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { FileGlyph, UploadDialog, VersionStatusTag, isBusy, useDepartments } from "@/components/doc-bits";
import { Button, Confirm, EmptyState, ErrorState, Input, LoadingRows, Menu, PageHeader, Pagination, Select, Table } from "@/components/ui";
import { ACCESS_LABEL, bytes, shortDate } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api, download } from "@/services/api";
import { toast } from "@/stores/toast";
import type { Doc, Page } from "@/types/api";

const PAGE_SIZE = 15;
const NONE = { q: "", status: "", file_type: "", department_id: "", access_level: "" };

export default function DocumentsPage() {
  const router = useRouter();
  const [filters, setFilters] = useState(NONE);
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Doc | null>(null);
  const [busy, setBusy] = useState(false);
  const departments = useDepartments();
  const active = useDeferredValue(filters);
  const docs = useQuery({
    queryKey: ["documents", "list", active, sort, page], queryFn: () => api.get<Page<Doc>>("/documents", { ...active, sort, page, page_size: PAGE_SIZE }),
    placeholderData: keepPreviousData, refetchInterval: (q) => (q.state.data?.items.some(isBusy) ? 1500 : false),
  });
  const set = (key: keyof typeof NONE) => (e: { target: { value: string } }) => { setFilters({ ...filters, [key]: e.target.value }); setPage(1); };
  const filtered = Object.values(filters).some(Boolean);

  async function reindex(doc: Doc) {
    try {
      await api.post(`/documents/${doc.id}/reindex`);
      toast.success(`Re-indexing ${doc.title}`);
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    } catch (e) { toast.error(e); }
  }
  async function remove() {
    setBusy(true);
    try {
      await api.delete(`/documents/${removing!.id}`);
      toast.success(`${removing!.title} deleted`);
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }
  return (
    <div>
      <PageHeader title="Documents" lead="Add files, follow their processing and manage versions." actions={<Button onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden />Add documents</Button>} />
      <div className="mb-6 flex flex-wrap gap-2">
        <Input type="search" className="w-full sm:w-64" placeholder="Search titles and file names" aria-label="Search titles and file names" value={filters.q} onChange={set("q")} />
        <Select aria-label="Status" value={filters.status} onChange={set("status")}><option value="">Any status</option><option value="ready">Ready</option><option value="processing">Processing</option><option value="queued">Waiting</option><option value="failed">Failed</option></Select>
        <Select aria-label="File type" value={filters.file_type} onChange={set("file_type")}><option value="">Any type</option>{["pdf", "docx", "xlsx", "csv", "txt"].map((t) => <option key={t} value={t}>{t.toUpperCase()}</option>)}</Select>
        <Select aria-label="Department" value={filters.department_id} onChange={set("department_id")}><option value="">Any department</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        <Select aria-label="Who can see it" value={filters.access_level} onChange={set("access_level")}><option value="">Any audience</option>{Object.entries(ACCESS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}><option value="newest">Newest first</option><option value="title">By title</option></Select>
        {filtered && <Button variant="ghost" onClick={() => { setFilters(NONE); setPage(1); }}>Clear filters</Button>}
      </div>
      {docs.error ? <ErrorState error={docs.error} onRetry={() => void docs.refetch()} /> : docs.isPending ? <LoadingRows rows={8} label="Loading documents" /> : !docs.data.items.length ? (
        filtered ? <EmptyState title="No documents match these filters" body="Remove a filter to see more." action={<Button variant="outline" onClick={() => setFilters(NONE)}>Clear filters</Button>} />
          : <EmptyState title="No documents yet" body="Add PDF, Word, Excel, CSV or text files. You decide who can see each one." action={<Button onClick={() => setAdding(true)}>Add documents</Button>} />
      ) : (
        <>
          <Table label="Documents" head={["Document", "Status", "Department", "Who can see it", { label: "Size", right: true }, "Added", { label: "Actions", hide: true }]}>
            {docs.data.items.map((d) => (
              <tr key={d.id} className="group">
                <td className="min-w-64"><Link href={`/app/documents/${d.id}`} className="flex items-center gap-3"><FileGlyph type={d.latest_version.file_type} /><span><span className="font-medium group-hover:text-ember">{d.title}</span><span className="block text-[13px] text-muted">Version {d.latest_version.version_number}{d.is_demo && ", demo data"}</span></span></Link></td>
                <td><VersionStatusTag version={d.latest_version} />{d.latest_version.error && <span className="mt-1 block max-w-60 text-[13px] text-brick">{d.latest_version.error}</span>}</td>
                <td className="whitespace-nowrap">{d.department?.name ?? <span className="text-muted">None</span>}</td>
                <td>{ACCESS_LABEL[d.access_level]}</td>
                <td className="tnum text-right whitespace-nowrap">{bytes(d.latest_version.file_size)}</td>
                <td className="whitespace-nowrap text-muted">{shortDate(d.created_at)}</td>
                <td className="text-right">
                  <Menu
                    trigger={<Button variant="ghost" size="icon" aria-label={`Actions for ${d.title}`}><MoreHorizontal className="size-4" /></Button>}
                    items={[
                      { label: "Ask about it", icon: <MessageSquareText className="size-4" />, onSelect: () => router.push(`/app/assistant?doc=${d.id}&title=${encodeURIComponent(d.title)}`) },
                      { label: "Download", icon: <Download className="size-4" />, onSelect: () => void download(`/documents/${d.id}/download`, d.latest_version.file_name).catch(toast.error) },
                      d.can_manage && { label: "Re-index", icon: <RefreshCw className="size-4" />, onSelect: () => void reindex(d) },
                      d.can_manage && { label: "Delete", icon: <Trash2 className="size-4" />, danger: true, onSelect: () => setRemoving(d) },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={docs.data.total} onPage={setPage} />
        </>
      )}
      <UploadDialog open={adding} onOpenChange={setAdding} />
      <Confirm open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Delete this document?" body={<>{removing?.title} and all its versions will be removed from the library and from search. This can&apos;t be undone.</>} action="Delete document" busy={busy} onConfirm={() => void remove()} />
    </div>
  );
}
