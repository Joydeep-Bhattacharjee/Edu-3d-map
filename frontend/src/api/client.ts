import { getToken } from "../auth/session";

const BASE_URL = import.meta.env.VITE_API_URL ?? "/api/v1";

/** A dead campus Wi-Fi connection can hang for minutes; reads give up and show the last synced data. */
const READ_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: string[];

  constructor(status: number, code: string, message: string, details: string[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: Query;
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== null && value !== undefined && value !== "") params.set(key, String(value));
  }
  const search = params.toString();
  return `${BASE_URL}${path}${search ? `?${search}` : ""}`;
}

interface ErrorBody {
  detail?: { code?: string; message?: string; errors?: string[] } | { msg: string; loc: unknown[] }[] | string;
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: ErrorBody = {};
  try {
    body = (await response.json()) as ErrorBody;
  } catch {
    // Non-JSON error (proxy down, HTML page): fall through to the generic message.
  }
  const detail = body.detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((d) => d.msg.replace(/^Value error, /, ""));
    return new ApiError(response.status, "validation_error", messages[0] ?? "Check the form", messages);
  }
  if (detail && typeof detail === "object") {
    return new ApiError(response.status, detail.code ?? "error", detail.message ?? "Something went wrong", detail.errors ?? []);
  }
  const fallback = response.status >= 500 ? "The server had a problem. Try again shortly." : "Request failed";
  return new ApiError(response.status, "error", typeof detail === "string" ? detail : fallback);
}

function readSignal(signal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(READ_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = options.form;
  }

  const method = options.method ?? "GET";
  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      headers,
      body,
      signal: method === "GET" ? readSignal(options.signal) : options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "offline", "Cannot reach the server. Check your connection.");
  }

  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}
