import { useEffect } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import {
  AdminAuthProvider,
  useAdminAuth,
} from "../../../../lib/token-provider";
import VariantsPage from "./page";
import type { AdminVariantSummary } from "../../../../lib/vehicles-api";

// M04-02 Step 2 — variants page states. fetch is stubbed; auth comes
// from AdminAuthProvider initialAuth. The 409 delete path: page
// handleDelete rethrows, so the dialog keeps showing the API message
// itself (with the per-type counts). A stale list response must never
// overwrite a newer result (requestId guard, §4 Rev 04). The parent
// generation comes from search params; next/navigation + next/link are
// mocked (same pattern as the products page spec).

const GENERATION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MODEL_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MAKE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const DEFAULT_SEARCH =
  `generationId=${GENERATION_ID}&generationName=${encodeURIComponent("Thế hệ 2023")}` +
  `&modelId=${MODEL_ID}&modelName=${encodeURIComponent("Vios")}` +
  `&makeId=${MAKE_ID}&makeName=${encodeURIComponent("Toyota")}`;

const { searchState } = vi.hoisted(() => ({
  searchState: { value: "" },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(searchState.value),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    // eslint-disable-next-line jsx-a11y/anchor-has-content
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const V1: AdminVariantSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  generationId: GENERATION_ID,
  name: "1.5L CVT",
  slug: "15l-cvt",
  note: "Bản tiêu chuẩn",
  isVisible: true,
};

const HIDDEN: AdminVariantSummary = {
  id: "22222222-2222-4222-8222-222222222222",
  generationId: GENERATION_ID,
  name: "2.0L Turbo",
  slug: "20l-turbo",
  note: null,
  isVisible: false,
};

const V3: AdminVariantSummary = {
  id: "33333333-3333-4333-8333-333333333333",
  generationId: GENERATION_ID,
  name: "1.5L Hybrid",
  slug: "15l-hybrid",
  note: "Bản hybrid",
  isVisible: true,
};

const ALL_PERMS = [
  "vehicles.view",
  "vehicles.create",
  "vehicles.update",
  "vehicles.delete",
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function listResponse(
  items: AdminVariantSummary[] = [V1, HIDDEN],
  meta: { page: number; limit: number; total: number; totalPages: number } = {
    page: 1,
    limit: 20,
    total: items.length,
    totalPages: 1,
  },
) {
  return jsonResponse({ data: items, meta });
}

function renderPage(
  permissions: string[] = ALL_PERMS,
  token: string | null = "test-token",
) {
  return render(
    <ToastProvider>
      <AdminAuthProvider
        initialAuth={token ? { token, permissions } : { permissions }}
      >
        <CaptureAuth />
        <VariantsPage />
      </AdminAuthProvider>
    </ToastProvider>,
  );
}

// Rev 05: captures the provider's setAuth so a test can re-authenticate
// the already-mounted page (no remount — page state, including a pending
// form draft, survives). The probe renders nothing.
type SetAuthFn = (auth: { token: string; permissions: string[] }) => void;

let capturedSetAuth: SetAuthFn | null = null;

function CaptureAuth() {
  const { setAuth } = useAdminAuth();
  useEffect(() => {
    capturedSetAuth = setAuth;
  }, [setAuth]);
  return null;
}

describe("VariantsPage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    capturedSetAuth = null;
    searchState.value = DEFAULT_SEARCH;
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockList() {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
  }

  // A write (POST/PATCH/DELETE) that fails with 401/403; the list keeps
  // answering normally so the page loads first.
  function mockWriteError(
    match: (url: string, init?: RequestInit) => boolean,
    status: 401 | 403,
  ) {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (match(url, init)) {
        return jsonResponse(
          {
            statusCode: status,
            message:
              status === 401
                ? "Phiên đăng nhập đã hết hạn."
                : "Bạn không có quyền thực hiện thao tác này.",
            error: status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN",
          },
          status,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
  }

  // Shared §5.3 assertions after a write fails with 401/403: the denied
  // state is shown, the modal/dialog is gone (not merely hidden), no
  // success toast appears, the write was attempted exactly once (no
  // auto-retry), and the list was never reloaded. The draft IS preserved
  // in page state (Rev 05) — restoring it is covered by the draft tests
  // below; what is asserted here is that the failed write produced no
  // success outcome (no toast, no list reload).
  async function expectWriteAuthFailure(
    writeUrlPart: string,
    method: string,
    deniedText: string,
    successToast: string,
  ) {
    expect(await screen.findByText(deniedText)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText(successToast)).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) =>
          (url as string).includes(writeUrlPart) &&
          (init as RequestInit | undefined)?.method === method,
      ),
    ).toHaveLength(1);
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        (url as string).includes("/api/v1/admin/vehicles/variants"),
      ),
    ).toHaveLength(1);
  }

  // Rev 05: re-authenticate the already-mounted page (new token) so the
  // denied card gives way to the list again — without remounting, so a
  // pending form draft kept in page state survives.
  async function reauthenticate() {
    expect(capturedSetAuth).not.toBeNull();
    act(() => {
      capturedSetAuth?.({ token: "test-token-2", permissions: ALL_PERMS });
    });
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
  }

  // Open the create form and fill it with a distinctive draft (all four
  // fields, including a note so over-eager normalization would be
  // caught). Returns the dialog element.
  async function openCreateAndFillDraft(
    user: ReturnType<typeof userEvent.setup>,
  ) {
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Tên phiên bản"),
      "2.0L Turbo",
    );
    await user.type(within(dialog).getByLabelText("Slug"), "20l-turbo");
    await user.type(within(dialog).getByLabelText("Ghi chú"), "Bản cao cấp");
    await user.selectOptions(
      within(dialog).getByLabelText("Hiển thị"),
      "false",
    );
    return dialog;
  }

  // Open the edit form for the first row (1.5L CVT) and change all four
  // fields to the edited draft. Returns the dialog element.
  async function openEditAndChangeDraft(
    user: ReturnType<typeof userEvent.setup>,
  ) {
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên phiên bản");
    await user.clear(nameInput);
    await user.type(nameInput, "1.5L CVT mới");
    const slugInput = within(dialog).getByLabelText("Slug");
    await user.clear(slugInput);
    await user.type(slugInput, "15l-cvt-moi");
    const noteInput = within(dialog).getByLabelText("Ghi chú");
    await user.clear(noteInput);
    await user.type(noteInput, "Ghi chú mới");
    await user.selectOptions(
      within(dialog).getByLabelText("Hiển thị"),
      "false",
    );
    return dialog;
  }

  // The open form shows exactly the given draft values (all four fields).
  function expectDraftInDialog(
    dialog: HTMLElement,
    expected: {
      name: string;
      slug: string;
      note: string;
      isVisible: string;
    },
  ) {
    expect(
      (within(dialog).getByLabelText("Tên phiên bản") as HTMLInputElement)
        .value,
    ).toBe(expected.name);
    expect(
      (within(dialog).getByLabelText("Slug") as HTMLInputElement).value,
    ).toBe(expected.slug);
    expect(
      (within(dialog).getByLabelText("Ghi chú") as HTMLTextAreaElement).value,
    ).toBe(expected.note);
    expect(
      (within(dialog).getByLabelText("Hiển thị") as HTMLSelectElement).value,
    ).toBe(expected.isVisible);
  }

  it("without a token shows the login card and never calls the API", async () => {
    renderPage(ALL_PERMS, null);
    expect(
      await screen.findByText("Vui lòng đăng nhập để quản lý phiên bản."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without vehicles.view shows the forbidden card and never calls the API", async () => {
    renderPage([]);
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      ),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("API 401 shows the fixed expired-session message", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse(
        {
          statusCode: 401,
          message: "Phiên đăng nhập đã hết hạn.",
          error: "UNAUTHENTICATED",
        },
        401,
      ),
    );
    renderPage();
    expect(
      await screen.findByText("Phiên đăng nhập đã hết hạn."),
    ).toBeInTheDocument();
  });

  it("API 403 shows the forbidden card", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse(
        {
          statusCode: 403,
          message: "Bạn không có quyền thực hiện thao tác này.",
          error: "FORBIDDEN",
        },
        403,
      ),
    );
    renderPage();
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      ),
    ).toBeInTheDocument();
  });

  it("renders the list with note, badges and the footer, and no drill-down anywhere", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    expect(screen.getAllByText("1.5L CVT").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Bản tiêu chuẩn").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 phiên bản"),
    ).toBeInTheDocument();
    // Variants are the leaf: no drill-down link anywhere on the page.
    expect(
      document.querySelectorAll('a[href*="/vehicles/variants"]'),
    ).toHaveLength(0);
    expect(
      screen.queryByRole("link", { name: /Phiên bản của/ }),
    ).not.toBeInTheDocument();
  });

  it("breadcrumb links back through make, model and generation, chip shows the generation name hint", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    expect(screen.getByRole("link", { name: "Hãng xe" })).toHaveAttribute(
      "href",
      "/vehicles",
    );
    expect(screen.getByRole("link", { name: "Dòng xe" })).toHaveAttribute(
      "href",
      `/vehicles/models?makeId=${MAKE_ID}&makeName=Toyota`,
    );
    expect(screen.getByRole("link", { name: "Thế hệ" })).toHaveAttribute(
      "href",
      `/vehicles/generations?modelId=${MODEL_ID}&modelName=Vios&makeId=${MAKE_ID}&makeName=Toyota`,
    );
    expect(screen.getByText("Thế hệ 2023")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Phiên bản" }),
    ).toBeInTheDocument();
  });

  it("without hints the generation chip shows the shortened UUID", async () => {
    searchState.value = `generationId=${GENERATION_ID}&modelId=${MODEL_ID}`;
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    expect(screen.getByText("aaaaaaaa…")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dòng xe" })).toHaveAttribute(
      "href",
      "/vehicles",
    );
    expect(screen.getByRole("link", { name: "Thế hệ" })).toHaveAttribute(
      "href",
      `/vehicles/generations?modelId=${MODEL_ID}`,
    );
  });

  it("missing generationId shows guidance with a link to the parent page and never calls the API", async () => {
    searchState.value = `modelId=${MODEL_ID}&modelName=Vios&makeId=${MAKE_ID}&makeName=Toyota`;
    renderPage();
    expect(
      await screen.findByText("Chọn một thế hệ để xem danh sách phiên bản."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Quay lại danh sách thế hệ" }),
    ).toHaveAttribute(
      "href",
      `/vehicles/generations?modelId=${MODEL_ID}&modelName=Vios&makeId=${MAKE_ID}&makeName=Toyota`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("missing generationId without a modelId links back to /vehicles", async () => {
    searchState.value = "";
    renderPage();
    expect(
      await screen.findByText("Chọn một thế hệ để xem danh sách phiên bản."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Quay lại danh sách thế hệ" }),
    ).toHaveAttribute("href", "/vehicles");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("the first list call sends the generationId", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(`generationId=${GENERATION_ID}`),
      expect.anything(),
    );
  });

  it("applying the isVisible filter sends it to the API and resets to page 1", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("variant-filters");
    const visibilitySelect = within(filterForm).getByLabelText("Hiển thị");
    await user.selectOptions(visibilitySelect, "false");
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("isVisible=false"),
        expect.anything(),
      ),
    );
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringContaining("page=1"),
      expect.anything(),
    );
  });

  it("applying a name filter sends the trimmed q to the API (name-only search)", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("variant-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên phiên bản"),
      "  1.5L  ",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("q=1.5L"),
        expect.anything(),
      ),
    );
  });

  it("a stale list response does not overwrite a newer result", async () => {
    let resolveFirst!: (response: Response) => void;
    const firstRequest = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    fetchMock.mockImplementationOnce(() => firstRequest);
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse([V3]);
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    expect(screen.getByTestId("variant-skeleton")).toBeInTheDocument();
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("variant-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên phiên bản"),
      "Hybrid",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    // The newer request resolves with the Hybrid variant only.
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(1),
    );
    expect(screen.getAllByText("1.5L Hybrid").length).toBeGreaterThan(0);
    // Now the stale first request resolves with the unfiltered list.
    resolveFirst(listResponse());
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The stale data must not overwrite the newer result.
    expect(screen.getAllByTestId("variant-row")).toHaveLength(1);
    expect(screen.queryAllByText("1.5L CVT")).toHaveLength(0);
  });

  it("empty list with no filter shows 'Chưa có phiên bản nào.'", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse([], {
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
        });
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    expect(
      await screen.findByText("Chưa có phiên bản nào."),
    ).toBeInTheDocument();
  });

  it("empty list with a filter shows the filter-no-match message", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse([], {
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
        });
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getByTestId("variant-empty")).toBeInTheDocument(),
    );
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("variant-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên phiên bản"),
      "không có",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    expect(
      await screen.findByText("Không có kết quả phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
  });

  it("empty page with a non-zero total shows the emptied-page message", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse([], {
          page: 1,
          limit: 20,
          total: 20,
          totalPages: 1,
        });
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    expect(
      await screen.findByText("Trang hiện tại không còn dữ liệu."),
    ).toBeInTheDocument();
  });

  it("list error shows the message with a retry button that reloads", async () => {
    let attempts = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse(
            {
              statusCode: 500,
              message: "Lỗi máy chủ.",
              error: "INTERNAL_SERVER_ERROR",
            },
            500,
          );
        }
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    expect(await screen.findByText("Lỗi máy chủ.")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    expect(attempts).toBe(2);
  });

  it("create flow posts the new variant with the generationId and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith("/api/v1/vehicles/variants") &&
        init?.method === "POST"
      ) {
        return jsonResponse({ data: V3 }, 201);
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Tên phiên bản"),
      "1.5L Hybrid",
    );
    await user.type(within(dialog).getByLabelText("Ghi chú"), "Bản hybrid");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3002/api/v1/vehicles/variants",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        (url as string).endsWith("/api/v1/vehicles/variants") &&
        (init as RequestInit | undefined)?.method === "POST",
    );
    expect(JSON.parse((postCall?.[1] as RequestInit).body as string)).toEqual({
      name: "1.5L Hybrid",
      note: "Bản hybrid",
      isVisible: true,
      generationId: GENERATION_ID,
    });
    expect(
      await screen.findByText("Đã tạo phiên bản “1.5L Hybrid”."),
    ).toBeInTheDocument();
  });

  it("edit flow patches by UUID and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH"
      ) {
        return jsonResponse({ data: { ...V1, name: "1.5L CVT mới" } }, 200);
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên phiên bản");
    await user.clear(nameInput);
    await user.type(nameInput, "1.5L CVT mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    expect(
      await screen.findByText("Đã lưu phiên bản “1.5L CVT mới”."),
    ).toBeInTheDocument();
  });

  it("delete flow removes the variant and shows a success toast", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return deleted ? listResponse([HIDDEN]) : listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa phiên bản" }),
    );
    expect(
      await screen.findByText("Đã xóa phiên bản “1.5L CVT”."),
    ).toBeInTheDocument();
  });

  it("delete blocked by 409 keeps the dialog open with the API message", async () => {
    const blocked = "Phiên bản còn 2 cấu hình xe.";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/variants/") &&
        init?.method === "DELETE"
      ) {
        return jsonResponse(
          {
            statusCode: 409,
            message: blocked,
            error: "VEHICLE_HAS_CHILDREN",
            details: [
              {
                field: "applications",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Phiên bản còn 2 cấu hình xe.",
              },
            ],
          },
          409,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa phiên bản" }),
    );
    // The message appears twice in the dialog: the main alert + the
    // details item (same wording — the server's per-type breakdown).
    expect(await within(dialog).findAllByText(blocked)).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledWith(
      `http://localhost:3002/api/v1/vehicles/variants/${V1.id}`,
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(screen.getAllByTestId("variant-row")).toHaveLength(2);
  });

  it("deleting the last item of a page steps back one page", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/variants/") &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        const page = new URL(url).searchParams.get("page");
        if (page === "2" && !deleted) {
          return listResponse([V3], {
            page: 2,
            limit: 20,
            total: 21,
            totalPages: 2,
          });
        }
        if (page === "2" && deleted) {
          return listResponse([], {
            page: 2,
            limit: 20,
            total: 20,
            totalPages: 1,
          });
        }
        return listResponse([V1, HIDDEN], {
          page: 1,
          limit: 20,
          total: 21,
          totalPages: 2,
        });
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(1),
    );
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa phiên bản" }),
    );
    // The empty page 2 steps back: page 1 is fetched again.
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([calledUrl]) =>
          (calledUrl as string).includes("page=1"),
        ).length,
      ).toBeGreaterThan(1),
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
  });

  it("visibility toggle patches isVisible by UUID, reloads and toasts", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH"
      ) {
        return jsonResponse({ data: { ...V1, isVisible: false } }, 200);
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn phiên bản 1.5L CVT" })[0],
    );
    const patchCall = await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([url, init]) =>
          (url as string).endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
          (init as RequestInit | undefined)?.method === "PATCH",
      );
      expect(call).toBeDefined();
      return call;
    });
    expect(JSON.parse((patchCall?.[1] as RequestInit).body as string)).toEqual({
      isVisible: false,
    });
    expect(
      await screen.findByText("Đã ẩn phiên bản “1.5L CVT”."),
    ).toBeInTheDocument();
  });

  it("toggle 401 switches to the login card with no success toast", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn phiên bản 1.5L CVT" })[0],
    );
    expect(
      await screen.findByText("Phiên đăng nhập đã hết hạn."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Đã ẩn phiên bản “1.5L CVT”."),
    ).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) =>
          (url as string).endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
          (init as RequestInit | undefined)?.method === "PATCH",
      ),
    ).toHaveLength(1);
  });

  it("toggle 403 switches to the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn phiên bản 1.5L CVT" })[0],
    );
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      ),
    ).toBeInTheDocument();
  });

  it("toggle failure other than 401/403 shows a row-level error and keeps the list", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH"
      ) {
        return jsonResponse(
          {
            statusCode: 500,
            message: "Lỗi máy chủ.",
            error: "INTERNAL_SERVER_ERROR",
          },
          500,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn phiên bản 1.5L CVT" })[0],
    );
    expect(await screen.findAllByText("Lỗi máy chủ.")).toHaveLength(2);
    expect(screen.getAllByTestId("variant-row")).toHaveLength(2);
  });

  it("submit 401 closes the form modal and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/variants") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Tên phiên bản"),
      "1.5L Hybrid",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/variants",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo phiên bản “1.5L Hybrid”.",
    );
  });

  it("submit 403 on create closes the form modal and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/variants") && init?.method === "POST",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Tên phiên bản"),
      "1.5L Hybrid",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/variants",
      "POST",
      "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      "Đã tạo phiên bản “1.5L Hybrid”.",
    );
  });

  it("submit 401 on edit closes the form modal and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên phiên bản");
    await user.clear(nameInput);
    await user.type(nameInput, "1.5L CVT mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu phiên bản “1.5L CVT mới”.",
    );
  });

  it("submit 403 on edit closes the form modal and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên phiên bản");
    await user.clear(nameInput);
    await user.type(nameInput, "1.5L CVT mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "PATCH",
      "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      "Đã lưu phiên bản “1.5L CVT mới”.",
    );
  });

  it("delete 401 closes the delete dialog and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "DELETE",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa phiên bản" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "DELETE",
      "Phiên đăng nhập đã hết hạn.",
      "Đã xóa phiên bản “1.5L CVT”.",
    );
  });

  it("delete 403 closes the delete dialog and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "DELETE",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa phiên bản" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "DELETE",
      "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      "Đã xóa phiên bản “1.5L CVT”.",
    );
  });

  // Rev 05 — draft preservation (FIX-01…FIX-05): a write failing with
  // 401/403 closes the modal/dialog AND keeps the draft in page state;
  // reopening the matching form restores it exactly.

  it("create 401 restores the full draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/variants") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/variants",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo phiên bản “2.0L Turbo”.",
    );
    await reauthenticate();
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "2.0L Turbo",
      slug: "20l-turbo",
      note: "Bản cao cấp",
      isVisible: "false",
    });
  });

  it("create 403 restores the full draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/variants") && init?.method === "POST",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/variants",
      "POST",
      "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      "Đã tạo phiên bản “2.0L Turbo”.",
    );
    await reauthenticate();
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "2.0L Turbo",
      slug: "20l-turbo",
      note: "Bản cao cấp",
      isVisible: "false",
    });
  });

  it("edit 401 restores the edited draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu phiên bản “1.5L CVT mới”.",
    );
    await reauthenticate();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "1.5L CVT mới",
      slug: "15l-cvt-moi",
      note: "Ghi chú mới",
      isVisible: "false",
    });
  });

  it("edit 403 restores the edited draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "PATCH",
      "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      "Đã lưu phiên bản “1.5L CVT mới”.",
    );
    await reauthenticate();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "1.5L CVT mới",
      slug: "15l-cvt-moi",
      note: "Ghi chú mới",
      isVisible: "false",
    });
  });

  it("create success clears the pending draft", async () => {
    // First POST fails with 401 (draft saved), the retry succeeds.
    let postAttempts = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith("/api/v1/vehicles/variants") &&
        init?.method === "POST"
      ) {
        postAttempts += 1;
        if (postAttempts === 1) {
          return jsonResponse(
            {
              statusCode: 401,
              message: "Phiên đăng nhập đã hết hạn.",
              error: "UNAUTHENTICATED",
            },
            401,
          );
        }
        return jsonResponse({
          data: {
            id: "33333333-3333-4333-8333-333333333333",
            generationId: GENERATION_ID,
            name: "2.0L Turbo",
            slug: "20l-turbo",
            note: "Bản cao cấp",
            isVisible: false,
          },
        });
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/variants",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo phiên bản “2.0L Turbo”.",
    );
    await reauthenticate();
    // Reopen: the draft is restored...
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    const reopened = screen.getByRole("dialog");
    expectDraftInDialog(reopened, {
      name: "2.0L Turbo",
      slug: "20l-turbo",
      note: "Bản cao cấp",
      isVisible: "false",
    });
    // ...and submitting it now succeeds, clearing the pending draft.
    await user.click(
      within(reopened).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Đã tạo phiên bản “2.0L Turbo”."),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Reopening create again must be empty — no draft left.
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "",
      slug: "",
      note: "",
      isVisible: "true",
    });
  });

  it("edit success clears the pending draft", async () => {
    // First PATCH fails with 401 (draft saved), the retry succeeds.
    let patchAttempts = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "PATCH"
      ) {
        patchAttempts += 1;
        if (patchAttempts === 1) {
          return jsonResponse(
            {
              statusCode: 401,
              message: "Phiên đăng nhập đã hết hạn.",
              error: "UNAUTHENTICATED",
            },
            401,
          );
        }
        return jsonResponse({
          data: {
            ...V1,
            name: "1.5L CVT mới",
            slug: "15l-cvt-moi",
            note: "Ghi chú mới",
            isVisible: false,
          },
        });
      }
      if (url.includes("/api/v1/admin/vehicles/variants")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu phiên bản “1.5L CVT mới”.",
    );
    await reauthenticate();
    // Reopen: the draft is restored...
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const reopened = screen.getByRole("dialog");
    expectDraftInDialog(reopened, {
      name: "1.5L CVT mới",
      slug: "15l-cvt-moi",
      note: "Ghi chú mới",
      isVisible: "false",
    });
    // ...and submitting it now succeeds, clearing the pending draft.
    await user.click(
      within(reopened).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Đã lưu phiên bản “1.5L CVT mới”."),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Reopening edit shows the saved data (the list mock still returns
    // the original 1.5L CVT) — the edited draft must NOT come back.
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "1.5L CVT",
      slug: "15l-cvt",
      note: "Bản tiêu chuẩn",
      isVisible: "true",
    });
  });

  it("delete 401 does not remove the variant from the list", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "DELETE",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa phiên bản" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "DELETE",
      "Phiên đăng nhập đã hết hạn.",
      "Đã xóa phiên bản “1.5L CVT”.",
    );
    // The variant is still there: re-authenticate and the list shows it again.
    await reauthenticate();
    expect(screen.getAllByText("1.5L CVT").length).toBeGreaterThan(0);
  });

  it("delete 403 does not remove the variant from the list", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/variants/${V1.id}`) &&
        init?.method === "DELETE",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa phiên bản" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/variants/${V1.id}`,
      "DELETE",
      "Tài khoản của bạn không có quyền xem danh sách phiên bản.",
      "Đã xóa phiên bản “1.5L CVT”.",
    );
    // The variant is still there: re-authenticate and the list shows it again.
    await reauthenticate();
    expect(screen.getAllByText("1.5L CVT").length).toBeGreaterThan(0);
  });

  it("opening a different form does not consume the pending create draft", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/variants") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/variants",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo phiên bản “2.0L Turbo”.",
    );
    await reauthenticate();
    // Open EDIT on 1.5L CVT: the create draft must NOT be restored here.
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const editDialog = screen.getByRole("dialog");
    expectDraftInDialog(editDialog, {
      name: "1.5L CVT",
      slug: "15l-cvt",
      note: "Bản tiêu chuẩn",
      isVisible: "true",
    });
    // Cancel the edit: the create draft must survive.
    await user.click(within(editDialog).getByRole("button", { name: "Hủy" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Open create: the draft is still there.
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "2.0L Turbo",
      slug: "20l-turbo",
      note: "Bản cao cấp",
      isVisible: "false",
    });
  });

  it("the restored draft is consumed exactly once", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/variants") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("variant-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo phiên bản" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/variants",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo phiên bản “2.0L Turbo”.",
    );
    await reauthenticate();
    // First reopen restores the draft...
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "2.0L Turbo",
      slug: "20l-turbo",
      note: "Bản cao cấp",
      isVisible: "false",
    });
    // ...cancel discards it; a second reopen must be empty.
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Hủy",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Tạo phiên bản" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "",
      slug: "",
      note: "",
      isVisible: "true",
    });
  });
});
