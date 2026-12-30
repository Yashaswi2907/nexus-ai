"use client";

import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import { useState } from "react";
import { MetricGrid } from "@/components/metric-grid";
import { cn } from "@/lib/format";
import type { EvalSummary } from "@/types/api";
import recorded from "./recorded.json";

type Key = "dense" | "hybrid" | "hybrid_rerank";
const KEYS: Key[] = ["dense", "hybrid", "hybrid_rerank"];
const HOW: Record<Key, string> = {
  dense: "Compares the meaning of the question with the meaning of each passage. Quick, but it can miss exact terms.",
  hybrid: "Adds a keyword search and blends the two scores. Names, codes and numbers count again.",
  hybrid_rerank: "Merges both lists by rank, then a second model reads the question and each passage together and reorders them.",
};

/** The same question under three strategies. Rows glide to their new place, so the reordering can be seen. */
export function RankingDemo() {
  const [q, setQ] = useState(0);
  const [strategy, setStrategy] = useState<Key>("dense");
  const { question, strategies } = recorded.rankings[q];
  const rows = strategies[strategy];
  const first = rows.findIndex((r) => r.relevant);
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16">
      <div>
        <p className="mb-2 text-sm text-muted">Question</p>
        <ul className="space-y-1">
          {recorded.rankings.map((r, i) => <li key={r.question}><button onClick={() => setQ(i)} aria-pressed={i === q} className={cn("rounded-[2px] text-left font-serif text-[22px] leading-snug transition-colors", i === q ? "text-ink underline decoration-tangerine decoration-2 underline-offset-[6px]" : "text-muted hover:text-ink")}>{r.question}</button></li>)}
        </ul>
        <p className="mt-9 mb-2 text-sm text-muted">Search strategy</p>
        <div role="group" aria-label="Search strategy" className="divide-y border-y">
          {KEYS.map((k) => (
            <button key={k} onClick={() => setStrategy(k)} aria-pressed={k === strategy} className="block w-full py-3 text-left">
              <span className={cn("flex items-center gap-3 font-medium", k !== strategy && "text-graphite")}><span className={cn("size-2.5 rounded-full border border-ink transition-colors", k === strategy && "bg-tangerine")} aria-hidden />{recorded.labels[k]}</span>
              <AnimatePresence initial={false}>{k === strategy && <motion.span initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="block overflow-hidden pl-5.5 text-[15px] text-graphite"><span className="block pt-1">{HOW[k]}</span></motion.span>}</AnimatePresence>
            </button>
          ))}
        </div>
      </div>
      <div>
        <p aria-live="polite" className="mb-3 text-sm text-graphite">{first === -1 ? "The right passage isn't in the top five." : first === 0 ? "The right passage is first." : `The right passage is number ${first + 1}.`}</p>
        <ol className="relative space-y-2 overflow-x-clip">
          <AnimatePresence mode="popLayout" initial={false}>
            {rows.map((r, i) => (
              <motion.li key={`${q}-${r.id}`} layout initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ type: "spring", stiffness: 380, damping: 36 }} className={cn("flex items-center gap-5 rounded-[3px] border px-5 py-3.5", r.relevant ? "border-ink bg-lime" : "border-line bg-paper")}>
                <span className="font-display tnum w-5 text-xl">{i + 1}</span>
                <span className="min-w-0"><span className="block truncate font-medium">{r.section || r.title}</span><span className={cn("block truncate text-sm", r.relevant ? "text-ink/80" : "text-muted")}>{r.title}, page {r.page}</span></span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      </div>
    </div>
  );
}

const AGENTS = [
  { id: "plan", name: "Query Planner", x: 90, does: "Works out what is being asked. It resolves follow-ups from the conversation, spots comparisons, and splits a question with several parts into separate searches." },
  { id: "retrieve", name: "Retriever", x: 290, does: "Searches only what the person may read, by meaning and by keyword, and reranks the results. If nothing is relevant enough it widens the search once, then stops." },
  { id: "research", name: "Researcher", x: 490, does: "Reads the passages side by side and the text around them. It notes where documents agree, where they conflict and what changed between them." },
  { id: "generate", name: "Answer Generator", x: 690, does: "Writes a short answer from the evidence alone and attaches a source to each statement. It says so when the documents cover only part of the question." },
  { id: "verify", name: "Verification Agent", x: 890, does: "Checks each statement against the passage it cites, number by number. It can send the draft back once, remove what it can't support, or decline to answer." },
];

export function AgentMap() {
  const [active, setActive] = useState(4);
  const agent = AGENTS[active];
  return (
    <div>
      <div className="scroll-slim -mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0" tabIndex={0} role="region" aria-label="Diagram: five agents in sequence, with two loops back">
        <svg viewBox="0 0 980 250" className="w-full min-w-[720px]" aria-hidden>
          <defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" fill="#f5f1e8" /></marker><marker id="tip2" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" fill="#e8753d" /></marker></defs>
          {AGENTS.slice(0, -1).map((a) => <path key={a.id} d={`M${a.x + 36} 125H${a.x + 160}`} stroke="#f5f1e8" strokeOpacity=".6" strokeWidth="1.5" markerEnd="url(#tip)" className="flow" />)}
          <path d="M890 88C890 20 690 20 690 86" fill="none" stroke="#e8753d" strokeWidth="1.8" markerEnd="url(#tip2)" className="flow" />
          <path d="M890 162C890 246 290 246 290 164" fill="none" stroke="#e8753d" strokeWidth="1.8" markerEnd="url(#tip2)" className="flow" />
          <text x="790" y="24" textAnchor="middle" fill="#f5f1e8" fontSize="14">rewrite, once</text>
          <text x="590" y="216" textAnchor="middle" fill="#f5f1e8" fontSize="14">search again, once</text>
          {AGENTS.map((a, i) => (
            <g key={a.id} onClick={() => setActive(i)} className="cursor-pointer">
              {i === active && <motion.circle layoutId="halo" cx={a.x} cy="125" r="42" fill="none" stroke="#c7f05a" strokeWidth="2" />}
              <circle cx={a.x} cy="125" r="33" fill={i === active ? "#c7f05a" : "#232925"} stroke="#f5f1e8" strokeOpacity={i === active ? 0 : 0.55} />
              <text x={a.x} y="132" textAnchor="middle" fontSize="20" fontWeight="500" fontFamily="Space Grotesk Variable" fill={i === active ? "#171b18" : "#f5f1e8"}>{i + 1}</text>
            </g>
          ))}
        </svg>
      </div>
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
        <div role="group" aria-label="Agents" className="divide-y divide-white/15 border-y border-white/15">
          {AGENTS.map((a, i) => <button key={a.id} onClick={() => setActive(i)} aria-pressed={i === active} className={cn("flex w-full items-baseline gap-4 py-3 text-left text-lg font-medium transition-colors", i === active ? "text-lime" : "text-ivory/80 hover:text-ivory")}><span className="tnum w-4 text-sm">{i + 1}</span>{a.name}</button>)}
        </div>
        <div aria-live="polite" className="min-h-40 self-center"><AnimatePresence mode="wait" initial={false}><motion.p key={agent.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="font-serif text-[25px] leading-[1.4]">{agent.does}</motion.p></AnimatePresence></div>
      </div>
    </div>
  );
}

const VIEWS = [
  { id: "assistant", label: "Answers with sources", alt: "The assistant answering a question about remote work, with the cited passage open beside it" },
  { id: "compare", label: "Document comparison", alt: "Two versions of the remote work policy compared clause by clause" },
  { id: "library", label: "Knowledge library", alt: "The library, with documents filed under department tabs" },
  { id: "evaluations", label: "Evaluations", alt: "Evaluation results for three search strategies" },
];

export function Previews() {
  const [view, setView] = useState(0);
  return (
    <div>
      <div role="group" aria-label="Choose a screen" className="mb-0 flex flex-wrap gap-x-1">
        {VIEWS.map((v, i) => <button key={v.id} onClick={() => setView(i)} aria-pressed={i === view} className={cn("rounded-t-[5px] px-4 py-2 text-[15px] font-medium transition-colors", i === view ? "bg-ink text-ivory" : "text-graphite hover:bg-sand")}>{v.label}</button>)}
      </div>
      <div className="relative aspect-[1440/900] overflow-hidden rounded-b-[4px] rounded-tr-[4px] border-[6px] border-ink bg-ink">
        <AnimatePresence initial={false}><motion.div key={view} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className="absolute inset-0"><Image src={`/screens/${VIEWS[view].id}.webp`} alt={VIEWS[view].alt} fill sizes="(max-width: 1280px) 100vw, 1200px" className="object-cover object-top" /></motion.div></AnimatePresence>
      </div>
    </div>
  );
}

export function RecordedScores() {
  return (
    <div>
      <MetricGrid summary={recorded.summary as unknown as Record<string, EvalSummary>} keys={["recall_at_k", "mrr", "answer_relevancy", "citation_accuracy", "abstained_correctly"]} />
      <p className="mt-4 text-sm text-muted">Recorded {new Date(recorded.recorded).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} on the synthetic demo library: {recorded.summary.dense.questions} questions, K={recorded.top_k}, models {recorded.models.join(" and ")}, answers quoted without a language model. The test set is small and was written for this library, so treat it as a check, not a claim about your documents.</p>
    </div>
  );
}
