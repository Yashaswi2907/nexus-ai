"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { ACTIONS } from "@/components/activity";
import { Button, EmptyState, ErrorState, Input, LoadingRows, PageHeader, Pagination, Select, Table, Tag } from "@/components/ui";
import { api, download } from "@/services/api";
import { toast } from "@/stores/toast";
import type { AuditEntry, Page } from "@/types/api";

const AREAS = { "": "All activity", auth: "Sign-in", user: "People", document: "Documents", department: "Departments", organization: "Organization", evaluation: "Evaluations", answer: "Feedback" };

export default function AuditPage() {
  const [action, setAction] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const term = useDeferredValue(q);
  const logs = useQuery({ queryKey: ["admin", "audit", action, term, page], queryFn: () => api.get<Page<AuditEntry>>("/admin/audit-logs", { action, q: term, page }), placeholderData: keepPreviousData });
  const save = () => { setBusy(true); void download("/admin/audit-logs/export", "audit-log.csv", { action, q: term }).catch(toast.error).finally(() => setBusy(false)); };
  return (
    <div>
      <PageHeader title="Audit log" lead="Who did what, and when. Entries can't be edited or deleted here." actions={<Button variant="outline" busy={busy} onClick={save}><Download className="size-4" aria-hidden />Export CSV</Button>} />
      <div className="mb-6 flex flex-wrap gap-2">
        <Input type="search" className="w-full sm:w-72" placeholder="Search by person or item" aria-label="Search by person or item" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Select aria-label="Area" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>{Object.entries(AREAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      {logs.error ? <ErrorState error={logs.error} onRetry={() => void logs.refetch()} /> : logs.isPending ? <LoadingRows rows={10} /> : !logs.data.items.length ? <EmptyState title="No activity matches" body="Change the search or choose another area." /> : (
        <>
          <Table label="Audit log" head={["Time", "Person", "Action", "Item", "Address", { label: "Request", right: true }]}>
            {logs.data.items.map((a) => (
              <tr key={a.id} className="align-top">
                <td className="tnum whitespace-nowrap">{new Date(a.created_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</td>
                <td>{a.actor ?? <span className="text-muted">Unknown</span>}</td>
                <td>{a.action === "auth.login_failed" || a.action === "document.deleted" ? <Tag tone="bad">{ACTIONS[a.action]}</Tag> : (ACTIONS[a.action] ?? a.action).replace(/:$/, "")}</td>
                <td className="max-w-80 min-w-52 break-words">{a.summary}</td><td className="tnum text-muted">{a.ip_address}</td><td className="tnum text-right text-muted" title={a.request_id ?? undefined}>{a.request_id?.slice(0, 8)}</td>
              </tr>
            ))}
          </Table>
          <Pagination page={page} pageSize={logs.data.page_size} total={logs.data.total} onPage={setPage} />
        </>
      )}
    </div>
  );
}
