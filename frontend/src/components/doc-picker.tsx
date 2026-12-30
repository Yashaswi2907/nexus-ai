"use client";

import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { FileGlyph } from "@/components/doc-bits";
import { Button, Dialog, ErrorState, Input, LoadingRows } from "@/components/ui";
import { cn } from "@/lib/format";
import { api } from "@/services/api";
import type { Doc, Page } from "@/types/api";

export type Picked = { id: string; title: string };

export function DocPicker({ open, onOpenChange, title, description, selected, max, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; selected: Picked[]; max: number; onDone: (docs: Picked[]) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={description} wide>
      <PickerBody initial={selected} max={max} onDone={(docs) => { onDone(docs); onOpenChange(false); }} />
    </Dialog>
  );
}

function PickerBody({ initial, max, onDone }: { initial: Picked[]; max: number; onDone: (docs: Picked[]) => void }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(initial);
  const term = useDeferredValue(q);
  const docs = useQuery({ queryKey: ["documents", "picker", term], queryFn: () => api.get<Page<Doc>>("/documents", { q: term, status: "ready", sort: "title", page_size: 50 }) });
  const toggle = (doc: Doc) => {
    if (max === 1) return onDone([{ id: doc.id, title: doc.title }]);
    setPicked((p) => (p.some((d) => d.id === doc.id) ? p.filter((d) => d.id !== doc.id) : [...p, { id: doc.id, title: doc.title }].slice(-max)));
  };
  return (
    <div>
      <Input autoFocus type="search" placeholder="Find a document" aria-label="Find a document" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="scroll-slim my-4 max-h-[46dvh] overflow-y-auto">
        {docs.error ? <ErrorState error={docs.error} onRetry={() => void docs.refetch()} /> : docs.isPending ? <LoadingRows rows={4} /> : !docs.data.items.length ? <p className="py-6 text-muted">{q ? "No documents match." : "No documents are ready yet."}</p> : (
          <ul>
            {docs.data.items.map((d) => {
              const on = picked.some((p) => p.id === d.id);
              return (
                <li key={d.id}>
                  <button aria-pressed={on} onClick={() => toggle(d)} className={cn("flex w-full items-center gap-3 rounded-control p-2 text-left hover:bg-sand", on && "bg-sand")}>
                    <FileGlyph type={d.latest_version.file_type} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{d.title}</span><span className="text-[13px] text-muted">{d.department?.name ?? "No department"}</span></span>
                    {on && <Check className="mr-1 size-4 text-ember" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {max > 1 && (
        <div className="flex items-center justify-between gap-3 border-t pt-4">
          <span className="text-sm text-muted">{picked.length ? `${picked.length} chosen` : `Choose up to ${max}`}</span>
          <div className="flex gap-2">{picked.length > 0 && <Button variant="ghost" onClick={() => setPicked([])}>Clear</Button>}<Button onClick={() => onDone(picked)}>Use {picked.length ? "these" : "all documents"}</Button></div>
        </div>
      )}
    </div>
  );
}
