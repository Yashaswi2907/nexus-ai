"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { AlertTriangle, Check, X } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, type ReactNode } from "react";
import { queryClient } from "@/lib/query";
import { useAuth } from "@/stores/auth";
import { useToasts } from "@/stores/toast";

function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-end gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
            className="on-dark pointer-events-auto flex max-w-md items-start gap-3 rounded-md bg-ink py-3 pr-2 pl-4 text-sm text-ivory shadow-xl"
          >
            {t.tone === "success" ? <Check className="mt-0.5 size-4 shrink-0 text-lime" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden />}
            <span className="min-w-0 flex-1">{t.text}</span>
            <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="rounded p-1 text-ivory/70 hover:text-ivory"><X className="size-3.5" /></button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const reduce = useAuth((s) => s.user?.preferences.reduce_motion ?? false);
  useEffect(() => void document.documentElement.classList.toggle("reduce-motion", reduce), [reduce]);
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion={reduce ? "always" : "user"}>{children}<Toaster /></MotionConfig>
    </QueryClientProvider>
  );
}
