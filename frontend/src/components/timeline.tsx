"use client";

import { Check, ChevronDown, Loader2, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { cn, duration } from "@/lib/format";
import type { Step } from "@/types/api";

/** The agents' real work, one row per event the backend sent. */
export function Timeline({ steps, live, defaultOpen = false }: { steps: Step[]; live?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!steps.length && !live) return null;
  const current = [...steps].reverse().find((s) => s.status === "running");
  const total = steps.reduce((sum, s) => sum + (s.duration_ms ?? 0), 0);
  const heading = live ? (current?.label ?? "Starting") : `${steps.length} steps in ${duration(total)}`;
  return (
    <div className="mb-4">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 rounded text-[13px] font-medium text-graphite hover:text-ink">
        {live ? <Loader2 className="size-3.5 animate-spin text-ember" aria-hidden /> : <Check className="size-3.5 text-moss" aria-hidden />}
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={heading} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }} aria-live={live ? "polite" : undefined}>{heading}</motion.span>
        </AnimatePresence>
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ol initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }} className="overflow-hidden">
            {steps.map((step, i) => (
              <motion.li key={`${step.key}-${step.attempt}`} initial={live ? { opacity: 0, x: -6 } : false} animate={{ opacity: 1, x: 0 }} className="relative grid grid-cols-[18px_minmax(0,1fr)_auto] gap-x-3 pt-3 text-[13px]">
                {i < steps.length - 1 && <span className="absolute top-7 bottom-[-10px] left-[8px] w-px bg-line" aria-hidden />}
                <span className={cn("mt-0.5 grid size-[17px] place-items-center rounded-full", step.status === "running" ? "bg-tangerine" : "bg-ink")}>
                  {step.status === "running" ? <motion.span className="size-1.5 rounded-full bg-ink" animate={{ scale: [1, 1.7, 1] }} transition={{ repeat: Infinity, duration: 1.1 }} /> : step.attempt > 1 ? <RotateCcw className="size-2.5 text-lime" aria-hidden /> : <Check className="size-2.5 text-lime" aria-hidden />}
                </span>
                <span><span className="font-medium">{step.label}{step.attempt > 1 && " again"}</span> <span className="text-muted">by the {step.agent}</span>{step.detail && <span className="block text-graphite">{step.detail}</span>}</span>
                <span className="tnum text-muted">{step.duration_ms !== undefined ? duration(step.duration_ms) : "Working"}</span>
              </motion.li>
            ))}
          </motion.ol>
        )}
      </AnimatePresence>
    </div>
  );
}
