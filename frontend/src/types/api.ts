export type Role = "org_admin" | "department_manager" | "employee";
export type AccessLevel = "organization" | "department" | "restricted";
export type VersionStatus = "queued" | "processing" | "ready" | "failed";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
export interface Department {
  id: string;
  name: string;
  description: string;
  people?: number;
  documents?: number;
}
export interface Membership {
  organization_id: string;
  organization_name: string;
  role: Role;
  department: Department | null;
}
export interface Me {
  id: string;
  email: string;
  full_name: string;
  is_superadmin: boolean;
  preferences: { reduce_motion?: boolean; show_agent_steps?: boolean };
  created_at: string;
  active: Membership | null;
  memberships: Membership[];
}
export interface Session {
  access_token: string;
  expires_in: number;
  user: Me;
}
export interface Version {
  id: string;
  version_number: number;
  file_name: string;
  file_type: "pdf" | "docx" | "txt" | "csv" | "xlsx";
  file_size: number;
  sha256: string;
  status: VersionStatus;
  stage: string;
  error: string | null;
  page_count: number;
  chunk_count: number;
  flagged_chunks: number;
  embedding_model: string | null;
  processing_ms: number | null;
  created_at: string;
}
export interface Doc {
  id: string;
  title: string;
  description: string;
  access_level: AccessLevel;
  department: Department | null;
  uploaded_by: string | null;
  is_demo: boolean;
  can_manage: boolean;
  current_version_id: string | null;
  latest_version: Version;
  version_count: number;
  created_at: string;
  updated_at: string;
}
export interface DocDetail extends Doc {
  versions: Version[];
}
export interface UploadItem {
  file_name: string;
  ok: boolean;
  document: Doc | null;
  error: { code: string; message: string; details?: { document_id?: string; title?: string } } | null;
}
export interface ContentPage {
  page_number: number;
  blocks: { type: "heading" | "paragraph" | "table"; text: string; section: string; flagged: boolean }[];
}
export interface DocContent {
  version_id: string;
  version_number: number;
  pages: ContentPage[];
  total_pages: number;
  page: number;
  page_size: number;
}
export interface Permission {
  id: string;
  kind: "user" | "department";
  name: string;
  email: string | null;
}
export interface SearchHit {
  chunk_id: string;
  document_id: string;
  version_id: string;
  version_number: number;
  title: string;
  file_type: string;
  page_number: number;
  section: string;
  text: string;
  score: number;
  ranks: { dense: number | null; lexical: number | null; fused: number };
}
export interface SearchResult {
  query: string;
  strategy: string;
  hits: SearchHit[];
  timings: Record<string, number>;
  searched_documents: number;
}
export interface Clause {
  text: string;
  page: number;
  section: string;
}
export type DiffKind = "changed" | "added" | "removed" | "common";
export interface DiffRow {
  kind: DiffKind;
  base: Clause | null;
  target: Clause | null;
  diff?: { op: "equal" | "replace" | "delete" | "insert"; base: string; target: string }[];
}
export interface CompareDoc {
  document_id: string;
  version_id: string;
  title: string;
  version_number: number;
  file_type: string;
}
export interface CompareResult {
  base: CompareDoc;
  comparisons: { target: CompareDoc; counts: Record<DiffKind, number>; similarity: number; sections: { title: string; rows: DiffRow[] }[] }[];
}
export interface Citation {
  number: number;
  chunk_id: string;
  document_id: string;
  version_id: string;
  version_number: number;
  title: string;
  file_type: string;
  page_number: number;
  section: string;
  passage: string;
  score: number;
}
export interface Step {
  key: string;
  agent: string;
  label: string;
  status: "running" | "done";
  attempt: number;
  duration_ms?: number;
  detail?: string;
}
export type Rating = "helpful" | "partially_correct" | "incorrect";
export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  meta: {
    documents?: { id: string; title: string }[];
    status?: "verified" | "partial" | "abstained" | "conversational";
    engine?: string;
    verification?: { supported: number; total: number; removed: { text: string; reason: string }[] };
    metrics?: { total_ms: number; prompt_tokens: number; completion_tokens: number; retries: number };
  };
  created_at: string;
  feedback: { rating: Rating; comment: string } | null;
  steps: Step[];
}
export interface Conversation {
  id: string;
  title: string;
  is_saved: boolean;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}
export interface ConversationDetail extends Conversation {
  messages: Message[];
}
export type ChatEvent =
  | { type: "conversation"; conversation_id: string; title: string; user_message_id: string }
  | { type: "run"; run_id: string; engine: string }
  | ({ type: "step" } & Step)
  | { type: "token"; text: string }
  | { type: "draft_reset"; reason: string }
  | { type: "notice"; text: string }
  | { type: "message"; message: Message }
  | { type: "error"; code: string; message: string; request_id?: string };

export interface Analytics {
  scope: "organization" | "you";
  days: number;
  totals: {
    questions: number; answered: number; abstained: number; failed: number; active_people: number; average_latency_ms: number | null;
    prompt_tokens: number; completion_tokens: number; documents: number;
  };
  daily: { date: string; questions: number; answered: number }[];
  outcomes: { status: string; count: number }[];
  engines: { engine: string; count: number }[];
  feedback: Record<Rating, number>;
  documents_by_type: { file_type: string; count: number }[];
  most_cited: { document_id: string; title: string; answers: number }[];
}
export interface Monitoring {
  days: number;
  requests: { total: number; successful: number; rejected: number; failed: number; average_ms: number | null; p95_ms: number | null };
  daily: { date: string; requests: number; failed: number }[];
  routes: { method: string; route: string; count: number; average_ms: number; p95_ms: number; failed: number }[];
  agents: {
    runs: number; failed: number; verification_failures: number; retries: number; tokens: number; average_ms: number | null;
    retrieval_ms: number | null; generation_ms: number | null; verification_ms: number | null;
  };
  steps: { label: string; agent: string; count: number; average_ms: number; p95_ms: number }[];
  ingestion: { ready: number; queued: number; processing: number; failed: number; average_ms: number | null };
}
export interface Health {
  status: "ok" | "degraded";
  services: { name: string; status: "ok" | "down" | "off"; detail: string; latency_ms: number }[];
}
export interface AuditEntry {
  id: string;
  action: string;
  actor: string | null;
  resource_type: string;
  resource_id: string | null;
  summary: string;
  ip_address: string | null;
  request_id: string | null;
  created_at: string;
}
export interface Member {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  is_active: boolean;
  department: { id: string; name: string } | null;
  last_login_at: string | null;
  joined_at: string;
}
export interface Invitation {
  id: string;
  email: string;
  role: Role;
  expires_at: string;
}
export interface RoleInfo {
  role: Role;
  label: string;
  summary: string;
  can: string[];
  people: number;
}
export interface AdminOverview {
  organization: { id: string; name: string; is_demo: boolean; created_at: string };
  summary: Record<"people" | "documents" | "conversations" | "failed_files" | "active_this_week" | "storage_bytes" | "flagged_passages", number>;
  recent_activity: AuditEntry[];
}
export interface OrgSettings {
  name: string;
  llm_model: string;
  default_model: string;
  strategy: string;
  top_k: number;
  strategies: { key: string; label: string }[];
  ollama_reachable: boolean;
  installed_models: string[];
  embedding_model: string;
  reranker_model: string;
}
export type EvalSummary = Record<string, number | string | null> & { label: string };
export interface EvalRun {
  id: string;
  dataset: string;
  status: "queued" | "running" | "completed" | "failed";
  progress: number;
  config: { strategies: string[]; top_k: number; include_answers: boolean; embedding_model: string; reranker_model: string; questions: number; rrf_k: number; candidates: number };
  summary: Record<string, EvalSummary>;
  error: string | null;
  duration_ms: number | null;
  created_at: string;
}
export interface EvalDetail extends EvalRun {
  results: { strategy: string; question_id: string; question: string; metrics: Record<string, number | string | null>; retrieved: { title: string; page_number: number; section: string; score: number; relevant: boolean }[]; answer: string | null }[];
}
export interface EvalOptions {
  datasets: { id: string; name: string; description: string; questions: number; missing_documents: string[] }[];
  strategies: { key: string; label: string }[];
  ragas_installed: boolean;
  cost_assumptions: { watts: number; price_per_kwh: number };
}
export interface PlatformOverview {
  organizations: { id: string; name: string; is_active: boolean; is_demo: boolean; people: number; documents: number; created_at: string }[];
  monitoring: Monitoring;
  health: Health;
}
