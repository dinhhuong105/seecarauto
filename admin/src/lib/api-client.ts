/**
 * Minimal admin API client (M03-01 B1, GAP-11 / R02-04).
 *
 * - Sends the Bearer token from a provider interface on every request.
 * - Parses the error envelope from docs/api/API_ERROR_CATALOG.md:
 *   `{ statusCode, message, error, details? }` (message in Vietnamese).
 * - No token storage, no refresh flow, no login redirect — B1 has no login
 *   page (M06-01). Callers decide what to do on 401/403.
 * - No hardcoded token anywhere; tests pass the token via the provider.
 */

export interface ApiErrorDetail {
  field?: string;
  code: string;
  message: string;
}

/** Error thrown for every non-2xx response (and for network failures). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];
  /**
   * Seconds to wait before retrying, when the error body carries it
   * (M06-07 Step 3: 429 RATE_LIMITED and 503 SERVICE_UNAVAILABLE
   * carry `retryAfter` in the body AND the `Retry-After` header —
   * Error Catalog §9/§10. Absent for every other error.
   */
  readonly retryAfter?: number;
  /**
   * Slug the server suggests when an explicit slug collides
   * (409 SLUG_DUPLICATE, Error Catalog §5 — M03-02 GAP-03 A).
   * Absent for every other error.
   */
  readonly suggestedSlug?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: ApiErrorDetail[],
    retryAfter?: number,
    suggestedSlug?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfter = retryAfter;
    this.suggestedSlug = suggestedSlug;
  }
}

export interface TokenProvider {
  getToken: () => string | null;
}

export interface ApiClientOptions {
  baseUrl?: string;
  tokenProvider?: TokenProvider;
}

/** Response body together with the response headers (e.g. `ETag`). */
export interface ApiResponse<T> {
  data: T;
  headers: Headers;
}

export interface ApiClient {
  request<T>(path: string, init?: RequestInit): Promise<T>;
  /**
   * Same as `request`, but also returns the response headers.
   * Added for M06-02 Pha 2 (AC-15): the roles permission matrix needs the
   * `ETag` header of GET/PUT matrix responses for `If-Match`. Additive
   * only — `request` keeps its exact behavior (it delegates here).
   */
  requestDetailed<T>(path: string, init?: RequestInit): Promise<ApiResponse<T>>;
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  delete<T>(path: string): Promise<T>;
}

// Backend default port is 3002 (backend/src/main.ts). Override with
// NEXT_PUBLIC_API_BASE_URL in real deployments; tests pass baseUrl explicitly.
const DEFAULT_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3002";

const FALLBACK_MESSAGES: Record<number, string> = {
  400: "Yêu cầu không hợp lệ.",
  401: "Phiên đăng nhập đã hết hạn.",
  403: "Bạn không có quyền thực hiện thao tác này.",
  404: "Không tìm thấy dữ liệu.",
  422: "Dữ liệu không hợp lệ.",
  500: "Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.",
};

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toApiError(status: number, body: unknown): ApiError {
  if (body && typeof body === "object") {
    const envelope = body as Record<string, unknown>;
    const message =
      typeof envelope.message === "string" && envelope.message
        ? envelope.message
        : (FALLBACK_MESSAGES[status] ?? "Đã xảy ra lỗi. Vui lòng thử lại sau.");
    const code =
      typeof envelope.error === "string" && envelope.error
        ? envelope.error
        : `HTTP_${status}`;
    const details = Array.isArray(envelope.details)
      ? (envelope.details as ApiErrorDetail[])
      : undefined;
    const retryAfter =
      typeof envelope.retryAfter === "number" &&
      Number.isFinite(envelope.retryAfter)
        ? envelope.retryAfter
        : undefined;
    const suggestedSlug =
      typeof envelope.suggestedSlug === "string" && envelope.suggestedSlug
        ? envelope.suggestedSlug
        : undefined;
    return new ApiError(status, code, message, details, retryAfter, suggestedSlug);
  }
  return new ApiError(
    status,
    `HTTP_${status}`,
    FALLBACK_MESSAGES[status] ?? "Đã xảy ra lỗi. Vui lòng thử lại sau.",
  );
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
  const getToken = options.tokenProvider?.getToken ?? (() => null);

  async function requestDetailed<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<ApiResponse<T>> {
    const token = getToken();
    const headers = new Headers(init.headers);
    headers.set("Content-Type", "application/json");
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, { ...init, headers });
    } catch {
      throw new ApiError(
        0,
        "NETWORK_ERROR",
        "Không thể kết nối tới máy chủ. Vui lòng kiểm tra mạng và thử lại.",
      );
    }
    const body = await parseJson(response);
    if (!response.ok) {
      throw toApiError(response.status, body);
    }
    return { data: body as T, headers: response.headers };
  }

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    return (await requestDetailed<T>(path, init)).data;
  }

  return {
    request,
    requestDetailed,
    get<T>(path: string): Promise<T> {
      return request<T>(path, { method: "GET" });
    },
    post<T>(path: string, body?: unknown): Promise<T> {
      return request<T>(path, {
        method: "POST",
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    },
    patch<T>(path: string, body?: unknown): Promise<T> {
      return request<T>(path, {
        method: "PATCH",
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    },
    delete<T>(path: string): Promise<T> {
      return request<T>(path, { method: "DELETE" });
    },
  };
}
