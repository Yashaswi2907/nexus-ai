"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Wordmark } from "@/components/brand";
import { useAuth } from "@/stores/auth";

/** A drawer of index cards: the front one is the form, the ones behind say what is inside. */
const TABS = ["Policies", "Handbooks", "Reports", "Registers"];

export function AuthFrame({ title, lead, children, footer }: { title: string; lead?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const { status, user, restore } = useAuth();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => void restore(), [restore]);
  useEffect(() => {
    if (status !== "ready" || !user) return;
    const home = user.active ? "/app" : user.is_superadmin ? "/app/platform" : "/onboarding";
    if (path !== home) router.replace(home);
  }, [status, user, router, path]);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="on-dark relative hidden overflow-hidden bg-ink p-12 text-ivory lg:flex lg:flex-col">
        <Link href="/" className="self-start rounded"><Wordmark /></Link>
        <div className="mt-auto max-w-md pb-6">
          <p className="font-serif text-[34px] leading-[1.18] tracking-[-0.01em]">Ask a question. Get the answer, the document and the page it came from.</p>
        </div>
        <div className="relative mt-10 h-56" aria-hidden>
          {TABS.map((tab, i) => (
            <div key={tab} className="absolute right-0 left-0" style={{ top: i * 44, zIndex: i }}>
              <div className="ml-[var(--x)] inline-block rounded-t-[5px] px-4 pt-1.5 pb-1 text-[13px] font-medium text-ink" style={{ "--x": `${i * 20}%`, background: ["#8c9b82", "#c7f05a", "#e8753d", "#f5f1e8"][i] } as React.CSSProperties}>{tab}</div>
              <div className="h-60 rounded-t-[3px]" style={{ background: ["#8c9b82", "#c7f05a", "#e8753d", "#f5f1e8"][i] }} />
            </div>
          ))}
        </div>
      </aside>
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <Link href="/" className="self-start rounded lg:hidden"><Wordmark /></Link>
        <div className="m-auto w-full max-w-[400px] py-10">
          <h1 className="text-[32px] leading-tight font-medium tracking-[-0.02em]">{title}</h1>
          {lead && <p className="mt-2 text-graphite">{lead}</p>}
          <div className="mt-8">{children}</div>
          {footer && <p className="mt-8 border-t pt-5 text-sm text-graphite">{footer}</p>}
        </div>
      </main>
    </div>
  );
}
