import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/services/api";

/** One client for the browser tab. Nothing is fetched while rendering on the server. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500) },
  },
});
