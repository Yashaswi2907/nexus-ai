"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowUp, Bookmark, Copy, Download, FileText, PanelLeft, Plus, RotateCcw, Search, Square, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Answer } from "@/components/answer";
import { FileGlyph } from "@/components/doc-bits";
import { DocPicker } from "@/components/doc-picker";
import { Timeline } from "@/components/timeline";
import { Button, Dialog, ErrorState, Input, Skeleton, Tag, Textarea } from "@/components/ui";
import { STATUS_LABEL, ago, cn, duration, plural } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { api, saveBlob } from "@/services/api";
import { useAuth } from "@/stores/auth";
import { useChat } from "@/stores/chat";
import { toast } from "@/stores/toast";
import type { Citation, Conversation, Message, Page, Rating } from "@/types/api";

const STARTERS: { label: string; prompt: string; pick?: number }[] = [
  { label: "Summarize a document", prompt: "Summarize this document", pick: 1 },
  { label: "Compare two policy versions", prompt: "Compare these documents and highlight the differences", pick: 2 },
  { label: "Find the latest compliance requirements", prompt: "What are the latest compliance requirements?" },
  { label: "Identify contradictions across reports", prompt: "Do these documents contradict each other?", pick: 4 },
  { label: "Explain a technical procedure", prompt: "How do I " },
  { label: "Find documents about a topic", prompt: "Which documents mention " },
];

function Conversations({ activeId, onPick }: { activeId: string | null; onPick: () => void }) {
  const [q, setQ] = useState("");
  const term = useDeferredValue(q);
  const list = useInfiniteQuery({
    queryKey: ["conversations", "sidebar", term], initialPageParam: 1, queryFn: ({ pageParam }) => api.get<Page<Conversation>>("/conversations", { q: term, page: pageParam }),
    getNextPageParam: (last) => (last.page * last.page_size < last.total ? last.page + 1 : undefined),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-3 p-4">
        <Button className="w-full" variant="outline" asChild><Link href="/app/assistant?new=1" onClick={() => { useChat.getState().reset(); onPick(); }}><Plus className="size-4" aria-hidden />New conversation</Link></Button>
        <div className="relative"><Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted" aria-hidden /><Input type="search" className="pl-9" placeholder="Search conversations" aria-label="Search conversations" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <nav aria-label="Conversations" className="scroll-slim min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {list.error ? <div className="px-2"><ErrorState error={list.error} onRetry={() => void list.refetch()} /></div> : list.isPending ? <div className="space-y-4 p-3">{[70, 90, 60, 80].map((w) => <Skeleton key={w} className="h-4" />)}</div> : !items.length ? (
          <p className="px-3 py-2 text-sm text-muted">{q ? "Nothing matches." : "No conversations yet. Ask your first question."}</p>
        ) : (
          <ul>
            {items.map((c) => (
              <li key={c.id}>
                <Link href={`/app/assistant?c=${c.id}`} onClick={onPick} aria-current={c.id === activeId ? "true" : undefined} className={cn("flex items-center gap-2 rounded-control px-3 py-2 text-sm hover:bg-sand", c.id === activeId && "bg-sand font-medium")}>
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>{c.is_saved && <Bookmark className="size-3.5 shrink-0 fill-tangerine text-tangerine" aria-label="Saved" />}<span className="shrink-0 text-xs text-muted">{ago(c.updated_at).replace(" ago", "")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {list.hasNextPage && <Button variant="ghost" size="sm" className="mt-2 w-full" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show older</Button>}
      </nav>
    </div>
  );
}

function Verdict({ message }: { message: Message }) {
  const { status, verification: v, engine, metrics } = message.meta;
  if (!status || status === "conversational") return null;
  const tone = status === "verified" ? "good" : status === "partial" ? "warn" : "neutral";
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted">
      <motion.span initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}><Tag tone={tone}>{STATUS_LABEL[status]}</Tag></motion.span>
      {v && v.total > 0 && <span>{v.supported} of {plural(v.total, "statement")} found in the sources</span>}
      {engine && <span>{engine === "extractive" ? "Quoted directly, no language model running" : `Written by ${engine.replace("ollama:", "")}`}</span>}
      {metrics && <span className="tnum">{duration(metrics.total_ms)}</span>}
    </div>
  );
}

function exportAnswer(message: Message, question: string) {
  const sources = message.citations.map((c) => `[${c.number}] ${c.title}, version ${c.version_number}, page ${c.page_number}${c.section ? `, ${c.section}` : ""}\n> ${c.passage.replace(/\n/g, "\n> ")}`).join("\n\n");
  const text = `# ${question}\n\n${message.content}\n${sources ? `\n## Sources\n\n${sources}\n` : ""}\nExported from NEXUS AI on ${new Date().toLocaleString("en-GB")}. Status: ${STATUS_LABEL[message.meta.status ?? ""] ?? "Unknown"}.\n`;
  saveBlob(new Blob([text], { type: "text/markdown" }), "nexus-answer.md");
}

function FeedbackBar({ message, question }: { message: Message; question: string }) {
  const rate = useChat((s) => s.rate);
  const [asking, setAsking] = useState<Rating | null>(null);
  const [comment, setComment] = useState("");
  const chosen = message.feedback?.rating;
  const send = (rating: Rating, text = "") => rate(message.id, rating, text).then(() => { setAsking(null); toast.success("Thanks, your feedback was saved"); }, toast.error);
  const option = (rating: Rating, label: string, icon: React.ReactNode, ask = true) => (
    <button aria-pressed={chosen === rating} onClick={() => { if (ask) { setComment(chosen === rating ? (message.feedback?.comment ?? "") : ""); setAsking(rating); } else void send(rating); }} className="inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-[13px] text-graphite hover:bg-sand aria-pressed:bg-ink aria-pressed:text-ivory">{icon}{label}</button>
  );
  return (
    <div className="mt-2 -ml-2 flex flex-wrap items-center gap-0.5">
      {option("helpful", "Helpful", <ThumbsUp className="size-3.5" aria-hidden />, false)}
      {option("partially_correct", "Partly correct", null)}
      {option("incorrect", "Incorrect", <ThumbsDown className="size-3.5" aria-hidden />)}
      <span className="mx-1 h-4 w-px bg-line" aria-hidden />
      <button className="inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-[13px] text-graphite hover:bg-sand" onClick={() => navigator.clipboard.writeText(message.content).then(() => toast.success("Answer copied"), () => toast.error("Your browser blocked copying. Select the text instead."))}><Copy className="size-3.5" aria-hidden />Copy</button>
      <button className="inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-[13px] text-graphite hover:bg-sand" onClick={() => exportAnswer(message, question)}><Download className="size-3.5" aria-hidden />Export</button>
      <Dialog open={asking !== null} onOpenChange={(o) => !o && setAsking(null)} title="What was wrong?" description="Optional. Your organization's admins see ratings and use them to improve answers.">
        <Textarea autoFocus aria-label="Comment" maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
        <div className="mt-4 flex justify-end"><Button onClick={() => void send(asking!, comment)}>Send feedback</Button></div>
      </Dialog>
    </div>
  );
}

function Evidence({ citations, active, onSelect, onClose }: { citations: Citation[]; active: number; onSelect: (n: number) => void; onClose: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => void list.current?.querySelector(`[data-n="${active}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), [active]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-5 py-3.5"><h2 className="font-medium">Sources</h2><Button variant="ghost" size="icon" aria-label="Close sources" onClick={onClose}><X className="size-4" /></Button></div>
      <div ref={list} className="scroll-slim min-h-0 flex-1 overflow-y-auto">
        {citations.map((c) => {
          const open = c.number === active;
          return (
            <article key={c.number} data-n={c.number} className={cn("border-b transition-colors", open && "bg-paper")}>
              <button onClick={() => onSelect(c.number)} aria-expanded={open} className="flex w-full items-start gap-3 px-5 py-3.5 text-left">
                <span className={cn("tnum mt-0.5 grid size-5 shrink-0 place-items-center rounded-[3px] text-[11px] font-semibold", open ? "bg-tangerine text-ink" : "bg-sand text-ember")}>{c.number}</span>
                <span className="min-w-0"><span className="block text-sm font-medium">{c.title}</span><span className="text-[13px] text-muted">Page {c.page_number}, version {c.version_number}{c.section && c.section !== c.title && `, ${c.section}`}</span></span>
              </button>
              <AnimatePresence initial={false}>
                {open && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                    <blockquote className="mx-5 mb-3 border-l-2 border-tangerine pl-4 text-sm leading-relaxed whitespace-pre-line text-graphite">{c.passage}</blockquote>
                    <Link href={`/app/documents/${c.document_id}?page=${c.page_number}&version=${c.version_id}`} className="mb-4 ml-5 inline-block text-sm font-medium text-ember underline underline-offset-4">Open page {c.page_number}</Link>
                  </motion.div>
                )}
              </AnimatePresence>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function Assistant() {
  const params = useSearchParams();
  const router = useRouter();
  const chat = useChat();
  const showSteps = useAuth((s) => s.user?.preferences.show_agent_steps ?? true);
  const [text, setText] = useState("");
  const [picking, setPicking] = useState<{ max: number; prompt?: string } | null>(null);
  const [panel, setPanel] = useState(false);
  const [source, setSource] = useState<{ message: string; n: number } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const handled = useRef("");

  // The address decides what is open: ?c= a conversation, ?q= a question to send, ?doc= a document to ask about.
  const key = params.toString();
  useEffect(() => {
    if (handled.current === key) return;
    handled.current = key;
    const c = params.get("c"), q = params.get("q"), doc = params.get("doc");
    const state = useChat.getState();
    if (c) void state.open(c);
    else if (q || doc || params.get("new")) {
      state.reset();
      if (doc) state.setScope([{ id: doc, title: params.get("title") ?? "Selected document" }]);
      if (q) void state.send(q);
      router.replace("/app/assistant", { scroll: false });
    }
  }, [key, params, router]);
  // Keep the address and the lists in step with the conversation.
  const { conversationId, live, messages } = chat;
  useEffect(() => {
    if (!conversationId) return;
    handled.current = `c=${conversationId}`;
    window.history.replaceState(null, "", `/app/assistant?c=${conversationId}`);
    void queryClient.invalidateQueries({ queryKey: ["conversations"] });
  }, [conversationId, messages.length]);
  useEffect(() => void end.current?.scrollIntoView({ block: "end", behavior: "smooth" }), [messages.length, live?.steps.length, !!live?.draft]);
  useEffect(() => setSource(null), [conversationId]);

  const submit = () => {
    const question = text.trim();
    if (!question || live) return;
    setText("");
    void chat.send(question);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
  };
  const start = (starter: (typeof STARTERS)[number]) => {
    if (starter.pick && chat.scope.length < Math.min(2, starter.pick)) setPicking({ max: starter.pick, prompt: starter.prompt });
    else if (starter.prompt.endsWith(" ")) { setText(starter.prompt); box.current?.focus(); }
    else void chat.send(starter.prompt);
  };
  const shown = source && messages.find((m) => m.id === source.message);
  const blank = !messages.length && !live && !chat.loading;
  return (
    <div className="flex h-[calc(100dvh-56px)] lg:h-dvh">
      <aside className="hidden w-[270px] shrink-0 border-r xl:block"><Conversations activeId={conversationId} onPick={() => undefined} /></aside>
      <Dialog open={panel} onOpenChange={setPanel} title="Conversations"><div className="-mx-6 h-[60dvh]"><Conversations activeId={conversationId} onPick={() => setPanel(false)} /></div></Dialog>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b px-4 sm:px-6">
          <Button variant="ghost" size="icon" className="xl:hidden" aria-label="Show conversations" onClick={() => setPanel(true)}><PanelLeft className="size-4.5" /></Button>
          <h1 className="min-w-0 flex-1 truncate text-[15px] font-medium">{chat.title ?? "New conversation"}</h1>
          {conversationId && !blank && <Button variant="ghost" size="sm" asChild><Link href="/app/assistant?new=1" onClick={() => chat.reset()}><Plus className="size-4" aria-hidden />New</Link></Button>}
        </div>

        <div className="scroll-slim min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[760px] px-5 py-8 sm:px-8">
            {chat.loading && <div role="status" aria-label="Opening conversation" className="space-y-4"><Skeleton className="ml-auto h-10 w-2/3" /><Skeleton className="w-full" /><Skeleton className="w-5/6" /><Skeleton className="w-2/3" /></div>}
            {blank && !chat.error && (
              <div className="pt-[6dvh]">
                <h2 className="text-[clamp(26px,3.6vw,36px)] leading-tight font-medium tracking-[-0.025em]">Ask your documents</h2>
                <p className="mt-2 max-w-md text-graphite">Every statement in an answer links to the page it came from. If the documents don&apos;t cover something, you&apos;ll be told so.</p>
                <ul className="mt-8 divide-y border-y">
                  {STARTERS.map((s) => <li key={s.label}><button onClick={() => start(s)} className="group flex w-full items-center justify-between py-3 text-left font-medium hover:text-ember">{s.label}<ArrowUp className="size-4 rotate-45 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ember" aria-hidden /></button></li>)}
                </ul>
              </div>
            )}
            <ol className="space-y-10">
              {messages.map((m, i) => (
                <li key={m.id}>
                  {m.role === "user" ? (
                    <div className="ml-auto w-fit max-w-[85%] rounded-md bg-ink px-4 py-2.5 text-ivory">
                      <p className="whitespace-pre-wrap">{m.content}</p>
                      {!!m.meta.documents?.length && <p className="mt-1.5 flex flex-wrap gap-x-3 border-t border-white/15 pt-1.5 text-[13px] text-ivory/70">{m.meta.documents.map((d) => <span key={d.id} className="inline-flex items-center gap-1"><FileText className="size-3" aria-hidden />{d.title}</span>)}</p>}
                    </div>
                  ) : (
                    <article aria-label="Answer">
                      {showSteps && <Timeline steps={m.steps} />}
                      <Answer text={m.content} active={source?.message === m.id ? source.n : null} onCite={(n) => setSource({ message: m.id, n })} />
                      {m.citations.length > 0 && (
                        <ul className="mt-4 flex flex-wrap gap-2">
                          {[...new Map(m.citations.map((c) => [c.document_id, c])).values()].map((c) => (
                            <li key={c.document_id}><button onClick={() => setSource({ message: m.id, n: c.number })} className="flex items-center gap-2 rounded-control border bg-paper py-1 pr-3 pl-1.5 text-left text-[13px] hover:border-ink"><FileGlyph type={c.file_type} className="h-7 w-6" /><span className="font-medium">{c.title}</span></button></li>
                          ))}
                        </ul>
                      )}
                      <Verdict message={m} />
                      {!!m.meta.verification?.removed.length && (
                        <details className="mt-2 text-[13px]"><summary className="font-medium text-ember">{plural(m.meta.verification.removed.length, "statement was", "statements were")} removed</summary>
                          <ul className="mt-2 space-y-2 border-l-2 border-line pl-4">{m.meta.verification.removed.map((r) => <li key={r.text}><span className="line-through decoration-coral">{r.text.replace(/\[S\d+\]/g, "")}</span><span className="block text-muted">{r.reason}</span></li>)}</ul>
                        </details>
                      )}
                      <FeedbackBar message={m} question={messages[i - 1]?.content ?? chat.title ?? "Answer"} />
                    </article>
                  )}
                </li>
              ))}
              {live && (
                <li aria-busy>
                  <Timeline steps={live.steps} live defaultOpen={showSteps} />
                  {live.notice && <p className="mb-3 border-l-4 border-tangerine bg-paper px-4 py-2 text-sm">{live.notice}</p>}
                  {live.draft && <div className="opacity-80"><Answer text={live.draft} streaming /><p className="mt-3 text-[13px] text-muted">Draft. Statements are checked against the sources before you get the final answer.</p></div>}
                </li>
              )}
            </ol>
            {chat.error && (
              <div role="alert" className="mt-8 flex flex-wrap items-center gap-3 border-l-4 border-brick bg-paper px-4 py-3 text-sm"><span className="flex-1">{chat.error}</span>{chat.failedQuestion && <Button size="sm" variant="outline" onClick={() => void chat.retry()}><RotateCcw className="size-3.5" aria-hidden />Ask again</Button>}</div>
            )}
            <div ref={end} className="h-2" />
          </div>
        </div>

        <div className="shrink-0 px-4 pb-4 sm:px-8 sm:pb-6">
          <div className="mx-auto max-w-[760px] rounded-md border border-ink bg-paper focus-within:shadow-[0_0_0_3px_#e8753d]">
            <textarea
              ref={box} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} rows={1} maxLength={4000} aria-label="Your question" placeholder="Ask a question"
              className="field-sizing-content max-h-44 min-h-12 w-full resize-none bg-transparent px-4 pt-3 outline-none placeholder:text-[#77786f]"
            />
            <div className="flex items-center gap-2 p-2 pt-0">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <button onClick={() => setPicking({ max: 10 })} className="inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-[13px] font-medium text-graphite hover:bg-sand"><FileText className="size-3.5" aria-hidden />{chat.scope.length ? "Change documents" : "All documents"}</button>
                {chat.scope.map((d) => (
                  <span key={d.id} className="inline-flex h-7 max-w-52 items-center gap-1 rounded-[3px] bg-sand pl-2 text-[13px]"><span className="truncate">{d.title}</span><button aria-label={`Stop limiting to ${d.title}`} onClick={() => chat.setScope(chat.scope.filter((x) => x.id !== d.id))} className="grid size-7 place-items-center rounded hover:text-ember"><X className="size-3" /></button></span>
                ))}
              </div>
              {live ? <Button variant="outline" size="icon" aria-label="Stop answering" onClick={chat.stop}><Square className="size-3.5 fill-current" /></Button> : <Button variant="accent" size="icon" aria-label="Send question" disabled={!text.trim()} onClick={submit}><ArrowUp className="size-4.5" /></Button>}
            </div>
          </div>
        </div>
      </section>

      {shown && shown.citations.length > 0 && (
        <motion.aside initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }} aria-label="Sources" className="fixed inset-x-0 bottom-0 z-20 h-[62dvh] rounded-t-lg border-t border-ink bg-ivory shadow-2xl lg:static lg:h-auto lg:w-[360px] lg:shrink-0 lg:rounded-none lg:border-t-0 lg:border-l lg:border-line lg:shadow-none">
          <Evidence citations={shown.citations} active={source!.n} onSelect={(n) => setSource({ message: shown.id, n })} onClose={() => setSource(null)} />
        </motion.aside>
      )}

      <DocPicker
        open={picking !== null} onOpenChange={(o) => !o && setPicking(null)} selected={picking?.prompt ? [] : chat.scope} max={picking?.max ?? 10}
        title={picking?.prompt ? "Choose the documents" : "Limit answers to"} description={picking?.prompt ? undefined : "Answers will use only what you choose here."}
        onDone={(docs) => { chat.setScope(docs); if (picking?.prompt && docs.length) void chat.send(picking.prompt); }}
      />
    </div>
  );
}

export default function AssistantPage() {
  return <Suspense><Assistant /></Suspense>;
}
