import { create } from "zustand";

export interface Toast {
  id: number;
  text: string;
  tone: "success" | "error";
}

let next = 1;
export const useToasts = create<{ toasts: Toast[]; dismiss: (id: number) => void }>((set) => ({
  toasts: [],
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

function push(text: string, tone: Toast["tone"]) {
  const id = next++;
  useToasts.setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
  setTimeout(() => useToasts.getState().dismiss(id), tone === "error" ? 8000 : 4000);
}

export const toast = {
  success: (text: string) => push(text, "success"),
  error: (error: unknown) => push(error instanceof Error ? error.message : String(error), "error"),
};
