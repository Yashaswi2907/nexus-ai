"use client";

import { Activity, BarChart3, Building2, ClipboardList, Clock3, FileStack, FlaskConical, GitCompareArrows, Home, Library, LogOut, Menu as MenuIcon, MessageSquareText, Server, Settings, ShieldCheck, SlidersHorizontal, Users, X, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as RDialog } from "radix-ui";
import { useEffect, useState, type ReactNode } from "react";
import { Mark, Wordmark } from "@/components/brand";
import { Button, ErrorState, Menu } from "@/components/ui";
import { ROLE_LABEL, cn } from "@/lib/format";
import { useAuth } from "@/stores/auth";
import { useChat } from "@/stores/chat";
import { toast } from "@/stores/toast";
import type { Me } from "@/types/api";

type Item = { href: string; label: string; icon: LucideIcon };
const WORK: Item[] = [
  { href: "/app", label: "Overview", icon: Home },
  { href: "/app/assistant", label: "AI Assistant", icon: MessageSquareText },
  { href: "/app/library", label: "Knowledge Library", icon: Library },
  { href: "/app/documents", label: "Documents", icon: FileStack },
  { href: "/app/compare", label: "Compare Documents", icon: GitCompareArrows },
  { href: "/app/history", label: "History", icon: Clock3 },
  { href: "/app/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/app/settings", label: "Settings", icon: Settings },
];
const ADMIN: Item[] = [
  { href: "/app/admin", label: "Organization", icon: Building2 },
  { href: "/app/admin/people", label: "People and roles", icon: Users },
  { href: "/app/admin/knowledge", label: "Document access", icon: ShieldCheck },
  { href: "/app/admin/audit", label: "Audit log", icon: ClipboardList },
  { href: "/app/admin/evaluations", label: "Evaluations", icon: FlaskConical },
  { href: "/app/admin/monitoring", label: "Monitoring", icon: Activity },
  { href: "/app/admin/configuration", label: "AI configuration", icon: SlidersHorizontal },
];
const MANAGER: Item[] = [{ href: "/app/admin/people", label: "My department", icon: Users }];
const PLATFORM: Item[] = [{ href: "/app/platform", label: "Platform console", icon: Server }];

export function navigation(user: Me): { title: string | null; items: Item[] }[] {
  const role = user.active?.role;
  return [
    ...(role ? [{ title: null, items: WORK }] : []),
    ...(role === "org_admin" ? [{ title: "Administration", items: ADMIN }] : role === "department_manager" ? [{ title: "Management", items: MANAGER }] : []),
    ...(user.is_superadmin ? [{ title: "Platform", items: PLATFORM }] : []),
  ];
}

function NavList({ user, layoutId, onNavigate }: { user: Me; layoutId: string; onNavigate?: () => void }) {
  const path = usePathname();
  const groups = navigation(user);
  const active = groups.flatMap((g) => g.items).filter((i) => path === i.href || (i.href !== "/app" && path.startsWith(`${i.href}/`))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="Main" className="scroll-slim flex-1 overflow-y-auto pb-4 pl-3">
      {groups.map((group) => (
        <div key={group.title ?? "work"} className="mb-5">
          {group.title && <p className="mb-1 pl-3 text-[13px] text-ivory/60">{group.title}</p>}
          <ul>
            {group.items.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href} onClick={onNavigate} aria-current={active === href ? "page" : undefined}
                  className={cn("relative flex h-10 items-center gap-3 rounded-l-[5px] pr-3 pl-3 text-sm font-medium transition-colors", active === href ? "text-ink" : "text-ivory/80 hover:text-ivory")}
                >
                  {/* The active page is an index tab that joins the sheet beside it. */}
                  {active === href && <motion.span layoutId={layoutId} className="absolute inset-0 rounded-l-[5px] bg-ivory" transition={{ type: "spring", stiffness: 520, damping: 42 }} />}
                  <Icon className={cn("relative size-[17px]", active === href && "text-ember")} aria-hidden /><span className="relative">{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Account({ user }: { user: Me }) {
  const { logout, switchOrganization } = useAuth();
  const router = useRouter();
  const initials = user.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const others = user.memberships.filter((m) => m.organization_id !== user.active?.organization_id);
  return (
    <div className="border-t border-white/12 p-3">
      <Menu
        align="start"
        trigger={
          <button className="flex w-full items-center gap-3 rounded-control p-2 text-left hover:bg-white/8">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sage text-[13px] font-semibold text-ink">{initials}</span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-medium">{user.full_name}</span>
              <span className="block truncate text-[13px] text-ivory/65">{user.active ? ROLE_LABEL[user.active.role] : "Platform operator"}</span>
            </span>
          </button>
        }
        items={[
          user.active && { label: "Settings", icon: <Settings className="size-4" />, onSelect: () => router.push("/app/settings") },
          ...others.map((m) => ({ label: `Switch to ${m.organization_name}`, icon: <Building2 className="size-4" />, onSelect: () => void switchOrganization(m.organization_id).then(() => { useChat.getState().reset(); router.push("/app"); }, toast.error) })),
          { label: "Sign out", icon: <LogOut className="size-4" />, onSelect: () => { useChat.getState().reset(); void logout(); } },
        ]}
      />
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { status, user, error, restore } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => void restore(), [restore]);
  useEffect(() => {
    if (status === "guest") router.replace("/login");
    else if (status === "ready" && user && !user.active && !(user.is_superadmin && path === "/app/platform")) router.replace(user.is_superadmin ? "/app/platform" : "/onboarding");
  }, [status, user, path, router]);

  if (status === "error") return <main className="mx-auto max-w-xl px-6 py-24"><ErrorState error={error} onRetry={() => void restore()} /></main>;
  if (status !== "ready" || !user || (!user.active && !user.is_superadmin)) {
    return <div role="status" aria-label="Opening your workspace" className="grid min-h-dvh place-items-center"><Mark className="size-10 animate-[spin_2.4s_linear_infinite]" /></div>;
  }
  const full = path === "/app/assistant";
  const allowed = navigation(user).some((g) => g.items.some((i) => path === i.href || (i.href !== "/app" && path.startsWith(`${i.href}/`))));
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <a href="#content" className="sr-only z-50 bg-lime px-4 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <aside className="on-dark sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-ink text-ivory lg:flex">
        <Link href="/app" className="m-3 mb-1 rounded p-3 pb-1"><Wordmark /></Link>
        <p className="mb-5 truncate px-6 text-[13px] text-ivory/65">{user.active?.organization_name ?? "Platform"}</p>
        <NavList user={user} layoutId="nav" />
        <Account user={user} />
      </aside>
      <div className="on-dark sticky top-0 z-30 flex h-14 items-center justify-between bg-ink px-4 text-ivory lg:hidden">
        <Link href="/app" className="rounded"><Wordmark /></Link>
        <RDialog.Root open={open} onOpenChange={setOpen}>
          <RDialog.Trigger asChild><button aria-label="Open navigation" className="-mr-2 grid size-10 place-items-center rounded"><MenuIcon className="size-5" /></button></RDialog.Trigger>
          <RDialog.Portal>
            <RDialog.Overlay className="overlay fixed inset-0 z-40 bg-ink/50" />
            <RDialog.Content aria-describedby={undefined} className="drawer on-dark fixed inset-y-0 left-0 z-50 flex w-[min(300px,86vw)] flex-col bg-ink text-ivory">
              <div className="flex items-center justify-between p-4">
                <RDialog.Title className="truncate text-sm text-ivory/75">{user.active?.organization_name ?? "Platform"}</RDialog.Title>
                <RDialog.Close asChild><button aria-label="Close navigation" className="grid size-10 place-items-center rounded"><X className="size-5" /></button></RDialog.Close>
              </div>
              <NavList user={user} layoutId="nav-mobile" onNavigate={() => setOpen(false)} />
              <Account user={user} />
            </RDialog.Content>
          </RDialog.Portal>
        </RDialog.Root>
      </div>
      <motion.main key={`${user.active?.organization_id}:${path}`} id="content" tabIndex={-1} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }} className={cn("min-w-0 flex-1 outline-none", !full && "px-5 py-8 sm:px-8 lg:px-12 lg:py-10")}>
        {allowed ? (full ? children : <div className="mx-auto max-w-[1180px]">{children}</div>) : (
          <div className="mx-auto max-w-xl py-16">
            <h1 className="text-2xl font-medium">You don&apos;t have access to this page</h1>
            <p className="mt-2 mb-5 text-graphite">It is reserved for administrators. Ask one if you need something changed.</p>
            <Button asChild><Link href="/app">Back to overview</Link></Button>
          </div>
        )}
      </motion.main>
    </div>
  );
}
