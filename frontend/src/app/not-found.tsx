import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-6">
      <Wordmark />
      <h1 className="text-4xl font-medium tracking-[-0.02em]">This page isn&apos;t in the file.</h1>
      <p className="text-graphite">The address may be mistyped, or the page may have moved.</p>
      <div className="flex gap-2"><Button asChild><Link href="/app">Open workspace</Link></Button><Button asChild variant="outline"><Link href="/">Home page</Link></Button></div>
    </main>
  );
}
