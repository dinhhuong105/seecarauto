/**
 * Spec for the /search Server Component (M03-09 Step 3, plan §6.1).
 *
 * An async Server Component cannot be rendered by Testing Library
 * directly, so the tests call the component function and render the
 * returned element. The server helper and the controller are mocked;
 * `redirect()` is mocked to throw (as the real one does).
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const fetchSearchPageMock = vi.fn();
vi.mock("./fetch-search.server", () => ({
  fetchSearchPage: (...args: unknown[]) => fetchSearchPageMock(...args),
}));

const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url),
}));

vi.mock("./SearchPageController", () => ({
  default: (props: Record<string, unknown>) => (
    <div
      data-testid="search-controller"
      data-view={String(props.view)}
      data-q={String((props.normalizedParams as { q: string }).q)}
    />
  ),
}));

import SearchPage, { metadata } from "./page";
import type { SearchResult } from "../../lib/search-api";

function makeProps() {
  return {
    normalizedParams: {
      q: "x",
      sort: "relevance" as const,
      page: 1,
      limit: 20,
    },
    view: "list" as const,
    initialResult: {
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      suggestions: [],
    } as SearchResult,
    initialError: null,
    retryAfterSeconds: null,
  };
}

beforeEach(() => {
  fetchSearchPageMock.mockReset();
  redirectMock.mockClear();
});

describe("page.tsx metadata", () => {
  it("robots index is false (noindex)", () => {
    expect(metadata.robots.index).toBe(false);
  });
});

describe("page.tsx — SearchPageResult handling (FIX-R06-01)", () => {
  it("guidance → input guidance, no controller", async () => {
    fetchSearchPageMock.mockResolvedValue({ kind: "guidance" });
    const element = await SearchPage({ searchParams: {} });
    render(element);
    expect(
      screen.getByText("Nhập ít nhất 2 ký tự để tìm kiếm."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("search-controller")).not.toBeInTheDocument();
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("redirect → redirect() with the full canonicalUrl", async () => {
    fetchSearchPageMock.mockResolvedValue({
      kind: "redirect",
      canonicalUrl: "/search?q=x&page=1",
    });
    await expect(
      SearchPage({ searchParams: { q: "x", page: "abc" } }),
    ).rejects.toThrow("NEXT_REDIRECT:/search?q=x&page=1");
    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenCalledWith("/search?q=x&page=1");
  });

  it("ready → H1 with q + controller with the serializable props", async () => {
    const props = makeProps();
    fetchSearchPageMock.mockResolvedValue({ kind: "ready", props });
    const element = await SearchPage({ searchParams: { q: "x" } });
    render(element);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      'Kết quả tìm kiếm cho "x"',
    );
    const controller = screen.getByTestId("search-controller");
    expect(controller).toHaveAttribute("data-view", "list");
    expect(controller).toHaveAttribute("data-q", "x");
  });

  it("passes searchParams verbatim (including repeated params as arrays)", async () => {
    fetchSearchPageMock.mockResolvedValue({ kind: "guidance" });
    const raw = { q: "x", page: ["1", "2"] };
    await SearchPage({ searchParams: raw });
    expect(fetchSearchPageMock).toHaveBeenCalledTimes(1);
    expect(fetchSearchPageMock).toHaveBeenCalledWith(raw);
  });

  it("guidance H1 does not show an undefined keyword", async () => {
    fetchSearchPageMock.mockResolvedValue({ kind: "guidance" });
    const element = await SearchPage({ searchParams: {} });
    render(element);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Kết quả tìm kiếm",
    );
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
  });
});
