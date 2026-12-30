"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, ErrorState, Field, Input, Skeleton } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/format";
import { ApiError, api } from "@/services/api";
import { useAuth } from "@/stores/auth";
import type { Role } from "@/types/api";

function RegisterForm() {
  const token = useSearchParams().get("invite");
  const invitation = useQuery({ queryKey: ["invitation", token], enabled: !!token, retry: false, queryFn: () => api.get<{ email: string; role: Role; organization_name: string }>(`/auth/invitations/${token}`) });
  const register = useAuth((s) => s.register);
  const [form, setForm] = useState({ full_name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const email = invitation.data?.email ?? form.email;
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await register({ ...form, email, ...(token ? { invitation_token: token } : {}) });
    } catch (e) {
      const fields = e instanceof ApiError ? (e.details?.fields as Record<string, string>) : undefined;
      setErrors(fields ?? (e instanceof ApiError && e.code === "email_taken" ? { email: e.message } : { form: (e as Error).message }));
      setBusy(false);
    }
  }
  if (token && invitation.isPending) return <AuthFrame title="Opening your invitation"><Skeleton className="h-40" /></AuthFrame>;
  if (invitation.error) return <AuthFrame title="This invitation can't be used" footer={<Link href="/register" className="font-medium text-ember underline underline-offset-4">Create an account without it</Link>}><ErrorState error={invitation.error} /></AuthFrame>;
  return (
    <AuthFrame
      title={invitation.data ? `Join ${invitation.data.organization_name}` : "Create your account"}
      lead={invitation.data ? `You were invited as ${ROLE_LABEL[invitation.data.role].toLowerCase()}.` : "Next, you'll name your organization and add documents."}
      footer={<>Already have an account? <Link href="/login" className="font-medium text-ember underline underline-offset-4">Sign in</Link></>}
    >
      <form onSubmit={submit} className="space-y-5">
        <Field label="Full name" error={errors.full_name}>{(p) => <Input {...p} autoComplete="name" required minLength={2} autoFocus value={form.full_name} onChange={set("full_name")} />}</Field>
        <Field label="Work email" error={errors.email}>{(p) => <Input {...p} type="email" autoComplete="email" required readOnly={!!invitation.data} value={email} onChange={set("email")} />}</Field>
        <Field label="Password" error={errors.password} hint="At least 10 characters, with letters and a number or symbol">{(p) => <Input {...p} type="password" autoComplete="new-password" required value={form.password} onChange={set("password")} />}</Field>
        {errors.form && <p role="alert" className="border-l-4 border-brick bg-paper px-4 py-3 text-sm">{errors.form}</p>}
        <Button type="submit" size="lg" busy={busy} className="w-full">Create account</Button>
      </form>
    </AuthFrame>
  );
}

export default function RegisterPage() {
  return <Suspense><RegisterForm /></Suspense>;
}
