"use client";

import { Button } from "@/components/ui";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main role="alert" className="mx-auto flex min-h-[60dvh] max-w-xl flex-col justify-center gap-4 px-6">
      <h1 className="text-3xl font-medium">This page stopped working</h1>
      <p className="text-graphite">Reload it to continue. Your documents and conversations are safe.{error.digest && ` Reference: ${error.digest}`}</p>
      <div><Button onClick={reset}>Reload this page</Button></div>
    </main>
  );
}
