"use client";

import { useQuery } from "@tanstack/react-query";
import { Building2, User, X } from "lucide-react";
import { useState } from "react";
import { useDepartments } from "@/components/doc-bits";
import { Button, Select, Skeleton } from "@/components/ui";
import { queryClient } from "@/lib/query";
import { api } from "@/services/api";
import { useAuth } from "@/stores/auth";
import { toast } from "@/stores/toast";
import type { Member, Page, Permission } from "@/types/api";

/** People and departments with access beyond the document's general audience. */
export function AccessPanel({ documentId }: { documentId: string }) {
  const role = useAuth((s) => s.user?.active?.role);
  const canListPeople = role === "org_admin" || role === "department_manager";
  const key = ["documents", documentId, "permissions"];
  const grants = useQuery({ queryKey: key, queryFn: () => api.get<Permission[]>(`/documents/${documentId}/permissions`) });
  const people = useQuery({ queryKey: ["admin", "users", "all"], enabled: canListPeople, queryFn: () => api.get<Page<Member>>("/admin/users", { page_size: 100 }) });
  const departments = useDepartments();
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  async function change(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await work(); setChoice(""); toast.success(done); await queryClient.invalidateQueries({ queryKey: key }); } catch (e) { toast.error(e); } finally { setBusy(false); }
  }
  const [kind, id] = choice.split(":");
  return (
    <section>
      <h2 className="font-medium">Extra access</h2>
      <p className="mb-2 text-[13px] text-muted">People who can read this document in addition to its audience.</p>
      {grants.isPending ? <Skeleton /> : (
        <ul className="divide-y border-y text-sm">
          {grants.data?.length ? grants.data.map((g) => (
            <li key={g.id} className="flex items-center gap-2 py-2">{g.kind === "user" ? <User className="size-4 text-muted" aria-hidden /> : <Building2 className="size-4 text-muted" aria-hidden />}<span className="min-w-0 flex-1 truncate">{g.name}</span>
              <button aria-label={`Remove access for ${g.name}`} disabled={busy} className="grid size-7 place-items-center rounded hover:bg-sand" onClick={() => void change(() => api.delete(`/documents/${documentId}/permissions/${g.id}`), `${g.name} no longer has extra access`)}><X className="size-3.5" /></button></li>
          )) : <li className="py-2 text-muted">Nobody</li>}
        </ul>
      )}
      <div className="mt-3 flex gap-2">
        <Select aria-label="Person or department" className="h-8 min-w-0 flex-1 text-[13px]" value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Choose who</option>
          {!!people.data?.items.length && <optgroup label="People">{people.data.items.filter((m) => m.is_active).map((m) => <option key={m.user_id} value={`user_id:${m.user_id}`}>{m.full_name}</option>)}</optgroup>}
          <optgroup label="Departments">{departments.data?.map((d) => <option key={d.id} value={`department_id:${d.id}`}>{d.name}</option>)}</optgroup>
        </Select>
        <Button size="sm" variant="outline" disabled={!choice} busy={busy} onClick={() => void change(() => api.post(`/documents/${documentId}/permissions`, { [kind]: id }), "Access given")}>Give access</Button>
      </div>
    </section>
  );
}
