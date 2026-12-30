"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, Field, Input } from "@/components/ui";
import { useAuth } from "@/stores/auth";

export default function LoginPage() {
  const login = useAuth((s) => s.login);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password); // AuthFrame redirects once the session is ready
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <AuthFrame title="Sign in" footer={<>New here? <Link href="/register" className="font-medium text-ember underline underline-offset-4">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-5">
        <Field label="Email">{(p) => <Input {...p} type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Password">{(p) => <Input {...p} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {error && <p role="alert" className="border-l-4 border-brick bg-paper px-4 py-3 text-sm">{error}</p>}
        <Button type="submit" size="lg" busy={busy} className="w-full">Sign in</Button>
      </form>
    </AuthFrame>
  );
}
