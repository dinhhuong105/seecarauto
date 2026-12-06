/**
 * Spec for the M03-10 Rev 03 UUID → slug 308 middleware (plan §9.1).
 *
 * No test calls a real API — `fetch` is mocked. The middleware function
 * is called directly with a real `NextRequest` (`next/server` imports
 * fine under Vitest — verified by probe before writing this spec), so no
 * logic is extracted into a test-only helper: the unit tests exercise
 * the real middleware, including the real NextResponse 308.
 *
 * Test IDs follow the plan: M-01…M-17 (Rev 01), M-18…M-33 (Rev 02),
 * M-34/M-35 (Rev 03). M-28 uses fake timers and asserts BOTH that the
 * middleware returns next() on timeout AND that the AbortSignal is
 * actually aborted. M-30 asserts JSON.parse is never called for an
 * over-limit chunk.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config, middleware } from "./middleware";

const SKU_UUID = "85991b3e-a44a-4bd5-bafa-2e2092b4801a"; // VM #28 pSku
const SKU_SLUG = "ma-phanh-m0309s3-sku";
const OTHER_UUID = "2548b038-e21d-4df2-8bc8-1e764d1b2743"; // VM #28 pOem
const API_BASE = "http://127.0.0.1:3101";

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_BASE_URL = API_BASE;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  delete process.env.NEXT_PUBLIC_API_BASE_URL;
});

function makeRequest(path: string): NextRequest {
  return new NextRequest(`http://localhost:3000${path}`);
}

function validBody(slug: string = SKU_SLUG): Record<string, unknown> {
  return { data: { slug } };
}

/** Real Response for the simple cases (body null for 204 — a 204 must not carry one). */
function jsonResponse(status: number, body: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** NextResponse.next() has status 200 and no Location. */
function expectNext(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get("location")).toBeNull();
}

function expectRedirect(res: Response, slug: string) {
  expect(res.status).toBe(308);
  const location = res.headers.get("location");
  expect(location).not.toBeNull();
  const url = new URL(location as string);
  expect(url.pathname).toBe(`/products/${slug}`);
  expect(url.search).toBe("");
}

/**
 * Hand-built Response with a controllable ReadableStream body, for the
 * body-cap tests (M-29/M-30): a real Response constructor does not let
 * a test set an arbitrary Content-Length or spy on getReader.
 */
function streamResponse(
  status: number,
  contentLength: string | null,
  chunks: Uint8Array[],
) {
  const cancelSpy = vi.fn().mockResolvedValue(undefined);
  let index = 0;
  let bytesRead = 0;
  const reader = {
    read: vi.fn().mockImplementation(async () => {
      if (index >= chunks.length) {
        return { done: true, value: undefined };
      }
      const value = chunks[index++];
      bytesRead += value.length;
      return { done: false, value };
    }),
    cancel: cancelSpy,
  };
  const getReaderSpy = vi.fn().mockReturnValue(reader);
  const response = {
    status,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-length" ? contentLength : null,
    },
    body: { getReader: getReaderSpy },
  } as unknown as Response;
  return {
    response,
    cancelSpy,
    getReaderSpy,
    bytesRead: () => bytesRead,
  };
}

describe("middleware — M03-10 Rev 03 §9.1 (M-01…M-35)", () => {
  it("M-01: valid PUBLISHED UUID → 308, Location pathname = slug", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectRedirect(res, SKU_SLUG);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `${API_BASE}/api/v1/products/${SKU_UUID}`,
    );
  });

  it("M-02: slug URL → next(), fetch never called", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest(`/products/${SKU_SLUG}`));
    expectNext(res);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("M-03: UUID, fetch 404 → next(), no redirect", async () => {
    const fetchMock = mockFetch(
      jsonResponse(404, {
        statusCode: 404,
        message: "Không tìm thấy sản phẩm.",
        error: "PRODUCT_NOT_FOUND",
      }),
    );
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("M-04: fetch 200 but data.slug missing or empty → next()", async () => {
    mockFetch(jsonResponse(200, { data: {} }));
    expectNext(await middleware(makeRequest(`/products/${SKU_UUID}`)));
    mockFetch(jsonResponse(200, { data: { slug: "" } }));
    expectNext(await middleware(makeRequest(`/products/${SKU_UUID}`)));
  });

  it("M-05: fetch 200, slug === param → next()", async () => {
    mockFetch(jsonResponse(200, validBody(SKU_UUID)));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-06: fetch 429 → next()", async () => {
    mockFetch(jsonResponse(429, { message: "Too Many Requests" }));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-07: fetch 503 → next()", async () => {
    mockFetch(jsonResponse(503, { message: "Service Unavailable" }));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-08: fetch rejects (network) → next()", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network down")),
    );
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-09: fetch 200, body is not JSON → next()", async () => {
    mockFetch(new Response("this is not json", { status: 200 }));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-10: /products/<uuid>/extra → next(), fetch never called", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}/extra`));
    expectNext(res);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("M-11: /products/ (empty) → next(), fetch never called", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest("/products/"));
    expectNext(res);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("M-12: pathname with whitespace (%20) → next(), fetch never called", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest(`/products/%20${SKU_UUID}`));
    expectNext(res);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("M-13: /search?q=pha (not a product path) → next(), fetch never called", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest("/search?q=pha"));
    expectNext(res);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("M-14: fetch called with exact URL + no-store + header + signal", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectRedirect(res, SKU_SLUG);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      RequestInit & { headers: Record<string, string> },
    ];
    expect(url).toBe(`${API_BASE}/api/v1/products/${SKU_UUID}`);
    expect(init.cache).toBe("no-store");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toEqual({
      "x-seecar-middleware": "uuid-redirect",
    });
  });

  it("M-15: UUID + ?from=/search → 308 to the BARE slug (no from carried)", async () => {
    mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(
      makeRequest(`/products/${SKU_UUID}?from=/search?q=pha`),
    );
    expectRedirect(res, SKU_SLUG);
  });

  it("M-16: UPPERCASE UUID (regex /i) → 308 like M-01", async () => {
    mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(
      makeRequest(`/products/${SKU_UUID.toUpperCase()}`),
    );
    expectRedirect(res, SKU_SLUG);
  });

  it("M-17: matcher matches /products/:path* only", () => {
    expect(config.matcher).toEqual(["/products/:path*"]);
  });

  it("M-18: fetch 201 + valid JSON → next() (only exact 200 redirects)", async () => {
    mockFetch(jsonResponse(201, validBody()));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-19: fetch 204 (empty body) → next()", async () => {
    mockFetch(jsonResponse(204, undefined));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-20: fetch 200 + { data: null } → next()", async () => {
    mockFetch(jsonResponse(200, { data: null }));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-21: fetch 200 + data.slug not a string → next()", async () => {
    mockFetch(jsonResponse(200, { data: { slug: 123 } }));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-22: fetch 200, missing data → next()", async () => {
    mockFetch(jsonResponse(200, { slug: SKU_SLUG }));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it('M-23: fetch 200 + slug "Ma-Phanh-M0309S3-Sku" (uppercase) → next()', async () => {
    mockFetch(jsonResponse(200, validBody("Ma-Phanh-M0309S3-Sku")));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it('M-24: fetch 200 + slug "ma-phanh/x" (contains /) → next()', async () => {
    mockFetch(jsonResponse(200, validBody("ma-phanh/x")));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it('M-25: fetch 200 + slug "ma-phanh\\x" (backslash) → next()', async () => {
    mockFetch(jsonResponse(200, validBody("ma-phanh\\x")));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it('M-26: fetch 200 + slug with a control character ("ma-phanh\\nx") → next()', async () => {
    mockFetch(jsonResponse(200, validBody("ma-phanh\nx")));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-27: fetch 200 + slug 256 chars → next() (over DB 255)", async () => {
    mockFetch(jsonResponse(200, validBody("a".repeat(256))));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
  });

  it("M-28: hanging fetch → next() AND signal.aborted === true (fake timers)", async () => {
    vi.useFakeTimers();
    try {
      let capturedSignal: AbortSignal | undefined;
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((_url: unknown, init?: RequestInit) => {
          capturedSignal = init?.signal as AbortSignal | undefined;
          return new Promise((_resolve, reject) => {
            capturedSignal?.addEventListener("abort", () => {
              reject(
                new DOMException("The operation was aborted.", "AbortError"),
              );
            });
          });
        }),
      );
      const resultPromise = middleware(makeRequest(`/products/${SKU_UUID}`));
      await vi.advanceTimersByTimeAsync(2000);
      const res = await resultPromise;
      expectNext(res);
      expect(capturedSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("M-29: Content-Length 65537 → next() WITHOUT reading the body", async () => {
    const { response, getReaderSpy } = streamResponse(200, "65537", []);
    mockFetch(response);
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
    expect(getReaderSpy).not.toHaveBeenCalled();
  });

  it("M-30: over-limit chunk is NOT parsed (JSON.parse never called)", async () => {
    const prefix = `{"data":{"slug":"${SKU_SLUG}","x":"`;
    const chunk1 = new TextEncoder().encode(
      prefix + "a".repeat(60000 - prefix.length),
    );
    const chunk2 = new TextEncoder().encode("b".repeat(10000));
    expect(chunk1.length).toBe(60000);
    const { response, cancelSpy, bytesRead } = streamResponse(200, null, [
      chunk1,
      chunk2,
    ]);
    mockFetch(response);
    const parseSpy = vi.spyOn(JSON, "parse");
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectNext(res);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(parseSpy).not.toHaveBeenCalled();
    expect(bytesRead()).toBeLessThanOrEqual(65536 + 10000);
  });

  it("M-31: fetch carries exactly the x-seecar-middleware header", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}`));
    expectRedirect(res, SKU_SLUG);
    const [, init] = fetchMock.mock.calls[0] as [
      string,
      RequestInit & { headers: Record<string, string> },
    ];
    expect(init.headers).toEqual({
      "x-seecar-middleware": "uuid-redirect",
    });
  });

  it("M-32: query ?from=/search&q=<other uuid> is ignored; Location is the pathname uuid's slug", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(
      makeRequest(`/products/${SKU_UUID}?from=/search&q=${OTHER_UUID}`),
    );
    expectRedirect(res, SKU_SLUG);
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API_BASE}/api/v1/products/${SKU_UUID}`);
    expect(url).not.toContain(OTHER_UUID);
  });

  it("M-33: query ?slug=other-slug is ignored entirely", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(
      makeRequest(`/products/${SKU_UUID}?slug=other-slug`),
    );
    expectRedirect(res, SKU_SLUG);
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API_BASE}/api/v1/products/${SKU_UUID}`);
  });

  it("M-34: /products//<uuid> (empty segment) → next(), fetch never called", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest(`/products//${SKU_UUID}`));
    expectNext(res);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("M-35: /products/<uuid>/ (trailing slash) → next(), fetch never called", async () => {
    const fetchMock = mockFetch(jsonResponse(200, validBody()));
    const res = await middleware(makeRequest(`/products/${SKU_UUID}/`));
    expectNext(res);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
