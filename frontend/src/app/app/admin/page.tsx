"use client";

import { useQuery } from "@tanstack/react-query";
import { Building2, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { HealthList } from "@/components/health-list";
import { ActivityRow } from "@/components/activity";
import { Button, Confirm, Dialog, ErrorState, Field, Figures, Input, LoadingRows, PageHeader, Skeleton, Textarea } from "@/components/ui";
import { bytes, number, plural } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api } from "@/services/api";
import { toast } from "@/stores/toast";
import type { AdminOverview, Department, Health } from "@/types/api";

function Departments() {
  const list = useQuery({ queryKey: ["admin", "departments"], queryFn: () => api.get<Department[]>("/admin/departments") });
  const [editing, setEditing] = useState<Partial<Department> | null>(null);
  const [removing, setRemoving] = useState<Department | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      setEditing(null);
      setRemoving(null);
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["admin"] }), queryClient.invalidateQueries({ queryKey: ["departments"] })]);
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }
  const save = () => {
    const body = { name: editing!.name ?? "", description: editing!.description ?? "" };
    return run(() => (editing!.id ? api.patch(`/admin/departments/${editing!.id}`, body) : api.post("/admin/departments", body)), editing!.id ? "Department updated" : "Department added");
  };
  return (
    <section>
      <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-medium">Departments</h2><Button size="sm" variant="outline" onClick={() => setEditing({})}><Plus className="size-4" aria-hidden />Add department</Button></div>
      {list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : list.isPending ? <LoadingRows rows={3} /> : !list.data.length ? <p className="border-y py-5 text-graphite">No departments yet. Add one to share documents with part of the organization.</p> : (
        <ul className="divide-y border-y">
          {list.data.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2.5">
              <Building2 className="size-4 text-muted" aria-hidden /><div className="min-w-0 flex-1"><p className="font-medium">{d.name}</p><p className="truncate text-[13px] text-muted">{plural(d.people ?? 0, "person", "people")}, {plural(d.documents ?? 0, "document")}{d.description && `. ${d.description}`}</p></div>
              <Button variant="ghost" size="icon" aria-label={`Edit ${d.name}`} onClick={() => setEditing(d)}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon" aria-label={`Delete ${d.name}`} onClick={() => setRemoving(d)}><Trash2 className="size-4" /></Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing?.id ? "Edit department" : "Add department"}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Field label="Name">{(p) => <Input {...p} autoFocus required minLength={2} maxLength={120} value={editing?.name ?? ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />}</Field>
          <Field label="Description">{(p) => <Textarea {...p} maxLength={500} value={editing?.description ?? ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />}</Field>
          <div className="flex justify-end"><Button type="submit" busy={busy}>{editing?.id ? "Save changes" : "Add department"}</Button></div>
        </form>
      </Dialog>
      <Confirm open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title={`Delete ${removing?.name}?`} body="Its people stay in the organization without a department. Documents shared only with it become restricted, so nobody new can see them." action="Delete department" busy={busy} onConfirm={() => void run(() => api.delete(`/admin/departments/${removing!.id}`), "Department deleted")} />
    </section>
  );
}

export default function AdminPage() {
  const overview = useQuery({ queryKey: ["admin", "overview"], queryFn: () => api.get<AdminOverview>("/admin/overview") });
  const health = useQuery({ queryKey: ["admin", "health"], queryFn: () => api.get<Health>("/admin/health") });
  const s = overview.data?.summary;
  return (
    <div>
      <PageHeader title={overview.data?.organization.name ?? "Organization"} lead={overview.data?.organization.is_demo ? "A demonstration organization with synthetic documents." : "People, departments and the state of the system."} actions={<Button variant="outline" asChild><Link href="/app/admin/people">Invite people</Link></Button>} />
      {overview.error ? <ErrorState error={overview.error} onRetry={() => void overview.refetch()} /> : !s ? <Skeleton className="h-20" /> : (
        <Figures items={[
          { label: "People", value: number(s.people), note: `${s.active_this_week} signed in this week` }, { label: "Documents", value: number(s.documents), note: bytes(s.storage_bytes) }, { label: "Conversations", value: number(s.conversations) },
          { label: "Files that failed", value: number(s.failed_files) }, { label: "Flagged passages", value: number(s.flagged_passages), note: "Possible AI manipulation" },
        ]} />
      )}
      <div className="mt-12 grid gap-x-16 gap-y-12 lg:grid-cols-2">
        <Departments />
        <section><h2 className="mb-3 text-lg font-medium">System health</h2>{health.error ? <ErrorState error={health.error} onRetry={() => void health.refetch()} /> : health.isPending ? <LoadingRows rows={6} label="Checking services" /> : <HealthList health={health.data} />}</section>
        <section className="lg:col-span-2">
          <div className="mb-3 flex items-baseline justify-between"><h2 className="text-lg font-medium">Recent activity</h2><Link href="/app/admin/audit" className="text-sm text-ember underline underline-offset-4">Full audit log</Link></div>
          {overview.isPending ? <LoadingRows /> : <ul className="divide-y border-y">{overview.data?.recent_activity.map((a) => <ActivityRow key={a.id} entry={a} />)}</ul>}
        </section>
      </div>
    </div>
  );
}
