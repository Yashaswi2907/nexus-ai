import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { AccessLevel, Role, Step } from "@/types/api";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const ROLE_LABEL: Record<Role, string> = { org_admin: "Admin", department_manager: "Department manager", employee: "Employee" };
export const ACCESS_LABEL: Record<AccessLevel, string> = { organization: "Everyone", department: "Department", restricted: "Restricted" };
export const STATUS_LABEL: Record<string, string> = {
  verified: "Verified", partial: "Partly verified", abstained: "Not enough evidence", conversational: "Conversation", failed: "Failed",
};

export function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "None yet";
  if (ms < 1) return "under 1 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export const number = (n: number) => n.toLocaleString("en-US");
export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const dateTime = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function ago(iso: string, now = Date.now()): string {
  const seconds = (now - new Date(iso).getTime()) / 1000;
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86_400) return plural(Math.floor(seconds / 86_400), "day") + " ago";
  return shortDate(iso);
}

/** Replace a step in place by key and attempt, or append it. */
export function mergeStep(steps: Step[], step: Step): Step[] {
  const index = steps.findIndex((s) => s.key === step.key && s.attempt === step.attempt);
  return index === -1 ? [...steps, step] : steps.map((s, i) => (i === index ? step : s));
}

const IGNORED = new Set("a an and are as at be by can do does for from how i in is it of on or our that the this to was we what when where which who why with you my me".split(" "));

/** Split text so the words of a query can be highlighted. */
export function highlight(text: string, query: string): { text: string; hit: boolean }[] {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].filter((w) => w.length > 1 && !IGNORED.has(w));
  if (!words.length) return [{ text, hit: false }];
  const stems = words.map((w) => (w.length > 5 ? w.slice(0, -2) : w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])((?:${stems.join("|")})[\\p{L}\\p{N}]{0,4})(?![\\p{L}\\p{N}])`, "giu");
  return text.split(pattern).map((part, i) => ({ text: part, hit: i % 2 === 1 })).filter((p) => p.text);
}
