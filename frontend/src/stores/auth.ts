import { create } from "zustand";
import { queryClient } from "@/lib/query";
import { api, onSessionExpired, refreshSession, setAccessToken } from "@/services/api";
import type { Me, Session } from "@/types/api";

interface AuthState {
  status: "loading" | "guest" | "ready" | "error";
  user: Me | null;
  error: string | null;
  restore: () => Promise<void>;
  accept: (session: Session) => void;
  setUser: (user: Me) => void;
  login: (email: string, password: string) => Promise<Me>;
  register: (body: { email: string; full_name: string; password: string; invitation_token?: string }) => Promise<Me>;
  createOrganization: (name: string) => Promise<void>;
  switchOrganization: (id: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  user: null,
  error: null,
  restore: async () => {
    if (get().status === "ready") return;
    set({ status: "loading", error: null });
    try {
      const session = await refreshSession();
      set(session ? { status: "ready", user: session.user } : { status: "guest", user: null });
    } catch (error) {
      set({ status: "error", error: (error as Error).message });
    }
  },
  accept: (session) => {
    const before = get().user;
    // Nothing cached for one person or organization may be shown to the next.
    if (before?.id !== session.user.id || before.active?.organization_id !== session.user.active?.organization_id) queryClient.clear();
    setAccessToken(session.access_token);
    set({ status: "ready", user: session.user, error: null });
  },
  setUser: (user) => set({ user }),
  login: async (email, password) => {
    const session = await api.post<Session>("/auth/login", { email, password });
    get().accept(session);
    return session.user;
  },
  register: async (body) => {
    const session = await api.post<Session>("/auth/register", body);
    get().accept(session);
    return session.user;
  },
  createOrganization: async (name) => get().accept(await api.post<Session>("/organizations", { name })),
  switchOrganization: async (id) => get().accept(await api.post<Session>("/auth/switch-organization", { organization_id: id })),
  logout: async () => {
    await api.post("/auth/logout").catch(() => undefined);
    setAccessToken(null);
    queryClient.clear();
    set({ status: "guest", user: null });
  },
}));

onSessionExpired(() => useAuth.setState({ status: "guest", user: null }));

export const useIsAdmin = () => useAuth((s) => s.user?.active?.role === "org_admin");
