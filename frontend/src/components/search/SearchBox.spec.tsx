/**
 * Tests for SearchBox (M03-09 Step 2, plan §4).
 *
 * Testing Library + user-event, `fetch` mocked — no real API call.
 * Real timers: the 250ms debounce runs in real time and `findBy*`
 * waits for the dropdown. (Fake timers deadlock with user-event's
 * internal waits, so they are not used here.)
 * Submit behaviour is asserted at router-call level only: the `/search`
 * destination page is Step 3 and does not exist yet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import SearchBox, { SEARCH_GUIDANCE_MESSAGE } from "./SearchBox";
import { SUGGEST_ERROR_MESSAGE } from "./SuggestDropdown";

const navState = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navState.push }),
  useSearchParams: () => navState.params,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fakeResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  } as Response;
}

function mockFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

// FIX-S2-RACE-01: one pending promise per query, resolved/rejected by
// the test at a chosen moment. The mock deliberately IGNORES the
// AbortSignal (worst case: the response already arrived before
// `abort()`), so the tests prove the component's own guards, not
// fetch's abort.
type DeferredResponse = {
  resolve: (value: Response) => void;
  reject: (reason: unknown) => void;
};

function mockFetchDeferred() {
  const pending = new Map<string, DeferredResponse[]>();
  const fetchMock = vi.fn((input: unknown) => {
    const url = new URL(String(input));
    const q = url.searchParams.get("q") ?? "";
    return new Promise<Response>((resolve, reject) => {
      const list = pending.get(q) ?? [];
      list.push({ resolve, reject });
      pending.set(q, list);
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    /** Resolve the most recent still-pending request for `q`. */
    resolveLatest(q: string, response: Response) {
      const deferred = pending.get(q)?.pop();
      if (!deferred) throw new Error(`no pending fetch for q=${q}`);
      deferred.resolve(response);
    },
    /** Reject the most recent still-pending request for `q`. */
    rejectLatest(q: string, reason: unknown) {
      const deferred = pending.get(q)?.pop();
      if (!deferred) throw new Error(`no pending fetch for q=${q}`);
      deferred.reject(reason);
    },
  };
}

async function waitForFetchCount(
  fetchMock: ReturnType<typeof mockFetchDeferred>["fetchMock"],
  count: number,
) {
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(count), {
    timeout: 3000,
  });
}

const SUGGEST_OLD = {
  data: [
    {
      type: "PRODUCT",
      id: "44444444-4444-4444-8444-444444444444",
      name: "Má phanh OLD",
      slug: "ma-phanh-old",
    },
  ],
};

const SUGGEST_NEW = {
  data: [
    {
      type: "PRODUCT",
      id: "55555555-5555-4555-8555-555555555555",
      name: "Lọc dầu NEW",
      slug: "loc-dau-new",
    },
  ],
};

const SUGGEST_OK = {
  data: [
    {
      type: "PRODUCT",
      id: "11111111-1111-4111-8111-111111111111",
      name: "Má phanh Toyota",
      slug: "ma-phanh-toyota",
    },
    {
      type: "BRAND",
      id: "22222222-2222-4222-8222-222222222222",
      name: "Toyota",
      slug: "toyota",
    },
    {
      type: "CATEGORY",
      id: "33333333-3333-4333-8333-333333333333",
      name: "Má phanh",
      slug: "ma-phanh",
    },
  ],
};

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
  navState.params = new URLSearchParams();
  navState.push.mockClear();
});

async function typeAndWaitForSuggest(text: string) {
  const input = screen.getByRole("combobox");
  await user.type(input, text);
  await screen.findByRole("listbox");
}

describe("SearchBox — suggest calls (AC-03)", () => {
  it("gõ 'mã phanh' → đúng 1 lần gọi suggest sau debounce, không gọi mỗi ký tự", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    await typeAndWaitForSuggest("mã phanh");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.pathname).toBe("/api/v1/search/suggest");
    expect(url.searchParams.get("q")).toBe("mã phanh");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("gõ 1 ký tự → 0 lần gọi suggest", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "m");
    await sleep(400);
    expect(fetchMock).toHaveBeenCalledTimes(0);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("gõ chỉ khoảng trắng → 0 lần gọi suggest", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "   ");
    await sleep(400);
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });
});

describe("SearchBox — display-only selection (RQ-61 chưa trả lời)", () => {
  it("ArrowDown + Enter trên mục display-only → điền tên mục, đóng dropdown, KHÔNG navigation", async () => {
    mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    await typeAndWaitForSuggest("phanh");
    const input = screen.getByRole("combobox");
    await user.keyboard("{ArrowDown}");
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      "search-suggest-listbox-option-0",
    );
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("Má phanh Toyota");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(navState.push).not.toHaveBeenCalled();
  });

  it("gõ lại đúng từ khóa vừa tìm → dropdown mở lại từ kết quả đã có, không gọi suggest lần 2", async () => {
    const fetchMock = mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    await typeAndWaitForSuggest("phanh");
    const input = screen.getByRole("combobox");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("Má phanh Toyota");
    // Re-type the same query synchronously (before the filled name's
    // debounce can fire a suggest for it): the component must show the
    // cached suggestions, not refetch.
    fireEvent.change(input, { target: { value: "phanh" } });
    await screen.findByRole("listbox");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("click trên mục gợi ý → điền tên mục, đóng dropdown, KHÔNG navigation", async () => {
    mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    await typeAndWaitForSuggest("phanh");
    await user.click(screen.getByText("Toyota"));
    expect(screen.getByRole("combobox")).toHaveValue("Toyota");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(navState.push).not.toHaveBeenCalled();
  });
});

describe("SearchBox — submit (router-call level)", () => {
  it("Enter khi không có mục focus → router push /search?q=<q đã trim>", async () => {
    mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    await typeAndWaitForSuggest("má phanh");
    // No item focused: press Escape first so Enter submits instead of
    // selecting, then Enter.
    await user.keyboard("{Escape}");
    await user.keyboard("{Enter}");
    expect(navState.push).toHaveBeenCalledTimes(1);
    const url = new URL(
      navState.push.mock.calls[0][0] as string,
      "http://localhost",
    );
    expect(url.pathname).toBe("/search");
    expect(url.searchParams.get("q")).toBe("má phanh");
  });

  it("submit với q có khoảng trắng thừa → q đã trim trong URL", async () => {
    mockFetch(fakeResponse(200, { data: [] }));
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "  má phanh  ");
    await user.keyboard("{Enter}");
    expect(navState.push).toHaveBeenCalledTimes(1);
    const url = new URL(
      navState.push.mock.calls[0][0] as string,
      "http://localhost",
    );
    expect(url.searchParams.get("q")).toBe("má phanh");
  });

  it("submit khi q < 2 ký tự → không gọi /search, hiện hướng dẫn nhập", async () => {
    mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "m");
    await user.click(screen.getByRole("button", { name: "Tìm kiếm" }));
    expect(navState.push).not.toHaveBeenCalled();
    expect(screen.getByText(SEARCH_GUIDANCE_MESSAGE)).toBeInTheDocument();
  });

  it("submit mang theo vehicleApplicationId trong URL hiện tại, nguyên vẹn", async () => {
    mockFetch(fakeResponse(200, { data: [] }));
    navState.params = new URLSearchParams(
      "q=má phanh&vehicleApplicationId= 11111111-1111-4111-8111-111111111111 ",
    );
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveValue("má phanh");
    await user.click(input);
    await user.keyboard("{Enter}");
    expect(navState.push).toHaveBeenCalledTimes(1);
    const url = new URL(
      navState.push.mock.calls[0][0] as string,
      "http://localhost",
    );
    expect(url.searchParams.get("q")).toBe("má phanh");
    expect(url.searchParams.get("vehicleApplicationId")).toBe(
      " 11111111-1111-4111-8111-111111111111 ",
    );
  });

  it("submit khi URL hiện tại không có vehicleApplicationId → không tự thêm param", async () => {
    mockFetch(fakeResponse(200, { data: [] }));
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "má phanh");
    await user.keyboard("{Enter}");
    expect(navState.push).toHaveBeenCalledTimes(1);
    const url = new URL(
      navState.push.mock.calls[0][0] as string,
      "http://localhost",
    );
    expect(url.searchParams.has("vehicleApplicationId")).toBe(false);
  });
});

describe("SearchBox — keyboard + clear + error", () => {
  it("Escape đóng dropdown, giữ nguyên từ khóa", async () => {
    mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    await typeAndWaitForSuggest("phanh");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("phanh");
  });

  it("nút clear xóa từ khóa + đóng dropdown", async () => {
    mockFetch(fakeResponse(200, SUGGEST_OK));
    render(<SearchBox />);
    await typeAndWaitForSuggest("phanh");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Xóa từ khóa" }));
    expect(screen.getByRole("combobox")).toHaveValue("");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xóa từ khóa" }),
    ).not.toBeInTheDocument();
  });

  it("suggest 429 → hiện trạng thái lỗi riêng, Enter vẫn submit được", async () => {
    mockFetch(
      fakeResponse(429, { error: "RATE_LIMITED", message: "Too many" }),
    );
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "phanh");
    await screen.findByText(SUGGEST_ERROR_MESSAGE);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    // The keyword is kept and the box is not disabled.
    expect(input).toHaveValue("phanh");
    expect(input).not.toBeDisabled();
    await user.keyboard("{Enter}");
    expect(navState.push).toHaveBeenCalledTimes(1);
    const url = new URL(
      navState.push.mock.calls[0][0] as string,
      "http://localhost",
    );
    expect(url.searchParams.get("q")).toBe("phanh");
  });

  it("q trong URL khởi tạo đúng giá trị ô tìm kiếm", () => {
    mockFetch(fakeResponse(200, SUGGEST_OK));
    navState.params = new URLSearchParams("q=lọc dầu động cơ");
    render(<SearchBox />);
    expect(screen.getByRole("combobox")).toHaveValue("lọc dầu động cơ");
  });
});

describe("SearchBox — FIX-S2-RACE-01 (request cũ vs query mới)", () => {
  it("request A đang chờ; gõ query B; A trả về TRONG debounce của B → KHÔNG hiện A", async () => {
    const deferred = mockFetchDeferred();
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "phanh");
    await waitForFetchCount(deferred.fetchMock, 1);
    // Gõ query B (đổi toàn bộ nội dung) — debounce của B bắt đầu chạy.
    fireEvent.change(input, { target: { value: "lọc dầu" } });
    // A trả về TRONG cửa sổ debounce 250ms của B.
    deferred.resolveLatest("phanh", fakeResponse(200, SUGGEST_OLD));
    await sleep(100);
    expect(input).toHaveValue("lọc dầu");
    expect(screen.queryByText("Má phanh OLD")).not.toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    // Sau đó B trả về → dropdown hiện kết quả của B (tự sửa đúng).
    await waitForFetchCount(deferred.fetchMock, 2);
    deferred.resolveLatest("lọc dầu", fakeResponse(200, SUGGEST_NEW));
    await screen.findByText("Lọc dầu NEW");
    expect(screen.queryByText("Má phanh OLD")).not.toBeInTheDocument();
  });

  it("request A trả về SAU khi request B đã gửi → KHÔNG ghi đè kết quả của B", async () => {
    const deferred = mockFetchDeferred();
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "phanh");
    await waitForFetchCount(deferred.fetchMock, 1);
    fireEvent.change(input, { target: { value: "lọc dầu" } });
    await waitForFetchCount(deferred.fetchMock, 2);
    deferred.resolveLatest("lọc dầu", fakeResponse(200, SUGGEST_NEW));
    await screen.findByText("Lọc dầu NEW");
    // A trả về muộn — phải bị loại.
    deferred.resolveLatest("phanh", fakeResponse(200, SUGGEST_OLD));
    await sleep(150);
    expect(screen.queryByText("Má phanh OLD")).not.toBeInTheDocument();
    expect(screen.getByText("Lọc dầu NEW")).toBeInTheDocument();
  });

  it("gõ lại đúng từ khóa đã có kết quả → mở lại dropdown, không gọi suggest lần 2", async () => {
    const deferred = mockFetchDeferred();
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "phanh");
    await waitForFetchCount(deferred.fetchMock, 1);
    deferred.resolveLatest("phanh", fakeResponse(200, SUGGEST_OK));
    await screen.findByRole("listbox");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Enter}");
    expect(input).toHaveValue("Má phanh Toyota");
    fireEvent.change(input, { target: { value: "phanh" } });
    await screen.findByRole("listbox");
    expect(deferred.fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("abort request cũ → KHÔNG hiện trạng thái lỗi giả", async () => {
    const deferred = mockFetchDeferred();
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "phanh");
    await waitForFetchCount(deferred.fetchMock, 1);
    fireEvent.change(input, { target: { value: "lọc dầu" } });
    // Request A bị abort khi gõ B; kể cả khi nó reject (mock bỏ qua
    // AbortSignal) thì cũng không được hiện trạng thái lỗi.
    deferred.rejectLatest("phanh", new Error("boom"));
    await sleep(150);
    expect(screen.queryByText(SUGGEST_ERROR_MESSAGE)).not.toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    // B vẫn chạy bình thường sau đó.
    await waitForFetchCount(deferred.fetchMock, 2);
    deferred.resolveLatest("lọc dầu", fakeResponse(200, SUGGEST_NEW));
    await screen.findByText("Lọc dầu NEW");
  });

  it("gõ query khác rồi quay lại query cũ trong lúc debounce → suggest được gọi lại cho query cũ", async () => {
    const deferred = mockFetchDeferred();
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "phanh");
    await waitForFetchCount(deferred.fetchMock, 1);
    // Gõ query khác → request A bị abort; rồi quay lại "phanh" ngay.
    fireEvent.change(input, { target: { value: "lọc dầu" } });
    fireEvent.change(input, { target: { value: "phanh" } });
    // Debounce chạy lại: query cũ chưa từng được trả lời nên phải gọi lại.
    await waitForFetchCount(deferred.fetchMock, 2);
    const secondUrl = new URL(deferred.fetchMock.mock.calls[1][0] as string);
    expect(secondUrl.searchParams.get("q")).toBe("phanh");
    deferred.resolveLatest("phanh", fakeResponse(200, SUGGEST_OK));
    await screen.findByRole("listbox");
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("kết quả cũ của query khác KHÔNG được mở lại dưới query hiện tại", async () => {
    const deferred = mockFetchDeferred();
    render(<SearchBox />);
    const input = screen.getByRole("combobox");
    await user.type(input, "phanh");
    await waitForFetchCount(deferred.fetchMock, 1);
    deferred.resolveLatest("phanh", fakeResponse(200, SUGGEST_OLD));
    await screen.findByText("Má phanh OLD");
    // Gõ query mới — request "lọc dầu" đang chờ, kết quả "phanh" vẫn
    // còn trong state.
    fireEvent.change(input, { target: { value: "lọc dầu" } });
    await waitForFetchCount(deferred.fetchMock, 2);
    // Gõ chen một query khác rồi quay lại "lọc dầu": kết quả "phanh"
    // không được hiện dưới "lọc dầu".
    fireEvent.change(input, { target: { value: "má" } });
    fireEvent.change(input, { target: { value: "lọc dầu" } });
    await sleep(100);
    expect(screen.queryByText("Má phanh OLD")).not.toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    // "lọc dầu" chưa từng được trả lời → gọi lại, rồi hiện kết quả mới.
    await waitForFetchCount(deferred.fetchMock, 3);
    deferred.resolveLatest("lọc dầu", fakeResponse(200, SUGGEST_NEW));
    await screen.findByText("Lọc dầu NEW");
  });
});
