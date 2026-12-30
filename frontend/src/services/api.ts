import type { ChatEvent, Session, UploadItem } from "@/types/api";

const BASE = "/api/v1";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
    public requestId?: string,
  ) {
    super(message);
  }
}

// The access token lives in memory only. The refresh token is an HttpOnly cookie that scripts can't read.
let accessToken: string | null = null;
let refreshing: Promise<Session | null> | null = null;
let onExpired: () => void = () => {};

export const setAccessToken = (token: string | null) => void (accessToken = token);
export const onSessionExpired = (handler: () => void) => void (onExpired = handler);

async function toError(response: Response): Promise<ApiError> {
  const body = await response.json().catch(() => null);
  const error = body?.error;
  const fallback = response.status >= 502 ? "The server can't be reached. Check that the backend is running, then try again." : "Something went wrong. Try again.";
  return new ApiError(response.status, error?.code ?? "http_error", error?.message ?? fallback, error?.details, error?.request_id);
}

const OFFLINE = () => new ApiError(0, "offline", "Can't reach the server. Check your connection, then try again.");

/** One refresh at a time, however many requests are waiting for it. */
export function refreshSession(): Promise<Session | null> {
  refreshing ??= (async () => {
    try {
      const response = await fetch(`${BASE}/auth/refresh`, { method: "POST", credentials: "same-origin" });
      if (response.status === 401) return null;
      if (!response.ok) throw await toError(response);
      const session: Session = await response.json();
      accessToken = session.access_token;
      return session;
    } catch (error) {
      throw error instanceof ApiError ? error : OFFLINE();
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

type Options = { method?: string; body?: unknown; query?: Record<string, unknown>; signal?: AbortSignal };

async function send(path: string, { method = "GET", body, query, signal }: Options, retry = true): Promise<Response> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  const form = body instanceof FormData;
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (body !== undefined && !form) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}${params.size ? `?${params}` : ""}`, {
      method, headers, signal, credentials: "same-origin", body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw OFFLINE();
  }
  if (response.status === 401 && retry && accessToken) {
    if (await refreshSession()) return send(path, { method, body, query, signal }, false);
    accessToken = null;
    onExpired();
  }
  if (!response.ok) throw await toError(response);
  return response;
}

async function json<T>(path: string, options: Options = {}): Promise<T> {
  const response = await send(path, options);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const api = {
  get: <T>(path: string, query?: Record<string, unknown>, signal?: AbortSignal) => json<T>(path, { query, signal }),
  post: <T>(path: string, body?: unknown) => json<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body: unknown) => json<T>(path, { method: "PATCH", body }),
  put: <T>(path: string, body: unknown) => json<T>(path, { method: "PUT", body }),
  delete: (path: string) => json<void>(path, { method: "DELETE" }),
};

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function download(path: string, fallbackName: string, query?: Record<string, unknown>): Promise<void> {
  const response = await send(path, { query });
  const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1];
  saveBlob(await response.blob(), name ?? fallbackName);
}

/** XMLHttpRequest because fetch can't report upload progress. */
export function upload(path: string, form: FormData, onProgress: (fraction: number) => void, retry = true): Promise<UploadItem[]> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${BASE}${path}`);
    request.responseType = "json";
    if (accessToken) request.setRequestHeader("Authorization", `Bearer ${accessToken}`);
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onerror = () => reject(OFFLINE());
    request.onload = async () => {
      if (request.status >= 200 && request.status < 300) return resolve(request.response);
      if (request.status === 401 && retry && (await refreshSession().catch(() => null))) return resolve(upload(path, form, onProgress, false));
      const error = request.response?.error;
      reject(new ApiError(request.status, error?.code ?? "upload_failed", error?.message ?? "The upload failed. Try again.", error?.details));
    };
    request.send(form);
  });
}

/** Read the server-sent events of a chat run. */
export async function streamChat(body: { message: string; conversation_id?: string; document_ids?: string[] }, onEvent: (event: ChatEvent) => void, signal: AbortSignal): Promise<void> {
  const response = await send("/chat/stream", { method: "POST", body, signal });
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    const frames = buffer.split("\n\n");
    buffer = frames.pop()!;
    for (const frame of frames) {
      const data = frame.split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n");
      if (data) onEvent(JSON.parse(data));
    }
  }
}
