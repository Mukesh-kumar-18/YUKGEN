export const apiBaseUrl = (import.meta.env.VITE_API_URL || "http://localhost:4000/api/v1").replace(/\/+$/, "");
const sessionStorageKey = "studysync-user";
const sessionExpiredEvent = "studysync:session-expired";

type ApiErrorPayload = {
  error?: {
    code?: unknown;
    message?: unknown;
  };
};

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: "student" | "admin";
  timezone: string;
};

type RefreshResponse = { token: string; user: AuthUser };

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let accessToken: string | null = null;
let refreshRequest: Promise<RefreshResponse> | null = null;
const queryCache = new Map<string, { data: unknown; updatedAt: number }>();
const inFlightQueries = new Map<string, Promise<unknown>>();
const pdfBlobCache = new Map<string, Promise<Blob>>();

export function getCachedQuery<T>(key: string): T | undefined {
  return queryCache.get(key)?.data as T | undefined;
}

export function setCachedQuery<T>(key: string, data: T): void {
  queryCache.set(key, { data, updatedAt: Date.now() });
}

export function invalidateCachedQuery(prefix: string): void {
  for (const key of queryCache.keys()) {
    if (key.startsWith(prefix)) queryCache.delete(key);
  }
}

export function clearAppCaches(): void {
  queryCache.clear();
  inFlightQueries.clear();
  pdfBlobCache.clear();
}

export function evictCachedPdfBlob(noteId: string): void {
  pdfBlobCache.delete(noteId);
}

export async function cachedApiGet<T>(path: string): Promise<T> {
  const existing = inFlightQueries.get(path);
  if (existing) return existing as Promise<T>;
  const promise = apiRequest<T>(path)
    .then((data) => {
      setCachedQuery(path, data);
      return data;
    })
    .finally(() => {
      inFlightQueries.delete(path);
    });
  inFlightQueries.set(path, promise);
  return promise;
}

export function fetchCachedPdfBlob(noteId: string): Promise<Blob> {
  const existing = pdfBlobCache.get(noteId);
  if (existing) return existing;
  const promise = apiRequestBlob(`/notes/${noteId}/file`).catch((error: unknown) => {
    pdfBlobCache.delete(noteId);
    throw error;
  });
  pdfBlobCache.set(noteId, promise);
  return promise;
}

function storeUser(user: AuthUser) {
  localStorage.setItem(sessionStorageKey, JSON.stringify({ user }));
}

function expireLocalSession() {
  accessToken = null;
  clearAppCaches();
  localStorage.removeItem(sessionStorageKey);
  window.dispatchEvent(new Event(sessionExpiredEvent));
}

export function setAccessToken(token: string) {
  accessToken = token;
}

export async function refreshAuthSession(): Promise<RefreshResponse> {
  if (refreshRequest) return refreshRequest;
  refreshRequest = (async () => {
    let response: Response;
    try {
      response = await fetch(`${apiBaseUrl}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json" },
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new ApiError("Session verification timed out. Please try again.", 0, "REQUEST_TIMEOUT");
      }
      throw new ApiError("Could not connect to StudySync to verify your session.", 0, "NETWORK_ERROR");
    }

    const body = await readJson(response);
    if (!response.ok) {
      const payload = typeof body === "object" && body !== null ? body as ApiErrorPayload : undefined;
      const message = payload?.error?.message;
      const code = payload?.error?.code;
      if (response.status === 401) expireLocalSession();
      throw new ApiError(
        typeof message === "string" ? message : `Session verification failed with status ${response.status}.`,
        response.status,
        typeof code === "string" ? code : undefined,
      );
    }

    if (!isRefreshResponse(body)) {
      throw new ApiError("The server returned an invalid session response.", response.status, "INVALID_RESPONSE");
    }
    accessToken = body.token;
    storeUser(body.user);
    return body;
  })();

  try {
    return await refreshRequest;
  } finally {
    refreshRequest = null;
  }
}

export async function ensureAccessToken() {
  if (accessToken) return accessToken;
  return (await refreshAuthSession()).token;
}

export function hasInMemoryAccessToken() {
  return Boolean(accessToken);
}

export async function revokeAuthSession() {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new ApiError("Could not reach the server to revoke this login. You are still signed in.", 0, "LOGOUT_FAILED");
  }

  if (!response.ok) {
    const body = await readJson(response);
    const payload = typeof body === "object" && body !== null ? body as ApiErrorPayload : undefined;
    const message = payload?.error?.message;
    throw new ApiError(typeof message === "string" ? message : "Could not revoke this login.", response.status);
  }
  expireLocalSession();
}

function isRefreshResponse(value: unknown): value is RefreshResponse {
  if (typeof value !== "object" || value === null || !("token" in value) || !("user" in value)) return false;
  const candidate = value as { token?: unknown; user?: unknown };
  if (typeof candidate.token !== "string" || typeof candidate.user !== "object" || candidate.user === null) return false;
  const user = candidate.user as Partial<AuthUser>;
  return typeof user.id === "string"
    && typeof user.name === "string"
    && typeof user.email === "string"
    && (user.role === "student" || user.role === "admin")
    && typeof user.timezone === "string";
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    if (!response.ok) return undefined;
    throw new ApiError("The server returned an invalid response.", response.status, "INVALID_RESPONSE");
  }
}

async function authenticatedFetch(path: string, init: RequestInit) {
  const send = async (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    headers.set("Accept", "application/json");
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    try {
      return await fetch(`${apiBaseUrl}${path}`, { ...init, headers, credentials: "include" });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new ApiError("The request timed out. Please try again.", 0, "REQUEST_TIMEOUT");
      }
      throw new ApiError("Could not connect to StudySync. Check that the API is running and try again.", 0, "NETWORK_ERROR");
    }
  };

  let response = await send(await ensureAccessToken());
  if (response.status === 401) {
    const renewed = await refreshAuthSession();
    response = await send(renewed.token);
    if (response.status === 401) {
      expireLocalSession();
      throw new ApiError("Your login session is no longer valid. Please sign in again.", 401, "INVALID_SESSION");
    }
  }
  return response;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await authenticatedFetch(path, init);
  const body = await readJson(response);

  if (!response.ok) {
    const payload = typeof body === "object" && body !== null ? body as ApiErrorPayload : undefined;
    const message = payload?.error?.message;
    const code = payload?.error?.code;
    throw new ApiError(
      typeof message === "string" ? message : `Request failed with status ${response.status}.`,
      response.status,
      typeof code === "string" ? code : undefined,
    );
  }

  if (response.status === 204) return undefined as T;
  if (body === undefined) throw new ApiError("The server returned an empty response.", response.status, "EMPTY_RESPONSE");
  return body as T;
}

export async function apiRequestBlob(path: string): Promise<Blob> {
  const response = await authenticatedFetch(path, {});
  if (!response.ok) {
    const body = await readJson(response);
    const payload = typeof body === "object" && body !== null ? body as ApiErrorPayload : undefined;
    const message = payload?.error?.message;
    const code = payload?.error?.code;
    throw new ApiError(
      typeof message === "string" ? message : `Request failed with status ${response.status}.`,
      response.status,
      typeof code === "string" ? code : undefined,
    );
  }
  return response.blob();
}
