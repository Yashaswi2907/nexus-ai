"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, FileUp, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useRef, useState, type DragEvent } from "react";
import { Button, Dialog, Field, Select, Tag } from "@/components/ui";
import { ACCESS_LABEL, bytes, cn } from "@/lib/format";
import { queryClient } from "@/lib/query";
import { ApiError, api, upload } from "@/services/api";
import { useAuth } from "@/stores/auth";
import type { AccessLevel, Department, Doc, UploadItem, Version } from "@/types/api";

const EDGE: Record<string, string> = { pdf: "#e8753d", docx: "#8c9b82", xlsx: "#1f8a70", csv: "#c7f05a", txt: "#88877f" };

/** A page with a coloured edge and its extension, so file types can be told apart at a glance. */
export function FileGlyph({ type, className }: { type: string; className?: string }) {
  return (
    <span className={cn("relative grid h-10 w-8 shrink-0 place-items-end rounded-[2px] border border-[#b9b2a1] bg-white pb-0.5", className)} aria-hidden>
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: EDGE[type] ?? "#88877f" }} />
      <span className="w-full pl-1 text-center text-[8px] leading-tight font-semibold tracking-tighter text-graphite">{type.toUpperCase()}</span>
    </span>
  );
}

const STAGES: Record<string, string> = { queued: "Waiting", extracting: "Reading text", chunking: "Splitting into passages", embedding: "Learning meaning", indexing: "Adding to search" };

export function VersionStatusTag({ version }: { version: Version }) {
  if (version.status === "ready" && version.stage === "ready") return <Tag tone="good"><Check className="size-3" aria-hidden />Ready</Tag>;
  if (version.status === "failed") return <Tag tone="bad" title={version.error ?? undefined}><AlertTriangle className="size-3" aria-hidden />Failed</Tag>;
  return <Tag tone="warn"><Loader2 className="size-3 animate-spin" aria-hidden />{STAGES[version.stage] ?? "Processing"}</Tag>;
}

export const isBusy = (doc: Doc) => doc.latest_version.status === "queued" || doc.latest_version.status === "processing" || (doc.latest_version.stage !== "ready" && doc.latest_version.status !== "failed");

export const useDepartments = () => useQuery({ queryKey: ["departments"], queryFn: () => api.get<Department[]>("/departments") });

/** Which audiences this person is allowed to choose. */
export function useAudiences() {
  const active = useAuth((s) => s.user?.active);
  const admin = active?.role === "org_admin";
  const levels: AccessLevel[] = [...(admin ? (["organization"] as const) : []), ...(admin || active?.department ? (["department"] as const) : []), "restricted"];
  return { admin, levels, ownDepartment: active?.department ?? null };
}

export function AudienceFields({ level, department, onChange }: { level: AccessLevel; department: string; onChange: (level: AccessLevel, department: string) => void }) {
  const { admin, levels, ownDepartment } = useAudiences();
  const departments = useDepartments();
  const choices = admin ? (departments.data ?? []) : ownDepartment ? [ownDepartment] : [];
  const HINT: Record<AccessLevel, string> = {
    organization: "Everyone in your organization can read it and get answers from it.",
    department: "Only the chosen department, admins and people you add.",
    restricted: "Only you, admins and people you add.",
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Who can see it" hint={HINT[level]}>
        {(p) => <Select {...p} className="w-full" value={level} onChange={(e) => onChange(e.target.value as AccessLevel, department || (ownDepartment?.id ?? ""))}>{levels.map((l) => <option key={l} value={l}>{ACCESS_LABEL[l]}</option>)}</Select>}
      </Field>
      <Field label="Department" hint={level === "department" && !department ? "Choose one to continue" : undefined}>
        {(p) => <Select {...p} className="w-full" value={department} onChange={(e) => onChange(level, e.target.value)}><option value="">None</option>{choices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}
      </Field>
    </div>
  );
}

const TYPES = ["pdf", "docx", "txt", "csv", "xlsx"];
export const ACCEPT = TYPES.map((t) => `.${t}`).join(",");

export function UploadDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { levels, ownDepartment } = useAudiences();
  const [files, setFiles] = useState<File[]>([]);
  const [level, setLevel] = useState<AccessLevel>(levels[0]);
  const [department, setDepartment] = useState(ownDepartment?.id ?? "");
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [results, setResults] = useState<UploadItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const add = useCallback((list: FileList | null) => {
    const chosen = [...(list ?? [])];
    const wrong = chosen.filter((f) => !TYPES.includes(f.name.split(".").pop()!.toLowerCase()));
    setError(wrong.length ? `${wrong.map((f) => f.name).join(", ")} can't be used. Choose PDF, DOCX, TXT, CSV or XLSX files.` : null);
    setFiles((current) => [...current, ...chosen.filter((f) => !wrong.includes(f) && !current.some((c) => c.name === f.name && c.size === f.size))].slice(0, 10));
  }, []);

  function close(next: boolean) {
    if (progress !== null) return; // wait for the transfer
    onOpenChange(next);
    if (!next) { setFiles([]); setResults(null); setError(null); }
  }

  async function submit() {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    form.append("access_level", level);
    if (department) form.append("department_id", department);
    setProgress(0);
    setError(null);
    try {
      setResults(await upload("/documents/upload", form, setProgress));
      setFiles([]);
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setProgress(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close} title={results ? "Upload finished" : "Add documents"} wide>
      {results ? (
        <div>
          <ul className="divide-y border-y">
            {results.map((r) => (
              <li key={r.file_name} className="flex items-start gap-3 py-3 text-sm">
                {r.ok ? <Check className="mt-0.5 size-4 shrink-0 text-moss" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-brick" aria-hidden />}
                <div className="min-w-0"><p className="truncate font-medium">{r.file_name}</p>
                  <p className="text-muted">{r.ok ? "Uploaded. It becomes searchable once processing finishes." : r.error?.message}{r.error?.details?.document_id && <> <Link className="text-ember underline underline-offset-4" href={`/app/documents/${r.error.details.document_id}`}>Open it</Link></>}</p></div>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setResults(null)}>Add more</Button><Button onClick={() => close(false)}>Done</Button></div>
        </div>
      ) : (
        <div className="space-y-5">
          <div
            onDragOver={(e: DragEvent) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e: DragEvent) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
            className={cn("flex flex-col items-center gap-3 rounded-md border-2 border-dashed px-6 py-9 text-center transition-colors", over ? "border-ember bg-[#fbe9dd]" : "border-[#b9b2a1]")}
          >
            <FileUp className="size-6 text-ember" aria-hidden />
            <p>Drop files here, or <button type="button" onClick={() => input.current?.click()} className="font-medium text-ember underline underline-offset-4">choose them</button></p>
            <p className="text-[13px] text-muted">PDF, DOCX, TXT, CSV or XLSX. Up to 10 files, 25 MB each.</p>
            <input ref={input} type="file" multiple accept={ACCEPT} aria-label="Choose files" className="sr-only" tabIndex={-1} onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          </div>
          {files.length > 0 && (
            <ul className="divide-y border-y">
              {files.map((f) => (
                <li key={f.name + f.size} className="flex items-center gap-3 py-2 text-sm">
                  <FileGlyph type={f.name.split(".").pop()!.toLowerCase()} className="h-8 w-7" /><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="tnum text-muted">{bytes(f.size)}</span>
                  <Button size="sm" variant="ghost" disabled={progress !== null} onClick={() => setFiles(files.filter((x) => x !== f))} aria-label={`Remove ${f.name}`}>Remove</Button>
                </li>
              ))}
            </ul>
          )}
          <AudienceFields level={level} department={department} onChange={(l, d) => { setLevel(l); setDepartment(d); }} />
          {error && <p role="alert" className="border-l-4 border-brick bg-ivory px-4 py-3 text-sm">{error}</p>}
          {progress !== null && (
            <div role="progressbar" aria-label="Upload progress" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 bg-sand"><div className="h-full bg-tangerine transition-[width]" style={{ width: `${progress * 100}%` }} /></div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => close(false)} disabled={progress !== null}>Cancel</Button>
            <Button onClick={() => void submit()} busy={progress !== null} disabled={!files.length || (level === "department" && !department)}>{files.length > 1 ? `Upload ${files.length} files` : "Upload"}</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
