"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Check, Copy, UserPlus } from "lucide-react";
import { useDeferredValue, useState, type FormEvent } from "react";
import { useDepartments } from "@/components/doc-bits";
import { Button, Dialog, EmptyState, ErrorState, Field, Input, LoadingRows, PageHeader, Pagination, Select, Table, Tag } from "@/components/ui";
import { ROLE_LABEL, ago, cn, plural, shortDate } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api } from "@/services/api";
import { useAuth, useIsAdmin } from "@/stores/auth";
import { toast } from "@/stores/toast";
import type { Invitation, Member, Page, Role, RoleInfo } from "@/types/api";

function InviteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const departments = useDepartments();
  const [form, setForm] = useState({ email: "", role: "employee" as Role, department_id: "" });
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { onClose(); setLink(null); setForm({ email: "", role: "employee", department_id: "" }); };
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post<{ added: boolean; invitation_token: string | null }>("/admin/invitations", { ...form, department_id: form.department_id || null });
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      if (r.added) { toast.success(`${form.email} already had an account and was added`); close(); } else setLink(`${location.origin}/register?invite=${r.invitation_token}`);
    } catch (error) { toast.error(error); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()} title={link ? "Send this link" : "Invite someone"} description={link ? `It works once, for ${form.email}, and expires in 7 days. NEXUS AI doesn't send email, so share it yourself. It won't be shown again.` : undefined}>
      {link ? (
        <div className="space-y-4"><Input readOnly aria-label="Invitation link" value={link} onFocus={(e) => e.target.select()} /><div className="flex justify-end gap-2"><Button variant="outline" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Your browser blocked copying. Select the link instead."))}><Copy className="size-4" aria-hidden />Copy link</Button><Button onClick={close}>Done</Button></div></div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email">{(p) => <Input {...p} type="email" required autoFocus value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
          <Field label="Role">{(p) => <Select {...p} className="w-full" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
          <Field label="Department">{(p) => <Select {...p} className="w-full" value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })}><option value="">None</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}</Field>
          <div className="flex justify-end"><Button type="submit" busy={busy}>Create invitation</Button></div>
        </form>
      )}
    </Dialog>
  );
}

export default function PeoplePage() {
  const admin = useIsAdmin();
  const me = useAuth((s) => s.user!.id);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [inviting, setInviting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const term = useDeferredValue(q);
  const people = useQuery({ queryKey: ["admin", "users", term, page], queryFn: () => api.get<Page<Member>>("/admin/users", { q: term, page }), placeholderData: keepPreviousData });
  const roles = useQuery({ queryKey: ["admin", "roles"], queryFn: () => api.get<RoleInfo[]>("/admin/roles") });
  const invitations = useQuery({ queryKey: ["admin", "invitations"], enabled: admin, queryFn: () => api.get<Invitation[]>("/admin/invitations") });
  const departments = useDepartments();
  async function change(id: string, work: () => Promise<unknown>, done: string) {
    setBusy(id);
    try { await work(); toast.success(done); } catch (e) { toast.error(e); } finally { setBusy(null); await queryClient.invalidateQueries({ queryKey: ["admin"] }); }
  }
  const patch = (m: Member, body: object, done: string) => change(m.id, () => api.patch(`/admin/users/${m.id}`, body), done);
  return (
    <div>
      <PageHeader title={admin ? "People and roles" : "My department"} lead={admin ? "Changes apply at once, including to people who are signed in." : "The people in your department."} actions={admin && <Button onClick={() => setInviting(true)}><UserPlus className="size-4" aria-hidden />Invite someone</Button>} />
      <Input type="search" className="mb-6 w-full sm:w-80" placeholder="Search by name or email" aria-label="Search by name or email" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      {people.error ? <ErrorState error={people.error} onRetry={() => void people.refetch()} /> : people.isPending ? <LoadingRows /> : !people.data.items.length ? <EmptyState title={q ? "Nobody matches" : "Nobody here yet"} body={q ? "Try part of a name or email address." : admin ? "Invite your colleagues to share documents with them." : "Ask an admin to place you, and your team, in a department."} /> : (
        <>
          <Table label="People" head={["Name", "Role", "Department", "Last signed in", { label: "Access", right: true }]}>
            {people.data.items.map((m) => (
              <tr key={m.id} className={cn(!m.is_active && "text-muted")}>
                <td><span className="font-medium">{m.full_name}</span>{m.user_id === me && <span className="text-muted"> (you)</span>}<span className="block text-[13px] text-muted">{m.email}</span></td>
                <td>{admin ? <Select aria-label={`Role of ${m.full_name}`} className="h-9 text-sm" disabled={busy === m.id || !m.is_active} value={m.role} onChange={(e) => void patch(m, { role: e.target.value }, `${m.full_name} is now ${ROLE_LABEL[e.target.value as Role].toLowerCase()}`)}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select> : ROLE_LABEL[m.role]}</td>
                <td>{admin ? <Select aria-label={`Department of ${m.full_name}`} className="h-9 text-sm" disabled={busy === m.id || !m.is_active} value={m.department?.id ?? ""} onChange={(e) => void patch(m, { department_id: e.target.value || null }, `${m.full_name}'s department was changed`)}><option value="">None</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select> : m.department?.name}</td>
                <td className="whitespace-nowrap text-muted">{m.last_login_at ? ago(m.last_login_at) : "Not yet"}</td>
                <td className="text-right">{admin && m.user_id !== me ? <Button size="sm" variant={m.is_active ? "ghost" : "outline"} busy={busy === m.id} onClick={() => void patch(m, { is_active: !m.is_active }, m.is_active ? `${m.full_name} can no longer open this organization` : `${m.full_name} has access again`)}>{m.is_active ? "Deactivate" : "Reactivate"}</Button> : <Tag tone={m.is_active ? "good" : "neutral"}>{m.is_active ? "Active" : "Deactivated"}</Tag>}</td>
              </tr>
            ))}
          </Table>
          <Pagination page={page} pageSize={people.data.page_size} total={people.data.total} onPage={setPage} />
        </>
      )}
      {admin && !!invitations.data?.length && (
        <section className="mt-12"><h2 className="mb-3 text-lg font-medium">Waiting to join</h2>
          <ul className="divide-y border-y text-sm">{invitations.data.map((i) => <li key={i.id} className="flex items-center gap-4 py-2"><span className="min-w-0 flex-1 truncate font-medium">{i.email}</span><span className="text-muted">{ROLE_LABEL[i.role]}, until {shortDate(i.expires_at)}</span><Button size="sm" variant="ghost" busy={busy === i.id} onClick={() => void change(i.id, () => api.delete(`/admin/invitations/${i.id}`), "Invitation cancelled")}>Cancel</Button></li>)}</ul>
        </section>
      )}
      {roles.data && (
        <section className="mt-14"><h2 className="mb-4 text-lg font-medium">What each role can do</h2>
          <div className="grid gap-x-10 gap-y-8 md:grid-cols-3">{roles.data.map((r) => (
            <div key={r.role} className="border-t-2 border-ink pt-3"><h3 className="font-medium">{r.label}</h3><p className="text-sm text-muted">{r.summary}{admin && ` ${plural(r.people, "person", "people")}.`}</p><ul className="mt-3 space-y-1.5 text-sm">{r.can.map((c) => <li key={c} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-ember" aria-hidden />{c}</li>)}</ul></div>
          ))}</div>
        </section>
      )}
      <InviteDialog open={inviting} onClose={() => setInviting(false)} />
    </div>
  );
}
