import { cn } from "@/lib/format";

/** The mark: index cards fanned around a spindle, the rotary file seen from the side. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden>
      <g stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
        {[0, 36, 72, 108, 144, 180, 252, 288, 324].map((a) => <path key={a} d="M16 10.4V3.6" transform={`rotate(${a} 16 16)`} />)}
      </g>
      <path d="M16 10.4V1.8" transform="rotate(216 16 16)" stroke="#e8753d" strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.6" fill="currentColor" />
    </svg>
  );
}

export const Wordmark = ({ className }: { className?: string }) => (
  <span className={cn("font-display inline-flex items-center gap-2.5 text-[17px] font-medium tracking-[-0.01em]", className)}><Mark />NEXUS AI</span>
);
