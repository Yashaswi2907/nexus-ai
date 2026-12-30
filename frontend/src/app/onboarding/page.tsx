"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { Button, Field, Input } from "@/components/ui";
import { useAuth } from "@/stores/auth";

export default function OnboardingPage() {
  const { status, createOrganization, logout } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (status === "guest") router.replace("/login"); }, [status, router]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await createOrganization(name);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <AuthFrame title="Name your organization" lead="You'll be its admin. Documents you add stay inside it." footer={<>Expecting an invitation? Open the link your admin sent you, or <button onClick={() => void logout()} className="font-medium text-ember underline underline-offset-4">sign out</button>.</>}>
      <form onSubmit={submit} className="space-y-5">
        <Field label="Organization name" error={error}>{(p) => <Input {...p} required minLength={2} maxLength={120} autoFocus value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Button type="submit" size="lg" busy={busy} className="w-full">Create organization</Button>
      </form>
    </AuthFrame>
  );
}
