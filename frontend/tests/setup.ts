import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { queryClient } from "@/lib/query";

export const router = { push: vi.fn(), replace: vi.fn() };
export const location = { path: "/app", search: "" };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => location.path, useSearchParams: () => new URLSearchParams(location.search) }));

Element.prototype.scrollIntoView = vi.fn();
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
