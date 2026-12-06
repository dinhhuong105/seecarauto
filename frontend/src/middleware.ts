/**
 * M03-10 Rev 03 — middleware: UUID → slug HTTP 308 (D-01, plan §3.2 REVISED).
 *
 * Runs before any rendering: a valid PUBLISHED product UUID URL returns a
 * real HTTP 308 to the canonical slug URL. Everything else fails open to
 * NextResponse.next() — the page renders exactly as it does today.
 *
 * Edge runtime: Web APIs only (fetch, URL, Response, AbortController,
 * setTimeout, ReadableStream). No Node API, no `server-only` imports.
 * The UUID shape and the API base-URL formula are deliberately duplicated
 * from fetch-product.server.ts (plan §3.4) so this file stays
 * self-contained.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const TIMEOUT_MS = 2000;
const MAX_BODY_BYTES = 65536;
// UUID shape, mirroring fetch-product.server.ts `isUuidLike` (which mirrors
// the backend UUID pattern). PATH_PATTERN below is built from this string
// so the UUID shape has a single source of truth in this file. There is
// deliberately no standalone UUID_PATTERN regex here: PATH_PATTERN already
// embeds the shape, and a second regex would either sit unused (lint
// failure) or be built from .source — whose ^…$ anchors would make the
// anchored PATH_PATTERN unmatchable (caught by M-01…M-35, see report).
const UUID_SHAPE =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Anchored full-pathname pattern: one match both checks the exact
// `/products/<uuid>` structure and extracts the UUID (m[1]). A pathname
// with an empty segment, a trailing slash or an extra segment cannot
// match, so it fails open without any API call.
const PATH_PATTERN = new RegExp(`^\\/products\\/(${UUID_SHAPE})$`, "i");

// The one extra header the middleware fetch sends (C-09 observation
// marker for the tap harness). It is never used for authentication.
const MW_HEADER_NAME = "x-seecar-middleware";
const MW_HEADER_VALUE = "uuid-redirect";

function getApiBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3002"
  ).replace(/\/$/, "");
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  // Step 0: pathname only — the query string is NEVER read for this decision.
  const pathname = request.nextUrl.pathname;
  // Step 1: exact-structure guard. No match → next(), no API call.
  const m = PATH_PATTERN.exec(pathname);
  if (!m) {
    return NextResponse.next();
  }
  const param = m[1];

  // Step 2: timeout BEFORE the single try, so it covers fetch + body read.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  // Step 3: ONE try wraps steps 4–8. catch fails open; finally clears
  // the timer on EVERY exit path (it is the only place the timer is
  // cleared, and it is never cleared when headers arrive).
  try {
    // Step 4: same public endpoint + same env var as the page fetch.
    const res = await fetch(`${getApiBaseUrl()}/api/v1/products/${param}`, {
      cache: "no-store",
      signal: controller.signal,
      headers: { [MW_HEADER_NAME]: MW_HEADER_VALUE },
    });

    // Step 5: status check FIRST — a non-200 never has its body read.
    if (res.status !== 200) {
      return NextResponse.next();
    }

    // Step 6: capped body read — never res.json().
    // (a) Content-Length pre-check: over the cap → next() without reading.
    const contentLength = res.headers.get("content-length");
    if (contentLength !== null) {
      const parsed = Number.parseInt(contentLength, 10);
      if (!Number.isNaN(parsed) && parsed > MAX_BODY_BYTES) {
        return NextResponse.next();
      }
    }
    // (b) No body → next().
    if (res.body === null) {
      return NextResponse.next();
    }
    // (c) Streamed read. A chunk that would push the total over the cap
    // is NOT appended to the parse buffer: cancel the reader at once
    // and fail open without parsing anything.
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const result = await reader.read();
      if (result.done) {
        break;
      }
      const value = result.value;
      if (total + value.length > MAX_BODY_BYTES) {
        await reader.cancel();
        return NextResponse.next();
      }
      chunks.push(value);
      total += value.length;
    }
    const text = new TextDecoder().decode(concatChunks(chunks, total));

    // Step 7: redirect ONLY when ALL conditions hold.
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return NextResponse.next();
    }
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.next();
    }
    const data = (body as { data?: unknown }).data;
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      return NextResponse.next();
    }
    const slug = (data as { slug?: unknown }).slug;
    if (typeof slug !== "string") {
      return NextResponse.next();
    }
    if (!SLUG_PATTERN.test(slug) || slug.length < 1 || slug.length > 255) {
      return NextResponse.next();
    }
    if (slug === param) {
      return NextResponse.next();
    }

    // Step 8: safe Location + pathname guard.
    const url = new URL(`/products/${slug}`, request.url);
    if (url.pathname !== `/products/${slug}`) {
      return NextResponse.next();
    }
    return NextResponse.redirect(url, 308);
  } catch {
    return NextResponse.next();
  } finally {
    clearTimeout(timer);
  }
}

export const config = {
  matcher: ["/products/:path*"],
};
