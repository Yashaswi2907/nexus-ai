"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Bookmark, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { Button, Confirm, Dialog, EmptyState, ErrorState, Field, Input, LoadingRows, Menu, PageHeader, Pagination, Segmented } from "@/components/ui";
import { cn } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api } from "@/services/api";
import { useChat } from "@/stores/chat";
import { toast } from "@/stores/toast";
import type { Conversation, Page } from "@/types/api";

function dayLabel(iso: string): string {
  const day = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

export default function HistoryPage() {
  const [q, setQ] = useState("");
  const [saved, setSaved] = useState<"all" | "saved">("all");
  const [page, setPage] = useState(1);
  const [renaming, setRenaming] = useState<Conversation | null>(null);
  const [name, setName] = useState("");
  const [removing, setRemoving] = useState<Conversation | null>(null);
  const [busy, setBusy] = useState(false);
  const term = useDeferredValue(q);
  const list = useQuery({ queryKey: ["conversations", "history", term, saved, page], queryFn: () => api.get<Page<Conversation>>("/conversations", { q: term, saved: saved === "saved" ? true : undefined, page, page_size: 25 }), placeholderData: keepPreviousData });
  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await work(); toast.success(done); setRenaming(null); setRemoving(null); await queryClient.invalidateQueries({ queryKey: ["conversations"] }); } catch (e) { toast.error(e); } finally { setBusy(false); }
  }
  const groups = Map.groupBy(list.data?.items ?? [], (c) => dayLabel(c.updated_at));
  return (
    <div className="max-w-4xl">
      <PageHeader title="History" lead="Your conversations. Nobody else can open them, including admins." />
      <div className="mb-8 flex flex-wrap items-center gap-3">
        <Input type="search" className="w-full sm:w-80" placeholder="Search questions and answers" aria-label="Search questions and answers" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <Segmented label="Filter" value={saved} onChange={(v) => { setSaved(v); setPage(1); }} options={[{ value: "all", label: "All" }, { value: "saved", label: "Saved" }]} />
      </div>
      {list.error ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : list.isPending ? <LoadingRows /> : !list.data.items.length ? (
        q ? <EmptyState title="No conversations match" body="Try a word from the question or the answer." /> : saved === "saved" ? <EmptyState title="Nothing saved yet" body="Use the bookmark beside a conversation to keep it here." />
          : <EmptyState title="No conversations yet" body="Questions you ask the assistant are kept here so you can return to them." action={<Button asChild><Link href="/app/assistant?new=1">Ask a question</Link></Button>} />
      ) : (
        <div className="space-y-9">
          {[...groups].map(([day, items]) => (
            <section key={day}>
              <h2 className="mb-1 text-[15px] font-medium">{day}</h2>
              <ul className="divide-y border-y">
                {items.map((c) => (
                  <li key={c.id} className="flex items-center gap-1 py-1.5">
                    <Button variant="ghost" size="icon" aria-pressed={c.is_saved} aria-label={c.is_saved ? `Remove ${c.title} from saved` : `Save ${c.title}`} onClick={() => void run(() => api.patch(`/conversations/${c.id}`, { is_saved: !c.is_saved }), c.is_saved ? "Removed from saved" : "Saved")}><Bookmark className={cn("size-4", c.is_saved && "fill-tangerine text-tangerine")} /></Button>
                    <Link href={`/app/assistant?c=${c.id}`} className="min-w-0 flex-1 truncate py-1.5 font-medium hover:text-ember">{c.title}</Link>
                    <span className="tnum hidden text-[13px] text-muted sm:block">{new Date(c.updated_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
                    <Menu trigger={<Button variant="ghost" size="icon" aria-label={`Actions for ${c.title}`}><MoreHorizontal className="size-4" /></Button>} items={[{ label: "Rename", icon: <Pencil className="size-4" />, onSelect: () => { setName(c.title); setRenaming(c); } }, { label: "Delete", icon: <Trash2 className="size-4" />, danger: true, onSelect: () => setRemoving(c) }]} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <Pagination page={page} pageSize={25} total={list.data.total} onPage={setPage} />
        </div>
      )}
      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)} title="Rename conversation">
        <form onSubmit={(e) => { e.preventDefault(); void run(() => api.patch(`/conversations/${renaming!.id}`, { title: name }), "Renamed"); }} className="space-y-4">
          <Field label="Name">{(p) => <Input {...p} autoFocus required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <div className="flex justify-end"><Button type="submit" busy={busy}>Rename</Button></div>
        </form>
      </Dialog>
      <Confirm open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Delete this conversation?" body={<>&quot;{removing?.title}&quot; and its answers will be removed. This can&apos;t be undone.</>} action="Delete conversation" busy={busy} onConfirm={() => void run(async () => { await api.delete(`/conversations/${removing!.id}`); if (useChat.getState().conversationId === removing!.id) useChat.getState().reset(); }, "Conversation deleted")} />
    </div>
  );
}
