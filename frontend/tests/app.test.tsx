import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AssistantPage from "@/app/app/assistant/page";
import LoginPage from "@/app/login/page";
import { Answer } from "@/components/answer";
import { UploadDialog } from "@/components/doc-bits";
import { Providers } from "@/components/providers";
import { Shell, navigation } from "@/components/shell";
import { ago, duration, highlight, mergeStep } from "@/lib/format";
import { api, setAccessToken } from "@/services/api";
import { useAuth } from "@/stores/auth";
import { useChat } from "@/stores/chat";
import type { ChatEvent, Me, Role, Step } from "@/types/api";
import { location, router } from "./setup";

const me = (role: Role | null = "employee", extra: Partial<Me> = {}): Me => {
  const active = role ? { organization_id: "o1", organization_name: "Acme", role, department: null } : null;
  return { id: "u1", email: "a@example.com", full_name: "Ada Park", is_superadmin: false, preferences: {}, created_at: "2026-01-01T00:00:00Z", active, memberships: active ? [active] : [], ...extra };
};
const session = (user = me()) => ({ access_token: "t1", expires_in: 900, user });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const failure = (status: number, code: string, message: string) => json({ error: { code, message, request_id: "r1" } }, status);
const emptyPage = { items: [], total: 0, page: 1, page_size: 30 };

function serve(routes: Record<string, (init: RequestInit) => Response | Promise<Response>>) {
  const mock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = input.replace("/api/v1", "").split("?")[0];
    const handler = routes[`${init.method ?? "GET"} ${path}`];
    if (!handler) throw new Error(`Unexpected request: ${init.method ?? "GET"} ${path}`);
    return handler(init);
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const events = (list: ChatEvent[]) => new Response(list.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });

beforeEach(() => {
  useAuth.setState({ status: "ready", user: me(), error: null });
  useChat.getState().reset();
  setAccessToken("t0");
  Object.assign(location, { path: "/app", search: "" });
});

describe("authentication", () => {
  it("signs in and goes to the workspace", async () => {
    useAuth.setState({ status: "guest", user: null });
    location.path = "/login";
    serve({ "POST /auth/refresh": () => failure(401, "session_expired", "x"), "POST /auth/login": () => json(session()) });
    render(<Providers><LoginPage /></Providers>);
    await userEvent.type(screen.getByLabelText("Email"), "a@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "Correct-horse-9");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/app"));
  });

  it("explains a failed sign-in and lets the person try again", async () => {
    useAuth.setState({ status: "guest", user: null });
    serve({ "POST /auth/refresh": () => failure(401, "session_expired", "x"), "POST /auth/login": () => failure(401, "invalid_credentials", "The email or password is incorrect.") });
    render(<Providers><LoginPage /></Providers>);
    await userEvent.type(screen.getByLabelText("Email"), "a@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The email or password is incorrect.");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("refreshes an expired token once for many requests, then repeats them", async () => {
    let refreshes = 0;
    serve({
      "GET /documents": (init) => ((init.headers as Record<string, string>).Authorization === "Bearer t1" ? json(emptyPage) : failure(401, "unauthenticated", "x")),
      "POST /auth/refresh": async () => { refreshes++; await new Promise((r) => setTimeout(r, 10)); return json(session()); },
    });
    const results = await Promise.all([api.get("/documents"), api.get("/documents"), api.get("/documents")]);
    expect(results).toHaveLength(3);
    expect(refreshes).toBe(1);
  });

  it("sends signed-out visitors to the sign-in page", async () => {
    useAuth.setState({ status: "guest", user: null });
    serve({ "POST /auth/refresh": () => failure(401, "session_expired", "x") });
    render(<Providers><Shell>secret</Shell></Providers>);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByText("secret")).not.toBeInTheDocument();
  });
});

describe("navigation", () => {
  const labels = (user: Me) => navigation(user).flatMap((g) => g.items.map((i) => i.label));

  it("offers administration only to administrators", () => {
    expect(labels(me("employee"))).toEqual(["Overview", "AI Assistant", "Knowledge Library", "Documents", "Compare Documents", "History", "Analytics", "Settings"]);
    expect(labels(me("org_admin"))).toContain("Audit log");
    expect(labels(me("department_manager"))).toContain("My department");
    expect(labels(me(null, { is_superadmin: true }))).toEqual(["Platform console"]);
  });

  it("marks the current page and hides pages the role can't use", () => {
    location.path = "/app/documents";
    const { unmount } = render(<Providers><Shell>content</Shell></Providers>);
    expect(screen.getByRole("link", { name: "Documents" })).toHaveAttribute("aria-current", "page");
    unmount();
    location.path = "/app/admin/audit";
    render(<Providers><Shell>audit entries</Shell></Providers>);
    expect(screen.queryByText("audit entries")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /don't have access/ })).toBeInTheDocument();
  });
});

describe("uploading", () => {
  it("rejects unsupported files before uploading", async () => {
    serve({ "GET /departments": () => json([]) });
    render(<Providers><UploadDialog open onOpenChange={() => {}} /></Providers>);
    await userEvent.upload(screen.getByLabelText("Choose files"), new File(["x"], "virus.exe"), { applyAccept: false });
    expect(await screen.findByRole("alert")).toHaveTextContent("virus.exe can't be used");
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
  });

  it("lists chosen files and lets them be removed", async () => {
    serve({ "GET /departments": () => json([]) });
    render(<Providers><UploadDialog open onOpenChange={() => {}} /></Providers>);
    await userEvent.upload(screen.getByLabelText("Choose files"), [new File(["a"], "a.pdf"), new File(["b"], "b.txt")]);
    expect(screen.getByRole("button", { name: "Upload 2 files" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Remove a.pdf" }));
    expect(screen.queryByText("a.pdf")).not.toBeInTheDocument();
  });

  it("offers employees only the audiences they may use", async () => {
    serve({ "GET /departments": () => json([]) });
    render(<Providers><UploadDialog open onOpenChange={() => {}} /></Providers>);
    expect(within(screen.getByLabelText("Who can see it")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Restricted"]);
  });
});

describe("chat", () => {
  const step = (key: string, label: string, status: Step["status"], extra: Partial<Step> = {}): ChatEvent => ({ type: "step", key, label, agent: "Retriever", status, attempt: 1, ...extra });
  const answer: ChatEvent = {
    type: "message", message: {
      id: "m2", role: "assistant", content: "The allowance is 60 USD [1].", created_at: "2026-01-01T00:00:00Z", feedback: null, steps: [],
      meta: { status: "partial", engine: "ollama:llama3.2:3b", verification: { supported: 1, total: 2, removed: [{ text: "Lunch is free [S1].", reason: "The cited source doesn't clearly say this" }] } },
      citations: [{ number: 1, chunk_id: "c", document_id: "d", version_id: "v", version_number: 2, title: "Travel Policy", file_type: "pdf", page_number: 4, section: "Meals", passage: "The daily allowance is 60 USD.", score: 0.9 }],
    },
  };

  it("shows the answer, its sources, and what verification removed", async () => {
    serve({ "GET /conversations": () => json(emptyPage), "POST /chat/stream": () => events([{ type: "conversation", conversation_id: "k1", title: "Allowance", user_message_id: "m1" }, { type: "run", run_id: "r", engine: "ollama:llama3.2:3b" }, step("retrieve", "Finding evidence", "running"), step("retrieve", "Finding evidence", "done", { duration_ms: 12 }), { type: "token", text: "The allow" }, answer]) });
    render(<Providers><AssistantPage /></Providers>);
    await userEvent.type(screen.getByLabelText("Your question"), "What is the allowance?{Enter}");
    expect(await screen.findByText("Partly verified")).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 statements found/)).toBeInTheDocument();
    expect(screen.getByText("Lunch is free .", { exact: false })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show source 1" }));
    expect(await screen.findByText("The daily allowance is 60 USD.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open page 4" })).toHaveAttribute("href", "/app/documents/d?page=4&version=v");
  });

  it("keeps the question and offers a retry when the backend fails", async () => {
    let calls = 0;
    serve({ "GET /conversations": () => json(emptyPage), "POST /chat/stream": () => events([++calls === 1 ? { type: "error", code: "internal_error", message: "The answer could not be completed." } : answer]) });
    render(<Providers><AssistantPage /></Providers>);
    await userEvent.type(screen.getByLabelText("Your question"), "What is the allowance?{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be completed");
    await userEvent.click(screen.getByRole("button", { name: "Ask again" }));
    expect(await screen.findByText("Partly verified")).toBeInTheDocument();
    expect(screen.getAllByText("What is the allowance?")).toHaveLength(1);
  });

  it("reports a connection that closes before the answer", async () => {
    serve({ "GET /conversations": () => json(emptyPage), "POST /chat/stream": () => events([step("plan", "Planning the research", "running")]) });
    await useChat.getState().send("Hello?");
    expect(useChat.getState()).toMatchObject({ live: null, failedQuestion: "Hello?", error: expect.stringContaining("closed before") });
  });

  it("discards the draft when the backend asks for a rewrite", async () => {
    const drafts: string[] = [];
    const stop = useChat.subscribe((s) => s.live && drafts.push(s.live.draft));
    serve({ "POST /chat/stream": () => events([{ type: "token", text: "Wrong" }, { type: "draft_reset", reason: "x" }, { type: "token", text: "Right" }, answer]) });
    await useChat.getState().send("Q?");
    stop();
    expect(drafts).toEqual(expect.arrayContaining(["Wrong", "", "Right"]));
    expect(drafts).not.toContain("WrongRight");
  });
});

describe("rendering helpers", () => {
  it("never turns document text into markup", () => {
    const { container } = render(<Answer text={'<img src=x onerror="alert(1)"> **bold** [1]\n- item'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("strong")).toHaveTextContent("bold");
    expect(container.querySelector("li")).toHaveTextContent("item");
  });

  it("highlights word forms but not filler words", () => {
    const hits = highlight("Stolen laptops must be reported to the desk.", "report a stolen laptop to the").filter((p) => p.hit).map((p) => p.text);
    expect(hits).toEqual(["Stolen", "laptops", "reported"]);
  });

  it("formats times and merges repeated steps", () => {
    expect([duration(0.4), duration(850), duration(2400), duration(125_000), duration(null)]).toEqual(["under 1 ms", "850 ms", "2.4 s", "2 min 5 s", "None yet"]);
    expect(ago(new Date(Date.now() - 7_200_000).toISOString())).toBe("2 h ago");
    const one: Step = { key: "retrieve", agent: "Retriever", label: "x", status: "running", attempt: 1 };
    const merged = mergeStep(mergeStep([one], { ...one, status: "done" }), { ...one, attempt: 2 });
    expect(merged.map((s) => [s.attempt, s.status])).toEqual([[1, "done"], [2, "running"]]);
  });
});
