"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Field, Input, PageHeader, Switch } from "@/components/ui";
import { ROLE_LABEL, shortDate } from "@/lib/format";
import { ApiError, api } from "@/services/api";
import { useAuth } from "@/stores/auth";
import { toast } from "@/stores/toast";
import type { Me, Session } from "@/types/api";

const Block = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => (
  <section className="grid gap-x-12 gap-y-5 border-t py-9 md:grid-cols-[240px_minmax(0,460px)]"><div><h2 className="text-[17px] font-medium">{title}</h2><p className="mt-1 text-sm text-muted">{note}</p></div><div>{children}</div></section>
);

export default function SettingsPage() {
  const { user, setUser, accept, createOrganization } = useAuth();
  const [name, setName] = useState(user!.full_name);
  const [org, setOrg] = useState("");
  const [passwords, setPasswords] = useState({ current_password: "", new_password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  async function run(key: string, work: () => Promise<void>, done: string) {
    setBusy(key);
    setErrors({});
    try { await work(); toast.success(done); } catch (e) {
      const error = e as ApiError;
      const fields = error.details?.fields as Record<string, string> | undefined;
      if (fields) setErrors(fields);
      else if (error.code === "wrong_password") setErrors({ current_password: error.message });
      else toast.error(error);
    } finally { setBusy(null); }
  }
  const prefer = (preferences: Me["preferences"]) => run("prefs", async () => setUser(await api.patch<Me>("/users/me", { preferences })), "Preference saved");
  const form = (key: string, work: () => Promise<void>, done: string) => (e: FormEvent) => { e.preventDefault(); void run(key, work, done); };
  const p = user!.preferences;
  return (
    <div>
      <PageHeader title="Settings" />
      <Block title="Profile" note={`Joined ${shortDate(user!.created_at)}`}>
        <form className="space-y-4" onSubmit={form("name", async () => setUser(await api.patch<Me>("/users/me", { full_name: name })), "Name saved")}>
          <Field label="Full name" error={errors.full_name}>{(f) => <Input {...f} required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Email" hint="Your email is your sign-in and can't be changed here.">{(f) => <Input {...f} readOnly value={user!.email} className="bg-sand" />}</Field>
          <Button type="submit" busy={busy === "name"} disabled={name.trim() === user!.full_name}>Save name</Button>
        </form>
      </Block>
      <Block title="Preferences" note="Saved to your account, on every device">
        <div className="-my-3 divide-y">
          <Switch label="Show how answers are made" hint="List what each agent did above every answer." checked={p.show_agent_steps ?? true} onCheckedChange={(v) => void prefer({ show_agent_steps: v })} />
          <Switch label="Reduce motion" hint="Turns off animation, in addition to your system setting." checked={p.reduce_motion ?? false} onCheckedChange={(v) => void prefer({ reduce_motion: v })} />
        </div>
      </Block>
      <Block title="Organizations" note="Documents and conversations are never shared between organizations">
        <ul className="mb-5 divide-y border-y text-sm">{user!.memberships.map((m) => <li key={m.organization_id} className="flex justify-between gap-4 py-2.5"><span className="font-medium">{m.organization_name}{m.organization_id === user!.active?.organization_id && <span className="font-normal text-muted"> (open now)</span>}</span><span className="text-muted">{ROLE_LABEL[m.role]}{m.department && `, ${m.department.name}`}</span></li>)}</ul>
        <form className="flex items-end gap-2" onSubmit={form("org", async () => { await createOrganization(org); setOrg(""); }, "Organization created. You are working in it now.")}>
          <div className="flex-1"><Field label="Create another organization">{(f) => <Input {...f} required minLength={2} maxLength={120} placeholder="Organization name" value={org} onChange={(e) => setOrg(e.target.value)} />}</Field></div>
          <Button type="submit" variant="outline" busy={busy === "org"}>Create</Button>
        </form>
      </Block>
      <Block title="Password" note="Changing it signs you out on other devices">
        <form className="space-y-4" onSubmit={form("password", async () => { accept(await api.post<Session>("/users/me/password", passwords)); setPasswords({ current_password: "", new_password: "" }); }, "Password changed. Other devices were signed out.")}>
          <Field label="Current password" error={errors.current_password}>{(f) => <Input {...f} type="password" autoComplete="current-password" required value={passwords.current_password} onChange={(e) => setPasswords({ ...passwords, current_password: e.target.value })} />}</Field>
          <Field label="New password" error={errors.new_password} hint="At least 10 characters, with letters and a number or symbol">{(f) => <Input {...f} type="password" autoComplete="new-password" required value={passwords.new_password} onChange={(e) => setPasswords({ ...passwords, new_password: e.target.value })} />}</Field>
          <Button type="submit" busy={busy === "password"}>Change password</Button>
        </form>
      </Block>
    </div>
  );
}
