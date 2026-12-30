"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FileGlyph, UploadDialog, VersionStatusTag, isBusy } from "@/components/doc-bits";
import { Button, EmptyState, ErrorState, LoadingRows } from "@/components/ui";
import { ago, plural, timeZone } from "@/lib/format";
import { api } from "@/services/api";
import { useAuth } from "@/stores/auth";
import type { Analytics, Conversation, Doc, Page } from "@/types/api";

export default function OverviewPage() {
  const user = useAuth((s) => s.user)!;
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [adding, setAdding] = useState(false);
  const docs = useQuery({
    queryKey: ["documents", "recent"], queryFn: () => api.get<Page<Doc>>("/documents", { page_size: 6 }), refetchInterval: (q) => (q.state.data?.items.some(isBusy) ? 2000 : false),
  });
  const chats = useQuery({ queryKey: ["conversations", "recent"], queryFn: () => api.get<Page<Conversation>>("/conversations", { page_size: 6 }) });
  const usage = useQuery({ queryKey: ["analytics", 30], queryFn: () => api.get<Analytics>("/analytics/overview", { days: 30, tz: timeZone() }) });
  const ask = (e: FormEvent) => {
    e.preventDefault();
    if (question.trim()) router.push(`/app/assistant?q=${encodeURIComponent(question.trim())}`);
  };
  const empty = docs.data?.total === 0;
  const t = usage.data?.totals;
  return (
    <div>
      <p className="text-graphite">Hello {user.full_name.split(" ")[0]}</p>
      <h1 className="mt-1 text-[clamp(30px,4.4vw,46px)] leading-[1.08] font-medium tracking-[-0.03em]">What do you need to know?</h1>
      <form onSubmit={ask} className="mt-6 flex items-center gap-2 rounded-md border border-ink bg-paper p-2 pl-5 focus-within:shadow-[0_0_0_3px_#e8753d]">
        <input value={question} onChange={(e) => setQuestion(e.target.value)} aria-label="Ask a question" placeholder={empty ? "Add a document first, then ask about it" : "Ask about any document you can see"} className="h-11 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-[#77786f]" />
        <Button type="submit" variant="accent" size="icon" className="size-11" aria-label="Ask" disabled={!question.trim()}><ArrowUp className="size-5" /></Button>
      </form>
      <p className="mt-3 text-sm text-muted">
        {docs.data ? `Answers come from the ${plural(docs.data.total, "document")} shared with you, with the page for every statement.` : "\u00a0"}
        {t && t.questions > 0 && <> In the last 30 days, {plural(t.answered, "answer was", "answers were")} verified and {t.abstained} declined for lack of evidence. <Link href="/app/analytics" className="text-ember underline underline-offset-4">See analytics</Link></>}
      </p>

      {docs.error ? <div className="mt-12"><ErrorState error={docs.error} onRetry={() => void docs.refetch()} /></div> : empty ? (
        <div className="mt-12"><EmptyState title="Your library is empty" body="Add a policy, handbook or report. When it has been processed, you can ask questions about it." action={<Button onClick={() => setAdding(true)}>Add documents</Button>} /></div>
      ) : (
        <div className="mt-14 grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16">
          <section>
            <div className="mb-3 flex items-baseline justify-between"><h2 className="text-lg font-medium">Pick up where you left off</h2><Link href="/app/history" className="text-sm text-ember underline underline-offset-4">All history</Link></div>
            {chats.error ? <ErrorState error={chats.error} onRetry={() => void chats.refetch()} /> : chats.isPending ? <LoadingRows rows={4} /> : chats.data.items.length ? (
              <ul className="divide-y border-y">
                {chats.data.items.map((c) => (
                  <li key={c.id}><Link href={`/app/assistant?c=${c.id}`} className="group flex items-baseline justify-between gap-4 py-3"><span className="truncate font-medium group-hover:text-ember">{c.title}</span><span className="shrink-0 text-[13px] text-muted">{ago(c.updated_at)}</span></Link></li>
                ))}
              </ul>
            ) : <p className="border-y py-5 text-graphite">Your conversations will appear here. Only you can see them.</p>}
          </section>
          <section>
            <div className="mb-3 flex items-baseline justify-between"><h2 className="text-lg font-medium">Latest documents</h2><button onClick={() => setAdding(true)} className="text-sm text-ember underline underline-offset-4">Add documents</button></div>
            {docs.isPending ? <LoadingRows rows={4} /> : (
              <ul className="divide-y border-y">
                {docs.data.items.map((d) => (
                  <li key={d.id}>
                    <Link href={`/app/documents/${d.id}`} className="group flex items-center gap-4 py-2.5">
                      <FileGlyph type={d.latest_version.file_type} />
                      <span className="min-w-0 flex-1"><span className="block truncate font-medium group-hover:text-ember">{d.title}</span><span className="text-[13px] text-muted">{d.department?.name ?? "No department"}</span></span>
                      {isBusy(d) || d.latest_version.status === "failed" ? <VersionStatusTag version={d.latest_version} /> : <span className="shrink-0 text-[13px] text-muted">{ago(d.created_at)}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      <UploadDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
