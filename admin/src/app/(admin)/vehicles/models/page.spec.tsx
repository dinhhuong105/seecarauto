import { useEffect } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import {
  AdminAuthProvider,
  useAdminAuth,
} from "../../../../lib/token-provider";
import ModelsPage from "./page";
import type { AdminModelSummary } from "../../../../lib/vehicles-api";

// M04-02 Step 2 — models page states (same shape as the makes page).
// fetch is stubbed; auth comes from AdminAuthProvider initialAuth.
// The parent makeId comes from the search params (mocked below); without
// it the page shows a guidance state and never calls the API. The 409
// delete path: page handleDelete rethrows, so the dialog keeps showing
// the API message itself (with the per-type counts). A stale list
// response must never overwrite a newer result (requestId guard,
// §4 Rev 04). Mutations address the model by UUID (plan §0.4.1).

const MAKE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const { searchParamsState } = vi.hoisted(() => ({
  searchParamsState: {
    // Literal here (not MAKE_ID): vi.hoisted runs before the const
    // below is initialized, so referencing it would throw a TDZ error.
    value: `makeId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa&makeName=Toyota`,
  },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(searchParamsState.value),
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

const COROLLA: AdminModelSummary = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  makeId: MAKE_ID,
  name: "Corolla",
  slug: "corolla",
  isVisible: true,
};

const HIDDEN: AdminModelSummary = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  makeId: MAKE_ID,
  name: "Dòng xe ẩn",
  slug: "dong-xe-an",
  isVisible: false,
};

const CAMRY: AdminModelSummary = {
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  makeId: MAKE_ID,
  name: "Camry",
  slug: "camry",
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
  items: AdminModelSummary[] = [COROLLA, HIDDEN],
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
        <ModelsPage />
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

describe("ModelsPage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    capturedSetAuth = null;
    searchParamsState.value = `makeId=${MAKE_ID}&makeName=Toyota`;
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockList() {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/models")) {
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
      if (url.includes("/api/v1/admin/vehicles/models")) {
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
        (url as string).includes("/api/v1/admin/vehicles/models"),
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
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
  }

  // Open the create form and fill it with a distinctive draft (all three
  // fields). Returns the dialog element.
  async function openCreateAndFillDraft(
    user: ReturnType<typeof userEvent.setup>,
  ) {
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên dòng xe"), "Camry");
    await user.type(within(dialog).getByLabelText("Slug"), "camry");
    await user.selectOptions(
      within(dialog).getByLabelText("Hiển thị"),
      "false",
    );
    return dialog;
  }

  // Open the edit form for the first row (Corolla) and change all three
  // fields to the edited draft. Returns the dialog element.
  async function openEditAndChangeDraft(
    user: ReturnType<typeof userEvent.setup>,
  ) {
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên dòng xe");
    await user.clear(nameInput);
    await user.type(nameInput, "Corolla mới");
    const slugInput = within(dialog).getByLabelText("Slug");
    await user.clear(slugInput);
    await user.type(slugInput, "corolla-moi");
    await user.selectOptions(
      within(dialog).getByLabelText("Hiển thị"),
      "false",
    );
    return dialog;
  }

  // The open form shows exactly the given draft values (all three fields).
  function expectDraftInDialog(
    dialog: HTMLElement,
    expected: {
      name: string;
      slug: string;
      isVisible: string;
    },
  ) {
    expect(
      (within(dialog).getByLabelText("Tên dòng xe") as HTMLInputElement).value,
    ).toBe(expected.name);
    expect(
      (within(dialog).getByLabelText("Slug") as HTMLInputElement).value,
    ).toBe(expected.slug);
    expect(
      (within(dialog).getByLabelText("Hiển thị") as HTMLSelectElement).value,
    ).toBe(expected.isVisible);
  }

  it("without a token shows the login card and never calls the API", async () => {
    renderPage(ALL_PERMS, null);
    expect(
      await screen.findByText("Vui lòng đăng nhập để quản lý dòng xe."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without vehicles.view shows the forbidden card and never calls the API", async () => {
    renderPage([]);
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      ),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without makeId shows the guidance state and never calls the API", async () => {
    searchParamsState.value = "";
    renderPage();
    expect(
      await screen.findByText("Chọn một hãng xe để xem danh sách dòng xe."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Quay lại danh sách hãng xe" }),
    ).toHaveAttribute("href", "/vehicles");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("API 401 shows the fixed expired-session message", async () => {
    // A fresh Response per call: a consumed Response body would make the
    // second .json() throw and mask the 401 as a generic error.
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
        "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      ),
    ).toBeInTheDocument();
  });

  it("renders the list with badges and the footer", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    expect(screen.getAllByText("Corolla").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 dòng xe"),
    ).toBeInTheDocument();
  });

  it("the list request is filtered by the parent makeId", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(`makeId=${MAKE_ID}`),
      expect.anything(),
    );
  });

  it("breadcrumb links back to the makes list and the chip shows the makeName hint", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    expect(screen.getByRole("link", { name: "Hãng xe" })).toHaveAttribute(
      "href",
      "/vehicles",
    );
    expect(screen.getByTestId("model-make-chip")).toHaveTextContent("Toyota");
  });

  it("without a makeName hint the chip shows the shortened UUID", async () => {
    searchParamsState.value = `makeId=${MAKE_ID}`;
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    expect(screen.getByTestId("model-make-chip")).toHaveTextContent(
      "aaaaaaaa…",
    );
  });

  it("applying the isVisible filter sends it to the API and resets to page 1", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("model-filters");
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
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("model-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên dòng xe"),
      "  Corolla  ",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("q=Corolla"),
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
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return listResponse([CAMRY]);
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    expect(screen.getByTestId("model-skeleton")).toBeInTheDocument();
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("model-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên dòng xe"),
      "Camry",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    // The newer request resolves with Camry only.
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(1),
    );
    expect(screen.getAllByText("Camry").length).toBeGreaterThan(0);
    // Now the stale first request resolves with the unfiltered list.
    resolveFirst(listResponse());
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The stale data must not overwrite the newer result.
    expect(screen.getAllByTestId("model-row")).toHaveLength(1);
    expect(screen.queryAllByText("Corolla")).toHaveLength(0);
  });

  it("pagination moves to the next page", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/models")) {
        const page = new URL(url).searchParams.get("page");
        if (page === "2") {
          return listResponse([CAMRY], {
            page: 2,
            limit: 20,
            total: 45,
            totalPages: 3,
          });
        }
        return listResponse([COROLLA, HIDDEN], {
          page: 1,
          limit: 20,
          total: 45,
          totalPages: 3,
        });
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("page=2"),
        expect.anything(),
      ),
    );
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(1),
    );
  });

  it("empty list with no filter shows 'Chưa có dòng xe nào.'", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/models")) {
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
    expect(await screen.findByText("Chưa có dòng xe nào.")).toBeInTheDocument();
  });

  it("empty list with a filter shows the filter-no-match message", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/models")) {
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
    expect(await screen.findByText("Chưa có dòng xe nào.")).toBeInTheDocument();
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("model-filters");
    await user.selectOptions(
      within(filterForm).getByLabelText("Hiển thị"),
      "false",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    expect(
      await screen.findByText("Không có kết quả phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
  });

  it("an emptied page shows 'Trang hiện tại không còn dữ liệu.'", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/models")) {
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

  it("create flow posts the new model with makeId and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/v1/vehicles/models") && init?.method === "POST") {
        return jsonResponse({ data: CAMRY }, 201);
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên dòng xe"), "Camry");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3002/api/v1/vehicles/models",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        (url as string).endsWith("/api/v1/vehicles/models") &&
        (init as RequestInit | undefined)?.method === "POST",
    );
    expect(JSON.parse(postCall?.[1]?.body as string)).toMatchObject({
      makeId: MAKE_ID,
      name: "Camry",
    });
    expect(
      await screen.findByText("Đã tạo dòng xe “Camry”."),
    ).toBeInTheDocument();
  });

  it("edit flow patches by UUID and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH"
      ) {
        return jsonResponse({ data: { ...COROLLA, name: "Corolla mới" } }, 200);
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên dòng xe");
    await user.clear(nameInput);
    await user.type(nameInput, "Corolla mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    expect(
      await screen.findByText("Đã lưu dòng xe “Corolla mới”."),
    ).toBeInTheDocument();
  });

  it("delete flow removes the model and shows a success toast", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return deleted ? listResponse([HIDDEN]) : listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa dòng xe" }),
    );
    expect(
      await screen.findByText("Đã xóa dòng xe “Corolla”."),
    ).toBeInTheDocument();
  });

  it("delete blocked by 409 keeps the dialog open with the API message", async () => {
    const blocked = "Dòng xe còn 2 thế hệ và 1 cấu hình xe.";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/models/") &&
        init?.method === "DELETE"
      ) {
        return jsonResponse(
          {
            statusCode: 409,
            message: blocked,
            error: "VEHICLE_HAS_CHILDREN",
            details: [
              {
                field: "generations",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Dòng xe còn 2 thế hệ.",
              },
              {
                field: "applications",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Dòng xe còn 1 cấu hình xe.",
              },
            ],
          },
          409,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa dòng xe" }),
    );
    expect(await within(dialog).findByText(blocked)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `http://localhost:3002/api/v1/vehicles/models/${COROLLA.id}`,
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(screen.getAllByTestId("model-row")).toHaveLength(2);
  });

  it("deleting the last item of a page steps back one page", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/models/") &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        const page = new URL(url).searchParams.get("page");
        if (page === "2" && !deleted) {
          return listResponse([CAMRY], {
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
        return listResponse([COROLLA, HIDDEN], {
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
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(1),
    );
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa dòng xe" }),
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
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
  });

  it("toggling visibility patches isVisible by UUID and shows a toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH"
      ) {
        return jsonResponse({ data: { ...COROLLA, isVisible: false } }, 200);
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn dòng xe Corolla" })[0],
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `http://localhost:3002/api/v1/vehicles/models/${COROLLA.id}`,
        expect.objectContaining({ method: "PATCH" }),
      ),
    );
    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        (url as string).endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        (init as RequestInit | undefined)?.method === "PATCH",
    );
    expect(JSON.parse(patchCall?.[1]?.body as string)).toEqual({
      isVisible: false,
    });
    expect(
      await screen.findByText("Đã ẩn dòng xe “Corolla”."),
    ).toBeInTheDocument();
  });

  it("toggle 401 switches the page to the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn dòng xe Corolla" })[0],
    );
    expect(
      await screen.findByText("Phiên đăng nhập đã hết hạn."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Đã ẩn dòng xe “Corolla”."),
    ).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) =>
          (url as string).endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
          (init as RequestInit | undefined)?.method === "PATCH",
      ),
    ).toHaveLength(1);
  });

  it("toggle 403 switches the page to the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn dòng xe Corolla" })[0],
    );
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      ),
    ).toBeInTheDocument();
  });

  it("toggle failure with another error shows a row-level error and keeps the list", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH"
      ) {
        return jsonResponse(
          {
            statusCode: 500,
            message: "Lỗi máy chủ, vui lòng thử lại.",
            error: "INTERNAL_ERROR",
          },
          500,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn dòng xe Corolla" })[0],
    );
    // Desktop row + mobile card each render the row-level error once.
    expect(
      await screen.findAllByText("Lỗi máy chủ, vui lòng thử lại."),
    ).toHaveLength(2);
    expect(screen.getAllByTestId("model-row")).toHaveLength(2);
  });

  it("submit 401 closes the form modal and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/models") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên dòng xe"), "Camry");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/models",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo dòng xe “Camry”.",
    );
  });

  it("submit 403 on create closes the form modal and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/models") && init?.method === "POST",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên dòng xe"), "Camry");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/models",
      "POST",
      "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      "Đã tạo dòng xe “Camry”.",
    );
  });

  it("submit 401 on edit closes the form modal and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên dòng xe");
    await user.clear(nameInput);
    await user.type(nameInput, "Corolla mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu dòng xe “Corolla mới”.",
    );
  });

  it("submit 403 on edit closes the form modal and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên dòng xe");
    await user.clear(nameInput);
    await user.type(nameInput, "Corolla mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "PATCH",
      "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      "Đã lưu dòng xe “Corolla mới”.",
    );
  });

  it("delete 401 closes the delete dialog and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "DELETE",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa dòng xe" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "DELETE",
      "Phiên đăng nhập đã hết hạn.",
      "Đã xóa dòng xe “Corolla”.",
    );
  });

  it("delete 403 closes the delete dialog and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "DELETE",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa dòng xe" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "DELETE",
      "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      "Đã xóa dòng xe “Corolla”.",
    );
  });

  // Rev 05 — draft preservation (FIX-01…FIX-05): a write failing with
  // 401/403 closes the modal/dialog AND keeps the draft in page state;
  // reopening the matching form restores it exactly. Edit drafts match
  // by UUID (plan §0.4.2), not by slug.

  it("create 401 restores the full draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/models") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/models",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo dòng xe “Camry”.",
    );
    await reauthenticate();
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Camry",
      slug: "camry",
      isVisible: "false",
    });
  });

  it("create 403 restores the full draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/models") && init?.method === "POST",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/models",
      "POST",
      "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      "Đã tạo dòng xe “Camry”.",
    );
    await reauthenticate();
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Camry",
      slug: "camry",
      isVisible: "false",
    });
  });

  it("edit 401 restores the edited draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu dòng xe “Corolla mới”.",
    );
    await reauthenticate();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Corolla mới",
      slug: "corolla-moi",
      isVisible: "false",
    });
  });

  it("edit 403 restores the edited draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "PATCH",
      "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      "Đã lưu dòng xe “Corolla mới”.",
    );
    await reauthenticate();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Corolla mới",
      slug: "corolla-moi",
      isVisible: "false",
    });
  });

  it("create success clears the pending draft", async () => {
    // First POST fails with 401 (draft saved), the retry succeeds.
    let postAttempts = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/v1/vehicles/models") && init?.method === "POST") {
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
        return jsonResponse({ data: { ...CAMRY, isVisible: false } });
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/models",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo dòng xe “Camry”.",
    );
    await reauthenticate();
    // Reopen: the draft is restored...
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    const reopened = screen.getByRole("dialog");
    expectDraftInDialog(reopened, {
      name: "Camry",
      slug: "camry",
      isVisible: "false",
    });
    // ...and submitting it now succeeds, clearing the pending draft.
    await user.click(
      within(reopened).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await waitFor(() =>
      expect(screen.getByText("Đã tạo dòng xe “Camry”.")).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Reopening create again must be empty — no draft left.
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "",
      slug: "",
      isVisible: "true",
    });
  });

  it("edit success clears the pending draft", async () => {
    // First PATCH fails with 401 (draft saved), the retry succeeds.
    let patchAttempts = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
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
            ...COROLLA,
            name: "Corolla mới",
            slug: "corolla-moi",
            isVisible: false,
          },
        });
      }
      if (url.includes("/api/v1/admin/vehicles/models")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu dòng xe “Corolla mới”.",
    );
    await reauthenticate();
    // Reopen: the draft is restored...
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const reopened = screen.getByRole("dialog");
    expectDraftInDialog(reopened, {
      name: "Corolla mới",
      slug: "corolla-moi",
      isVisible: "false",
    });
    // ...and submitting it now succeeds, clearing the pending draft.
    await user.click(
      within(reopened).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Đã lưu dòng xe “Corolla mới”."),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Reopening edit shows the saved data (the list mock still returns
    // the original Corolla) — the edited draft must NOT come back.
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Corolla",
      slug: "corolla",
      isVisible: "true",
    });
  });

  it("delete 401 does not remove the model from the list", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "DELETE",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa dòng xe" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "DELETE",
      "Phiên đăng nhập đã hết hạn.",
      "Đã xóa dòng xe “Corolla”.",
    );
    // The model is still there: re-authenticate and the list shows it again.
    await reauthenticate();
    expect(screen.getAllByText("Corolla").length).toBeGreaterThan(0);
  });

  it("delete 403 does not remove the model from the list", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(`/api/v1/vehicles/models/${COROLLA.id}`) &&
        init?.method === "DELETE",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa dòng xe" }),
    );
    await expectWriteAuthFailure(
      `/api/v1/vehicles/models/${COROLLA.id}`,
      "DELETE",
      "Tài khoản của bạn không có quyền xem danh sách dòng xe.",
      "Đã xóa dòng xe “Corolla”.",
    );
    // The model is still there: re-authenticate and the list shows it again.
    await reauthenticate();
    expect(screen.getAllByText("Corolla").length).toBeGreaterThan(0);
  });

  it("opening a different form does not consume the pending create draft", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/models") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/models",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo dòng xe “Camry”.",
    );
    await reauthenticate();
    // Open EDIT on Corolla: the create draft must NOT be restored here.
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const editDialog = screen.getByRole("dialog");
    expectDraftInDialog(editDialog, {
      name: "Corolla",
      slug: "corolla",
      isVisible: "true",
    });
    // Cancel the edit: the create draft must survive.
    await user.click(within(editDialog).getByRole("button", { name: "Hủy" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Open create: the draft is still there.
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Camry",
      slug: "camry",
      isVisible: "false",
    });
  });

  it("the restored draft is consumed exactly once", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/models") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo dòng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/models",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo dòng xe “Camry”.",
    );
    await reauthenticate();
    // First reopen restores the draft...
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Camry",
      slug: "camry",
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
    await user.click(screen.getByRole("button", { name: "Tạo dòng xe" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "",
      slug: "",
      isVisible: "true",
    });
  });

  it("every row links to its generations with modelId, modelName, makeId and encoded makeName", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("model-row")).toHaveLength(2),
    );
    const links = screen.getAllByTestId("model-generations-link");
    // Desktop table + mobile card each render the link once per row.
    expect(links).toHaveLength(4);
    expect(links[0]).toHaveAttribute(
      "href",
      `/vehicles/generations?modelId=${COROLLA.id}&modelName=Corolla&makeId=${MAKE_ID}&makeName=Toyota`,
    );
    expect(links[1]).toHaveAttribute(
      "href",
      `/vehicles/generations?modelId=${HIDDEN.id}&modelName=D%C3%B2ng%20xe%20%E1%BA%A9n&makeId=${MAKE_ID}&makeName=Toyota`,
    );
  });
});
