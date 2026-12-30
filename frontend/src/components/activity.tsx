import { ago } from "@/lib/format";
import type { AuditEntry } from "@/types/api";

export const ACTIONS: Record<string, string> = {
  "auth.login": "signed in", "auth.login_failed": "failed to sign in", "user.registered": "created an account", "user.password_changed": "changed their password", "user.invited": "invited",
  "user.invitation_cancelled": "cancelled an invitation for", "user.updated": "updated", "organization.created": "created the organization", "organization.settings_changed": "changed settings:",
  "organization.suspended": "suspended", "organization.activated": "reactivated", "department.created": "added the department", "department.updated": "updated the department", "department.deleted": "deleted the department",
  "document.uploaded": "uploaded", "document.version_uploaded": "uploaded a new version of", "document.updated": "edited", "document.deleted": "deleted", "document.reindexed": "re-indexed", "document.downloaded": "downloaded",
  "document.compared": "compared", "document.access_granted": "gave access to", "document.access_revoked": "removed access to", "answer.rated": "rated an answer", "evaluation.started": "started an evaluation of",
};

export const ActivityRow = ({ entry }: { entry: AuditEntry }) => (
  <li className="flex items-baseline justify-between gap-6 py-2.5 text-sm">
    <span className="min-w-0"><span className="font-medium">{entry.actor ?? "Someone"}</span> {ACTIONS[entry.action] ?? entry.action} <span className="break-words">{entry.summary}</span></span>
    <time dateTime={entry.created_at} className="shrink-0 text-[13px] text-muted">{ago(entry.created_at)}</time>
  </li>
);
