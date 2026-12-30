"use client";

import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { Dialog as RDialog, DropdownMenu as RMenu, Slot, Switch as RSwitch } from "radix-ui";
import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/format";

const BUTTON = {
  primary: "bg-ink text-ivory hover:bg-coal",
  accent: "bg-tangerine text-ink hover:bg-[#f08a55]",
  outline: "border border-[#b9b2a1] bg-transparent text-ink hover:border-ink hover:bg-paper",
  ghost: "text-graphite hover:bg-sand hover:text-ink",
  danger: "bg-brick text-white hover:bg-[#8a1f15]",
};

export function Button({
  variant = "primary", size = "md", busy, asChild, className, children, disabled, ...props
}: ComponentProps<"button"> & { variant?: keyof typeof BUTTON; size?: "sm" | "md" | "lg" | "icon"; busy?: boolean; asChild?: boolean }) {
  const Tag = asChild ? Slot.Root : "button";
  return (
    <Tag
      type={asChild ? undefined : "button"}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
        { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-sm", lg: "h-12 px-6 text-[15px]", icon: "size-9" }[size], BUTTON[variant], className,
      )}
      {...props}
    >
      {asChild ? children : <>{busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{children}</>}
    </Tag>
  );
}

const CONTROL = "w-full rounded-control border border-[#b9b2a1] bg-paper px-3 text-ink transition-colors placeholder:text-[#77786f] hover:border-graphite focus-visible:border-ink aria-invalid:border-brick";

export const Input = ({ className, ...props }: ComponentProps<"input">) => <input className={cn(CONTROL, "h-10", className)} {...props} />;
export const Textarea = ({ className, ...props }: ComponentProps<"textarea">) => <textarea className={cn(CONTROL, "min-h-24 py-2", className)} {...props} />;
export const Select = ({ className, ...props }: ComponentProps<"select">) => <select className={cn(CONTROL, "h-10 w-auto pr-8", className)} {...props} />;

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {children({ id, "aria-describedby": note ? `${id}-note` : undefined, "aria-invalid": error ? true : undefined })}
      {note && <p id={`${id}-note`} className={cn("text-[13px]", error ? "text-brick" : "text-muted")}>{note}</p>}
    </div>
  );
}

export function Switch({ label, hint, ...props }: ComponentProps<typeof RSwitch.Root> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <div>
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        {hint && <p className="text-[13px] text-muted">{hint}</p>}
      </div>
      <RSwitch.Root id={id} className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full bg-[#8f8a7c] transition-colors data-[state=checked]:bg-ink" {...props}>
        <RSwitch.Thumb className="block size-4.5 translate-x-1 rounded-full bg-paper transition-transform data-[state=checked]:translate-x-5.5 data-[state=checked]:bg-lime" />
      </RSwitch.Root>
    </div>
  );
}

export function Dialog({ open, onOpenChange, title, description, children, wide }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="overlay fixed inset-0 z-50 bg-ink/45" />
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-4">
          <RDialog.Content
            className={cn("dialog scroll-slim pointer-events-auto max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-md bg-paper p-6 shadow-2xl", wide ? "max-w-2xl" : "max-w-md")}
            {...(description ? {} : { "aria-describedby": undefined })}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <RDialog.Title className="text-xl font-medium">{title}</RDialog.Title>
                {description && <RDialog.Description className="mt-1 text-sm text-muted">{description}</RDialog.Description>}
              </div>
              <RDialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close" className="-mr-2 -mt-1"><X className="size-4" /></Button></RDialog.Close>
            </div>
            {children}
          </RDialog.Content>
        </div>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Confirm({ open, onOpenChange, title, body, action, busy, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; body: ReactNode; action: string; busy?: boolean; onConfirm: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={body}>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant="danger" busy={busy} onClick={onConfirm}>{action}</Button>
      </div>
    </Dialog>
  );
}

export function Menu({ trigger, items, align = "end" }: { trigger: ReactNode; align?: "start" | "end"; items: ({ label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean } | false | null | undefined)[] }) {
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>{trigger}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content align={align} sideOffset={6} className="dialog z-50 min-w-44 rounded-md border bg-paper p-1 shadow-lg">
          {items.filter((i) => !!i).map((item) => (
            <RMenu.Item key={item.label} onSelect={item.onSelect} className={cn("flex cursor-pointer items-center gap-2.5 rounded-[3px] px-2.5 py-2 text-sm outline-none data-highlighted:bg-sand", item.danger && "text-brick")}>
              {item.icon}{item.label}
            </RMenu.Item>
          ))}
        </RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cn("skeleton h-4", className)} aria-hidden />;

export function LoadingRows({ rows = 5, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y border-y">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-6 py-4">
          <Skeleton className="h-4 flex-1" /><Skeleton className="hidden h-4 w-28 sm:block" /><Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

/** Three index cards, the last one still blank. */
function BlankCards() {
  return (
    <svg viewBox="0 0 132 84" className="h-20 w-auto" aria-hidden>
      <g fill="none" stroke="#171b18" strokeWidth="1.4">
        <path d="M14 26V16h26l4 6h46v44H14z" fill="#e9e3d5" />
        <path d="M26 34V24h22l4 6h52v44H26z" fill="#fbf9f3" />
        <path d="M38 42V32h34l4 6h44v40H38z" fill="#fff" strokeDasharray="4 3" />
      </g>
      <path d="M48 52h36M48 60h24" stroke="#e8753d" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 border-y py-12 sm:flex-row sm:items-center sm:gap-10">
      <BlankCards />
      <div className="max-w-lg">
        <h3 className="text-lg font-medium">{title}</h3>
        <div className="mt-1 text-graphite">{body}</div>
        {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-4 border-l-4 border-brick bg-paper px-5 py-4">
      <AlertTriangle className="size-5 text-brick" aria-hidden />
      <p className="min-w-0 flex-1">{error instanceof Error ? error.message : String(error)}</p>
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function PageHeader({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[28px] leading-tight font-medium tracking-[-0.02em]">{title}</h1>
        {lead && <p className="mt-1.5 max-w-2xl text-graphite">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

const TONES = { neutral: "bg-sand text-graphite", good: "bg-[#dcead8] text-moss", warn: "bg-[#f9e2d3] text-ember", bad: "bg-[#f6d9d4] text-brick", dark: "bg-ink text-lime" };
export const Tag = ({ tone = "neutral", children, className, title }: { tone?: keyof typeof TONES; children: ReactNode; className?: string; title?: string }) => (
  <span title={title} className={cn("inline-flex items-center gap-1.5 rounded-[3px] px-2 py-0.5 text-[12.5px] font-medium whitespace-nowrap", TONES[tone], className)}>{children}</span>
);

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1) return null;
  return (
    <nav aria-label="Pages" className="mt-5 flex items-center justify-between text-sm text-muted">
      <span className="tnum">{(page - 1) * pageSize + 1} to {Math.min(total, page * pageSize)} of {total}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft className="size-4" aria-hidden />Previous</Button>
        <Button variant="outline" size="sm" disabled={page === pages} onClick={() => onPage(page + 1)}>Next<ChevronRight className="size-4" aria-hidden /></Button>
      </div>
    </nav>
  );
}

/** One ruled strip of figures instead of a row of cards. */
export function Figures({ items }: { items: { label: string; value: ReactNode; note?: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 border-y sm:grid-cols-3 xl:flex">
      {items.map((item) => (
        <div key={item.label} className="flex-1 border-line py-4 pr-4 xl:border-l xl:pl-5 xl:first:border-l-0 xl:first:pl-0">
          <dt className="text-[13px] text-muted">{item.label}</dt>
          <dd className="tnum font-display mt-0.5 text-2xl font-medium tracking-[-0.01em]">{item.value}</dd>
          {item.note && <dd className="text-[13px] text-muted">{item.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Table({ head, children, label }: { head: (string | { label: string; right?: boolean; hide?: boolean })[]; children: ReactNode; label: string }) {
  return (
    <div className="scroll-slim overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-ink">
            {head.map((h) => {
              const column = typeof h === "string" ? { label: h } : h;
              return <th key={column.label} scope="col" className={cn("pr-4 pb-2 text-[13px] font-medium whitespace-nowrap text-muted last:pr-0", "right" in column && column.right && "text-right")}>{"hide" in column && column.hide ? <span className="sr-only">{column.label}</span> : column.label}</th>;
            })}
          </tr>
        </thead>
        <tbody className="divide-y [&_td]:py-3 [&_td]:pr-4 [&_td:last-child]:pr-0">{children}</tbody>
      </table>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (value: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-0.5 rounded-control bg-sand p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} className={cn("rounded-[4px] px-3 py-1.5 text-[13px] font-medium transition-colors", o.value === value ? "bg-ink text-ivory" : "text-graphite hover:text-ink")}>{o.label}</button>
      ))}
    </div>
  );
}
