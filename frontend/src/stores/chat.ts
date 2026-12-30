import { create } from "zustand";
import { mergeStep } from "@/lib/format";
import { ApiError, api, streamChat } from "@/services/api";
import type { ChatEvent, ConversationDetail, Message, Rating, Step } from "@/types/api";

export interface Live {
  steps: Step[];
  draft: string;
  engine: string | null;
  notice: string | null;
}
export interface Scope {
  id: string;
  title: string;
}

interface ChatState {
  conversationId: string | null;
  title: string | null;
  messages: Message[];
  scope: Scope[];
  live: Live | null;
  loading: boolean;
  error: string | null;
  failedQuestion: string | null;
  setScope: (scope: Scope[]) => void;
  reset: () => void;
  open: (id: string) => Promise<void>;
  send: (text: string) => Promise<void>;
  retry: () => Promise<void>;
  stop: () => void;
  rate: (messageId: string, rating: Rating, comment?: string) => Promise<void>;
}

const EMPTY: Live = { steps: [], draft: "", engine: null, notice: null };
let controller: AbortController | null = null;

/** Kept outside the page, so an answer continues while the person looks at something else. */
export const useChat = create<ChatState>((set, get) => {
  function apply(event: ChatEvent) {
    const live = get().live ?? EMPTY;
    switch (event.type) {
      case "conversation":
        return set({ conversationId: event.conversation_id, title: event.title });
      case "run":
        return set({ live: { ...live, engine: event.engine } });
      case "step": {
        const { type: _, ...step } = event;
        return set({ live: { ...live, steps: mergeStep(live.steps, step) } });
      }
      case "token":
        return set({ live: { ...live, draft: live.draft + event.text } });
      case "draft_reset":
        return set({ live: { ...live, draft: "" } });
      case "notice":
        return set({ live: { ...live, notice: event.text } });
      case "message":
        return set((s) => ({ messages: [...s.messages, event.message], live: null }));
      case "error":
        throw new ApiError(500, event.code, event.message);
    }
  }

  async function run(text: string) {
    controller?.abort();
    const mine = (controller = new AbortController());
    const { conversationId, scope } = get();
    set({ live: EMPTY, error: null, failedQuestion: null });
    try {
      await streamChat({ message: text, conversation_id: conversationId ?? undefined, document_ids: scope.map((d) => d.id) }, (e) => mine === controller && apply(e), mine.signal);
      if (mine === controller && get().live) throw new Error("The connection closed before the answer was finished.");
    } catch (error) {
      if (mine !== controller) return;
      const stopped = (error as Error).name === "AbortError";
      set({ live: null, error: stopped ? "You stopped this answer." : (error as Error).message, failedQuestion: text });
    }
  }

  return {
    conversationId: null,
    title: null,
    messages: [],
    scope: [],
    live: null,
    loading: false,
    error: null,
    failedQuestion: null,
    setScope: (scope) => set({ scope }),
    reset: () => {
      controller?.abort();
      controller = null;
      set({ conversationId: null, title: null, messages: [], scope: [], live: null, loading: false, error: null, failedQuestion: null });
    },
    open: async (id) => {
      if (get().conversationId === id) return;
      get().reset();
      set({ conversationId: id, loading: true });
      try {
        const detail = await api.get<ConversationDetail>(`/conversations/${id}`);
        if (get().conversationId !== id) return;
        const lastScope = [...detail.messages].reverse().find((m) => m.role === "user")?.meta.documents ?? [];
        const last = detail.messages.at(-1);
        set({
          title: detail.title, messages: detail.messages, scope: lastScope, loading: false,
          ...(last?.role === "user" ? { error: "This question didn't get an answer.", failedQuestion: last.content } : {}),
        });
      } catch (error) {
        if (get().conversationId === id) set({ loading: false, error: (error as Error).message, conversationId: null });
      }
    },
    send: async (text) => {
      const { scope } = get();
      const question: Message = {
        id: `local-${Date.now()}`, role: "user", content: text, citations: [], meta: scope.length ? { documents: scope } : {}, created_at: new Date().toISOString(), feedback: null, steps: [],
      };
      set((s) => ({ messages: [...s.messages, question] }));
      await run(text);
    },
    retry: async () => {
      const text = get().failedQuestion;
      if (text) await run(text);
    },
    stop: () => controller?.abort(),
    rate: async (messageId, rating, comment = "") => {
      const feedback = await api.put<{ rating: Rating; comment: string }>(`/messages/${messageId}/feedback`, { rating, comment });
      set((s) => ({ messages: s.messages.map((m) => (m.id === messageId ? { ...m, feedback } : m)) }));
    },
  };
});
