import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { HeroVisual } from "@/components/landing/hero-visual";
import { AgentMap, Previews, RankingDemo, RecordedScores } from "@/components/landing/interactive";
import { Button } from "@/components/ui";

const NAV = [["How it works", "#how"], ["Architecture", "#architecture"], ["Security", "#security"], ["Evaluation", "#evaluation"]];

const STEPS = [
  { title: "Add documents", body: "Drop in PDFs, Word files, spreadsheets or text, and choose who can read them.", sample: ["remote-work-policy-2026.pdf", "2 pages, visible to everyone"] },
  { title: "They're read and split", body: "Text is broken up along its own headings, so each passage keeps its page and section.", sample: ["3. Remote work days, page 1", "Eligible employees may work remotely up to three days per week."] },
  { title: "Someone asks", body: "The question is matched by meaning and by wording, but only against documents that person may open.", sample: ["How many days can I work from home?", "Searched by an employee in People Operations"] },
  { title: "The answer is checked", body: "Every statement is compared with its source before it's shown. What can't be supported is removed.", sample: ["Up to three days per week [1]", "1 of 1 statement found in the sources"] },
];

const SECURITY = [
  ["Sign-in", "Passwords are hashed with Argon2id. Access tokens last 15 minutes. Refresh tokens rotate, and reusing an old one ends the session."],
  ["Roles", "Four roles, read from the database on every request. Remove someone's access and their next click fails."],
  ["Search", "The list of readable documents is worked out first. The vector search can't return anything outside it, and PostgreSQL checks again before any text is loaded."],
  ["Hidden instructions", "Text that tries to give orders to an AI is flagged when a file is added and removed before a model sees it."],
  ["Conversations", "Private to the person who had them. Admins see usage totals, not questions."],
  ["Records", "Uploads, downloads, role changes and failed sign-ins go to an audit log that admins can search and export."],
];

const STACK = [
  ["Interface", "Next.js, React, TypeScript, Tailwind CSS, Radix, Motion, Three.js with React Three Fiber"],
  ["Service", "Python, FastAPI, Pydantic, SQLAlchemy, Alembic"],
  ["Agents", "LangGraph, with a typed shared state and bounded loops"],
  ["Models", "Ollama for language, Sentence Transformers for embeddings, a cross-encoder for reranking"],
  ["Data", "PostgreSQL for records, permissions and keyword search. Qdrant for vectors. Redis for rate limits"],
  ["Operations", "Docker Compose, GitHub Actions, OpenTelemetry"],
];

export default function Home() {
  return (
    <>
      <a href="#main" className="sr-only z-50 bg-lime px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex h-20 max-w-[1320px] items-center justify-between px-5 sm:px-10">
          <Link href="/" aria-label="NEXUS AI home" className="rounded"><Wordmark /></Link>
          <nav aria-label="Page" className="hidden gap-8 text-[15px] md:flex">{NAV.map(([label, href]) => <a key={href} href={href} className="rounded underline-offset-[6px] hover:underline">{label}</a>)}</nav>
          <Button variant="outline" asChild><Link href="/login">Sign in</Link></Button>
        </div>
      </header>

      <main id="main">
        <section className="relative overflow-hidden">
          <div className="mx-auto grid min-h-[min(100dvh,920px)] max-w-[1320px] content-center px-5 pt-24 pb-10 sm:px-10 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:items-center lg:pt-20">
            <div className="relative z-10">
              <h1 className="text-[clamp(42px,6.1vw,86px)] leading-[0.98] font-medium tracking-[-0.045em]">Your organization&apos;s knowledge. Finally connected.</h1>
              <p className="mt-7 max-w-[34rem] text-lg leading-relaxed text-graphite">An intelligent enterprise knowledge platform that transforms scattered documents into verified, actionable intelligence through advanced retrieval and collaborative AI agents.</p>
              <div className="mt-9 flex flex-wrap gap-3"><Button size="lg" asChild><Link href="/app">Explore Workspace</Link></Button><Button size="lg" variant="outline" asChild><a href="#architecture">Discover Architecture</a></Button></div>
            </div>
            <HeroVisual className="-mx-5 mt-4 h-[380px] sm:h-[460px] lg:absolute lg:inset-y-0 lg:right-[-2%] lg:mx-0 lg:mt-0 lg:h-auto lg:w-[58%]" />
          </div>
        </section>

        <section className="border-t">
          <div className="mx-auto max-w-[1320px] px-5 py-24 sm:px-10 lg:py-32">
            <p className="max-w-[21em] font-serif text-[clamp(28px,3.7vw,50px)] leading-[1.2] tracking-[-0.015em]">Somebody already wrote the answer down. It&apos;s on page two of a policy that was replaced in February, and three people have the old copy.</p>
            <div className="mt-12 grid gap-8 text-[17px] leading-relaxed text-graphite md:ml-[34%] md:grid-cols-2">
              <p>NEXUS AI reads the documents your organization already has and answers questions from them in plain language. Each statement links to the page it came from.</p>
              <p>It knows which version is current, points out where two documents disagree, and says so when the answer isn&apos;t there. Everything runs on your own hardware.</p>
            </div>
          </div>
        </section>

        <section id="how" className="scroll-mt-6 bg-paper">
          <div className="mx-auto max-w-[1320px] px-5 py-24 sm:px-10">
            <h2 className="text-[clamp(30px,3.6vw,46px)] leading-tight font-medium tracking-[-0.03em]">From a file to a checked answer</h2>
            <ol className="mt-14 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex flex-col">
                  <span className="font-display text-[44px] leading-none font-light text-ember">{i + 1}</span>
                  <h3 className="mt-4 text-xl font-medium">{s.title}</h3><p className="mt-2 mb-7 text-graphite">{s.body}</p>
                  <div className="mt-auto min-h-32 border border-[#b9b2a1] bg-white p-4 text-[14px] shadow-[5px_5px_0_#e9e3d5]"><p className="font-medium">{s.sample[0]}</p><p className="mt-1 text-muted">{s.sample[1]}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-[1320px] px-5 py-24 sm:px-10 lg:py-32">
          <h2 className="max-w-3xl text-[clamp(30px,3.6vw,46px)] leading-tight font-medium tracking-[-0.03em]">Finding the right passage is most of the work</h2>
          <p className="mt-4 mb-14 max-w-2xl text-lg text-graphite">Try the same question with three search strategies. These rankings were recorded from the demo library, and the passage that answers the question is highlighted.</p>
          <RankingDemo />
        </section>

        <section id="architecture" className="on-dark scroll-mt-0 bg-ink text-ivory">
          <div className="mx-auto max-w-[1320px] px-5 py-24 sm:px-10 lg:py-32">
            <h2 className="max-w-3xl text-[clamp(30px,3.6vw,46px)] leading-tight font-medium tracking-[-0.03em]">Five agents, one shared train of thought</h2>
            <p className="mt-4 mb-12 max-w-2xl text-lg text-ivory/75">They work on the same state, in order, and can send each other back a limited number of times. You can watch each step happen above every answer.</p>
            <AgentMap />
          </div>
        </section>

        <section id="security" className="scroll-mt-6">
          <div className="mx-auto grid max-w-[1320px] gap-12 px-5 py-24 sm:px-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-20 lg:py-32">
            <div className="lg:sticky lg:top-16 lg:self-start"><h2 className="text-[clamp(30px,3.6vw,46px)] leading-tight font-medium tracking-[-0.03em]">If you can&apos;t open it, you can&apos;t ask about it</h2><p className="mt-5 max-w-md text-lg text-graphite">Permissions are applied before a document reaches search, a model or an answer. One rule covers browsing, chat, comparison and downloads.</p></div>
            <dl className="border-t border-ink">{SECURITY.map(([term, text]) => <div key={term} className="grid gap-x-8 gap-y-1 border-b py-5 sm:grid-cols-[170px_minmax(0,1fr)]"><dt className="font-medium">{term}</dt><dd className="text-graphite">{text}</dd></div>)}</dl>
          </div>
        </section>

        <section id="evaluation" className="scroll-mt-6 bg-paper">
          <div className="mx-auto max-w-[1320px] px-5 py-24 sm:px-10">
            <div className="mb-12 grid gap-6 lg:grid-cols-2 lg:gap-20"><h2 className="text-[clamp(30px,3.6vw,46px)] leading-tight font-medium tracking-[-0.03em]">Measured, including where it falls short</h2><p className="self-end text-lg text-graphite">Run the same questions through each strategy and compare the scores. Every request, agent step and retry is timed too, so you can see what an answer costs.</p></div>
            <RecordedScores />
          </div>
        </section>

        <section className="mx-auto max-w-[1320px] px-5 py-24 sm:px-10 lg:py-32"><h2 className="mb-10 text-[clamp(30px,3.6vw,46px)] leading-tight font-medium tracking-[-0.03em]">Inside the workspace</h2><Previews /></section>

        <section className="border-t">
          <div className="mx-auto grid max-w-[1320px] gap-10 px-5 py-24 sm:px-10 lg:grid-cols-[minmax(0,0.6fr)_minmax(0,1.4fr)]">
            <h2 className="text-[clamp(26px,2.6vw,34px)] leading-tight font-medium tracking-[-0.025em]">Built from open parts</h2>
            <dl>{STACK.map(([term, text]) => <div key={term} className="grid gap-x-8 border-b py-3.5 first:border-t sm:grid-cols-[130px_minmax(0,1fr)]"><dt className="text-muted">{term}</dt><dd className="text-[17px]">{text}</dd></div>)}</dl>
          </div>
        </section>

        <section className="bg-tangerine">
          <div className="mx-auto flex max-w-[1320px] flex-wrap items-end justify-between gap-10 px-5 py-20 sm:px-10 lg:py-28">
            <h2 className="max-w-3xl text-[clamp(34px,5vw,68px)] leading-[1.02] font-medium tracking-[-0.04em]">Ask your documents something.</h2>
            <div className="flex flex-wrap gap-3"><Button size="lg" asChild><Link href="/app">Explore Workspace</Link></Button><Button size="lg" variant="outline" className="border-ink hover:bg-[#f08a55]" asChild><Link href="/register">Create an account</Link></Button></div>
          </div>
        </section>
      </main>

      <footer className="on-dark bg-ink text-ivory">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-start justify-between gap-10 px-5 py-14 sm:px-10">
          <div><Wordmark /><p className="mt-3 max-w-xs text-ivory/70">Turn organizational knowledge into actionable intelligence.</p></div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-14 gap-y-2.5 text-[15px]">{NAV.map(([label, href]) => <a key={href} href={href} className="rounded text-ivory/80 hover:text-ivory">{label}</a>)}<Link href="/login" className="rounded text-ivory/80 hover:text-ivory">Sign in</Link><a href="/api/docs" className="rounded text-ivory/80 hover:text-ivory">API reference</a></nav>
          <p className="w-full border-t border-white/15 pt-6 text-sm text-ivory/60">Meridian Works and its documents are fictional and were written for this demonstration.</p>
        </div>
      </footer>
    </>
  );
}
