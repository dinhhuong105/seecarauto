import "server-only";

import { productUrl } from "@seecarauto/shared";
import {
  ApiError,
  getProduct,
  type ProductDetail,
} from "../../../lib/search-api";

/**
 * Server-only helper for the /products/[slug] page (M03-10 Step 2,
 * plan Rev 03 §§3.2–3.3, 4.2).
 *
 * `fetchProductPage` is the only entry point page.tsx uses: it
 * validates the param and `from` first (pure phase, no fetch), then
 * fetches (`cache: "no-store"`) ONLY when the param passes the
 * GAP-02 guard (§6.2). The result is a union (FIX-02 adds the
 * `redirect` variant) — the helper never throws across to page.tsx.
 *
 * - Param empty, or containing whitespace/`:` → `not-found` WITHOUT
 *   calling the API (GAP-02 guard — the backend 500s on such params;
 *   the guard only protects the page path, it does not fix the
 *   backend, and AC-02 does not cover direct API calls).
 * - 200 + param is a UUID + `data.slug !== param` → `redirect`
 *   (308 to the canonical slug URL, no `from` carried).
 * - 200 + param is a slug (or UUID with `data.slug === param`,
 *   defensive — a slug never equals a UUID) → `ready`.
 * - 404 → `not-found`, NEVER redirect (not even for a UUID).
 * - 429 → `rate-limited` with `retryAfterSeconds` (header first,
 *   body second, domain 1..60 — already parsed by ApiError;
 *   60s default when unavailable, same as /search).
 * - 503 / network → `error`.
 * - `backUrl` = `resolveBackUrl(from)` (§3.3) on every variant
 *   except `redirect` (the browser leaves the page on redirect).
 */

export type FetchProductPageResult =
  | { kind: "ready"; product: ProductDetail; backUrl: string }
  | { kind: "not-found"; backUrl: string }
  | { kind: "rate-limited"; retryAfterSeconds: number; backUrl: string }
  | { kind: "error"; backUrl: string }
  | { kind: "redirect"; location: string }; // FIX-02 — 308 to slug canonical

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Standard UUID shape, mirroring the backend `UUID_PATTERN`
 * (backend/src/rbac/audit.service.ts:77). Used ONLY to decide
 * whether a 200 response should 308-redirect to the slug URL.
 */
export function isUuidLike(value: string): boolean {
  return UUID_PATTERN.test(value);
}

const DUMMY_BASE = "http://localhost"; // chỉ để parse URL tương đối; origin này không bao giờ dùng làm đích

/**
 * Validate the `?from=` back-navigation URL (plan §3.3, FIX-01 Rev 03).
 *
 * VERBATIM from the plan — do not "simplify": the raw-string gate
 * MUST run before any parsing, because `new URL()` alone cannot tell
 * an absolute URL from a relative one
 * (`http://localhost/search` parses to protocol `http:`, host
 * `localhost`, pathname `/search` — the Rev 02 bug).
 *
 * NOTE (ChatGPT Part 7 ack, Rev 03 review — wording only, not a
 * behaviour change): `/search#x` is ACCEPTED — the hash is dropped
 * when the result is rebuilt (pathname + search). Its output merely
 * equals the fallback string; the input was NOT rejected.
 */
export function resolveBackUrl(from: string | string[] | undefined): string {
  if (typeof from !== "string" || from.length === 0) return "/search";
  // FIX-01A (Rev 03) — gate trên CHUỖI THÔ, trước mọi lần parse:
  // chỉ chấp nhận đường dẫn tương đối bắt đầu bằng "/" (không "//").
  // Chặn mọi URL tuyệt đối — kể cả cùng dummy origin
  // ("http://localhost/search") — và URL protocol-relative ("//...").
  // Gate chạy trước parser nên ký tự điều khiển/C0 ở đầu chuỗi
  // (vd "\t/search") mà WHATWG sẽ lặng lẽ lược bỏ cũng không lọt được.
  if (!from.startsWith("/") || from.startsWith("//")) return "/search";
  // FIX-01A (Rev 03) — chặn backslash trên chuỗi thô: WHATWG chuẩn hoá
  // "\" thành "/" ở scheme http, nên backslash có thể đổi host/path
  // sau khi parse (vd "/\evil.example" → host "evil.example").
  if (from.includes("\\")) return "/search";
  let parsed: URL;
  try {
    parsed = new URL(from, DUMMY_BASE);
  } catch {
    return "/search"; // parse lỗi (vd chứa ký tự điều khiển) → fallback
  }
  if (parsed.protocol !== "http:" || parsed.host !== "localhost")
    return "/search";
  if (parsed.pathname !== "/search") return "/search";
  return parsed.pathname + parsed.search; // giữ query (?q=...), bỏ hash
}

export async function fetchProductPage(
  param: string,
  from?: string | string[] | undefined,
): Promise<FetchProductPageResult> {
  const backUrl = resolveBackUrl(from);

  // GAP-02 guard (§6.2): never call the API with an empty param or
  // one containing whitespace/`:` — the backend 500s on those.
  if (param.length === 0 || /[\s:]/.test(param)) {
    return { kind: "not-found", backUrl };
  }

  try {
    const product = await getProduct(param, { cache: "no-store" });
    if (isUuidLike(param) && product.slug !== param) {
      return { kind: "redirect", location: productUrl(product.slug) };
    }
    return { kind: "ready", product, backUrl };
  } catch (error) {
    const apiError =
      error instanceof ApiError
        ? error
        : new ApiError(
            0,
            "NETWORK_ERROR",
            "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.",
          );
    if (apiError.status === 404) {
      return { kind: "not-found", backUrl };
    }
    if (apiError.status === 429) {
      return {
        kind: "rate-limited",
        retryAfterSeconds: apiError.retryAfter ?? 60,
        backUrl,
      };
    }
    return { kind: "error", backUrl };
  }
}
