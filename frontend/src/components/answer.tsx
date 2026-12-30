import { Fragment, type ReactNode } from "react";

/** Render the small set of formatting answers use. Text stays text, so nothing in a document can become markup. */
function inline(text: string, onCite?: (n: number) => void, active?: number | null): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\[\d+\]|\[S\d+\])/g).filter(Boolean).map((part, i) => {
    const cite = /^\[(\d+)\]$/.exec(part);
    if (cite) {
      const n = Number(cite[1]);
      return (
        <button
          key={i} onClick={() => onCite?.(n)} aria-label={`Show source ${n}`} aria-pressed={active === n}
          className="tnum mx-0.5 inline-grid h-[18px] min-w-[18px] -translate-y-px place-items-center rounded-[3px] bg-sand px-1 align-middle text-[11px] leading-none font-semibold text-ember transition-colors hover:bg-tangerine hover:text-ink aria-pressed:bg-tangerine aria-pressed:text-ink"
        >{n}</button>
      );
    }
    if (/^\[S\d+\]$/.test(part)) return <sup key={i} className="mx-0.5 text-[11px] text-muted">{part.slice(2, -1)}</sup>;
    if (part.startsWith("**")) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function Answer({ text, onCite, active, streaming }: { text: string; onCite?: (n: number) => void; active?: number | null; streaming?: boolean }) {
  const blocks: ({ kind: "p"; text: string } | { kind: "ul" | "ol"; items: string[] })[] = [];
  for (const line of text.split("\n")) {
    const bullet = /^\s*[-*•]\s+(.*)/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)/.exec(line);
    const last = blocks.at(-1);
    if (bullet || numbered) {
      const kind = bullet ? "ul" : "ol";
      const item = (bullet ?? numbered)![1];
      if (last?.kind === kind) last.items.push(item);
      else blocks.push({ kind, items: [item] });
    } else if (line.trim()) blocks.push({ kind: "p", text: line.replace(/^#+\s*/, "") });
  }
  return (
    <div className={`prose-width space-y-3 text-[15.5px] leading-[1.65] ${streaming ? "streaming" : ""}`}>
      {blocks.map((b, i) => b.kind === "p" ? <p key={i}>{inline(b.text, onCite, active)}</p> : (
        <b.kind key={i} className={`space-y-1.5 pl-5 marker:text-tangerine ${b.kind === "ul" ? "list-disc" : "list-decimal"}`}>{b.items.map((item, j) => <li key={j} className="pl-1">{inline(item, onCite, active)}</li>)}</b.kind>
      ))}
    </div>
  );
}
