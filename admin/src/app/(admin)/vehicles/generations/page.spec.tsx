import { useEffect } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import {
  AdminAuthProvider,
  useAdminAuth,
} from "../../../../lib/token-provider";
import GenerationsPage from "./page";
import type { AdminGenerationSummary } from "../../../../lib/vehicles-api";

// M04-02 Step 2 — generations page states (same shape as the Makes page).
// fetch is stubbed; auth comes from AdminAuthProvider initialAuth. The
// parent modelId comes from the `modelId` search param (mocked below);
// without it the page shows guidance and never calls the API. The 409
// delete path: page handleDelete rethrows, so the dialog keeps showing
// the API message itself (with the per-type counts). A stale list
// response must never overwrite a newer result (requestId guard, §4
// Rev 04).

const MODEL_ID = "11111111-1111-4111-8111-111111111111";
const MAKE_ID = "22222222-2222-4222-8222-222222222222";

const { searchParamsState } = vi.hoisted(() => ({
  // Literals here, not the MODEL_ID/MAKE_ID consts below: the hoisted
  // factory runs before the module body, so those consts are not
  // initialized yet when this runs.
  searchParamsState: {
    value:
      "modelId=11111111-1111-4111-8111-111111111111&modelName=Vios&makeId=22222222-2222-4222-8222-222222222222&makeName=Toyota",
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

const GEN_CURRENT: AdminGenerationSummary = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  modelId: MODEL_ID,
  name: "Thế hệ thứ 11",
  slug: "the-he-thu-11",
  yearFrom: 2020,
  yearTo: null,
  isVisible: true,
};

const GEN_OLD: AdminGenerationSummary = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  modelId: MODEL_ID,
  name: "Thế hệ thứ 10",
  slug: "the-he-thu-10",
  yearFrom: 2015,
  yearTo: 2019,
  isVisible: false,
};

const GEN_NEW: AdminGenerationSummary = {
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  modelId: MODEL_ID,
  name: "Thế hệ thứ 12",
  slug: "the-he-thu-12",
  yearFrom: 2024,
  yearTo: null,
  isVisible: true,
};

const ALL_PERMS = [
  "vehicles.view",
  "vehicles.create",
  "vehicles.update",
  "vehicles.delete",
];

const DEFAULT_SEARCH_PARAMS = `modelId=${MODEL_ID}&modelName=Vios&makeId=${MAKE_ID}&makeName=Toyota`;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function listResponse(
  items: AdminGenerationSummary[] = [GEN_CURRENT, GEN_OLD],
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
        <GenerationsPage />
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

describe("GenerationsPage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    capturedSetAuth = null;
    searchParamsState.value = DEFAULT_SEARCH_PARAMS;
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockList() {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/generations")) {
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
      if (url.includes("/api/v1/admin/vehicles/generations")) {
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
        (url as string).includes("/api/v1/admin/vehicles/generations"),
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
      expect(screen.getAllByTestId("generation-row")).toHaveLength(2),
    );
  }

  // Open the create form and fill it with a distinctive draft (all five
  // fields, year values as typed strings). Returns the dialog element.
  async function openCreateAndFillDraft(
    user: ReturnType<typeof userEvent.setup>,
  ) {
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Tên thế hệ"),
      "Thế hệ thứ 12",
    );
    await user.type(within(dialog).getByLabelText("Slug"), "the-he-thu-12");
    await user.type(within(dialog).getByLabelText("Năm bắt đầu"), "2024");
    await user.type(within(dialog).getByLabelText("Năm kết thúc"), "2028");
    await user.selectOptions(
      within(dialog).getByLabelText("Hiển thị"),
      "false",
    );
    return dialog;
  }

  // Open the edit form for the first row and change all five fields to
  // the edited draft. Returns the dialog element.
  async function openEditAndChangeDraft(
    user: ReturnType<typeof userEvent.setup>,
  ) {
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên thế hệ");
    await user.clear(nameInput);
    await user.type(nameInput, "Thế hệ thứ 11 mới");
    const slugInput = within(dialog).getByLabelText("Slug");
    await user.clear(slugInput);
    await user.type(slugInput, "the-he-thu-11-moi");
    const yearFromInput = within(dialog).getByLabelText("Năm bắt đầu");
    await user.clear(yearFromInput);
    await user.type(yearFromInput, "2021");
    await user.type(within(dialog).getByLabelText("Năm kết thúc"), "2025");
    await user.selectOptions(
      within(dialog).getByLabelText("Hiển thị"),
      "false",
    );
    return dialog;
  }

  // The open form shows exactly the given draft values (all five fields).
  function expectDraftInDialog(
    dialog: HTMLElement,
    expected: {
      name: string;
      slug: string;
      yearFrom: string;
      yearTo: string;
      isVisible: string;
    },
  ) {
    expect(
      (within(dialog).getByLabelText("Tên thế hệ") as HTMLInputElement).value,
    ).toBe(expected.name);
    expect(
      (within(dialog).getByLabelText("Slug") as HTMLInputElement).value,
    ).toBe(expected.slug);
    expect(
      (within(dialog).getByLabelText("Năm bắt đầu") as HTMLInputElement).value,
    ).toBe(expected.yearFrom);
    expect(
      (within(dialog).getByLabelText("Năm kết thúc") as HTMLInputElement).value,
    ).toBe(expected.yearTo);
    expect(
      (within(dialog).getByLabelText("Hiển thị") as HTMLSelectElement).value,
    ).toBe(expected.isVisible);
  }

  async function waitForList() {
    await waitFor(() =>
      expect(screen.getAllByTestId("generation-row")).toHaveLength(2),
    );
  }

  it("without modelId shows guidance with a back link and never calls the API", async () => {
    searchParamsState.value = `makeId=${MAKE_ID}&makeName=Toyota`;
    renderPage();
    expect(
      await screen.findByText("Chọn một dòng xe để xem danh sách thế hệ."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Quay lại danh sách dòng xe" }),
    ).toHaveAttribute(
      "href",
      `/vehicles/models?makeId=${MAKE_ID}&makeName=Toyota`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without modelId and without make hints the back link goes to /vehicles", async () => {
    searchParamsState.value = "";
    renderPage();
    expect(
      await screen.findByText("Chọn một dòng xe để xem danh sách thế hệ."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Quay lại danh sách dòng xe" }),
    ).toHaveAttribute("href", "/vehicles");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without a token shows the login card and never calls the API", async () => {
    renderPage(ALL_PERMS, null);
    expect(
      await screen.findByText("Vui lòng đăng nhập để quản lý thế hệ."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without vehicles.view shows the forbidden card and never calls the API", async () => {
    renderPage([]);
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      ),
    ).toBeInTheDocument();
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
        "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      ),
    ).toBeInTheDocument();
  });

  it("renders the list with years, badges and the footer", async () => {
    mockList();
    renderPage();
    await waitForList();
    expect(screen.getAllByText("Thế hệ thứ 11").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2020 – nay").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2015 – 2019").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(screen.getByText("Hiển thị 1–2 trong 2 thế hệ")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(`modelId=${MODEL_ID}`),
      expect.anything(),
    );
  });

  it("breadcrumb shows the model name hint with links back to makes and models", async () => {
    mockList();
    renderPage();
    await waitForList();
    expect(screen.getByRole("link", { name: "Hãng xe" })).toHaveAttribute(
      "href",
      "/vehicles",
    );
    expect(screen.getByRole("link", { name: "Dòng xe" })).toHaveAttribute(
      "href",
      `/vehicles/models?makeId=${MAKE_ID}&makeName=Toyota`,
    );
    expect(screen.getAllByText("Vios").length).toBeGreaterThan(0);
  });

  it("breadcrumb without a model name hint shows the shortened UUID", async () => {
    searchParamsState.value = `modelId=${MODEL_ID}&makeId=${MAKE_ID}`;
    mockList();
    renderPage();
    await waitForList();
    expect(screen.getAllByText("11111111…").length).toBeGreaterThan(0);
    expect(screen.queryByText("Vios")).not.toBeInTheDocument();
  });

  it("empty list with no filter shows 'Chưa có thế hệ nào.'", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/generations")) {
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
    expect(await screen.findByText("Chưa có thế hệ nào.")).toBeInTheDocument();
  });

  it("empty list with a filter shows the filter-no-match message", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/generations")) {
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
    expect(await screen.findByText("Chưa có thế hệ nào.")).toBeInTheDocument();
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("generation-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên thế hệ"),
      "Không có",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    expect(
      await screen.findByText("Không có kết quả phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
  });

  it("applying the isVisible filter sends it to the API and resets to page 1", async () => {
    mockList();
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("generation-filters");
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
    await waitForList();
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("generation-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên thế hệ"),
      "  Thế hệ thứ 11  ",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("q=Th%E1%BA%BF+h%E1%BB%87+th%E1%BB%A9+11"),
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
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return listResponse([GEN_NEW]);
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    expect(screen.getByTestId("generation-skeleton")).toBeInTheDocument();
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("generation-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên thế hệ"),
      "Thế hệ thứ 12",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    // The newer request resolves with the new generation only.
    await waitFor(() =>
      expect(screen.getAllByTestId("generation-row")).toHaveLength(1),
    );
    expect(screen.getAllByText("Thế hệ thứ 12").length).toBeGreaterThan(0);
    // Now the stale first request resolves with the unfiltered list.
    resolveFirst(listResponse());
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The stale data must not overwrite the newer result.
    expect(screen.getAllByTestId("generation-row")).toHaveLength(1);
    expect(screen.queryAllByText("Thế hệ thứ 11")).toHaveLength(0);
  });

  it("create flow posts the new generation and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith("/api/v1/vehicles/generations") &&
        init?.method === "POST"
      ) {
        return jsonResponse({ data: GEN_NEW }, 201);
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Tên thế hệ"),
      "Thế hệ thứ 12",
    );
    await user.type(within(dialog).getByLabelText("Năm bắt đầu"), "2024");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3002/api/v1/vehicles/generations",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        (url as string).endsWith("/api/v1/vehicles/generations") &&
        (init as RequestInit | undefined)?.method === "POST",
    );
    const body = JSON.parse(String(postCall?.[1]?.body));
    expect(body).toMatchObject({
      modelId: MODEL_ID,
      name: "Thế hệ thứ 12",
      yearFrom: 2024,
      yearTo: null,
    });
    expect(
      await screen.findByText("Đã tạo thế hệ “Thế hệ thứ 12”."),
    ).toBeInTheDocument();
  });

  it("edit flow patches by UUID and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) &&
        init?.method === "PATCH"
      ) {
        return jsonResponse(
          { data: { ...GEN_CURRENT, name: "Thế hệ thứ 11 mới" } },
          200,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên thế hệ");
    await user.clear(nameInput);
    await user.type(nameInput, "Thế hệ thứ 11 mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    expect(
      await screen.findByText("Đã lưu thế hệ “Thế hệ thứ 11 mới”."),
    ).toBeInTheDocument();
  });

  it("delete flow removes the generation and shows a success toast", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return deleted ? listResponse([GEN_OLD]) : listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa thế hệ" }),
    );
    expect(
      await screen.findByText("Đã xóa thế hệ “Thế hệ thứ 11”."),
    ).toBeInTheDocument();
  });

  it("delete blocked by 409 keeps the dialog open with the API message", async () => {
    const blocked = "Thế hệ còn 2 phiên bản và 1 cấu hình xe.";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/generations/") &&
        init?.method === "DELETE"
      ) {
        return jsonResponse(
          {
            statusCode: 409,
            message: blocked,
            error: "VEHICLE_HAS_CHILDREN",
            details: [
              {
                field: "variants",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Thế hệ còn 2 phiên bản.",
              },
              {
                field: "applications",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Thế hệ còn 1 cấu hình xe.",
              },
            ],
          },
          409,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa thế hệ" }),
    );
    expect(await within(dialog).findByText(blocked)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3002/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(screen.getAllByTestId("generation-row")).toHaveLength(2);
  });

  it("deleting the last item of a page steps back one page", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/generations/") &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        const page = new URL(url).searchParams.get("page");
        if (page === "2" && !deleted) {
          return listResponse([GEN_NEW], {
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
        return listResponse([GEN_CURRENT, GEN_OLD], {
          page: 1,
          limit: 20,
          total: 21,
          totalPages: 2,
        });
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() =>
      expect(screen.getAllByTestId("generation-row")).toHaveLength(1),
    );
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa thế hệ" }),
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
      expect(screen.getAllByTestId("generation-row")).toHaveLength(2),
    );
  });

  it("toggle hides a visible generation and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) &&
        init?.method === "PATCH"
      ) {
        return jsonResponse(
          { data: { ...GEN_CURRENT, isVisible: false } },
          200,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn thế hệ Thế hệ thứ 11" })[0],
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3002/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        expect.objectContaining({ method: "PATCH" }),
      ),
    );
    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        (url as string).includes("/api/v1/vehicles/generations/") &&
        (init as RequestInit | undefined)?.method === "PATCH",
    );
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      isVisible: false,
    });
    expect(
      await screen.findByText("Đã ẩn thế hệ “Thế hệ thứ 11”."),
    ).toBeInTheDocument();
  });

  it("toggle 401 switches the page to the login card and keeps the list", async () => {
    mockWriteError(
      (url, init) =>
        url.includes("/api/v1/vehicles/generations/") &&
        init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn thế hệ Thế hệ thứ 11" })[0],
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/",
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã ẩn thế hệ “Thế hệ thứ 11”.",
    );
  });

  it("toggle 403 switches the page to the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.includes("/api/v1/vehicles/generations/") &&
        init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn thế hệ Thế hệ thứ 11" })[0],
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/",
      "PATCH",
      "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      "Đã ẩn thế hệ “Thế hệ thứ 11”.",
    );
  });

  it("toggle failure other than 401/403 shows a row-level error and keeps the list", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/generations/") &&
        init?.method === "PATCH"
      ) {
        return jsonResponse(
          {
            statusCode: 500,
            message: "Lỗi máy chủ.",
            error: "INTERNAL_ERROR",
          },
          500,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn thế hệ Thế hệ thứ 11" })[0],
    );
    // Desktop row + mobile card each show the row-level error.
    expect((await screen.findAllByText("Lỗi máy chủ.")).length).toBe(2);
    expect(screen.getAllByTestId("generation-row")).toHaveLength(2);
    expect(
      screen.queryByText("Phiên đăng nhập đã hết hạn."),
    ).not.toBeInTheDocument();
  });

  it("submit 401 closes the form modal and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/generations") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Tên thế hệ"),
      "Thế hệ thứ 12",
    );
    await user.type(within(dialog).getByLabelText("Năm bắt đầu"), "2024");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo thế hệ “Thế hệ thứ 12”.",
    );
  });

  it("submit 403 on create closes the form modal and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/generations") && init?.method === "POST",
      403,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    const dialog = screen.getByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("Tên thế hệ"),
      "Thế hệ thứ 12",
    );
    await user.type(within(dialog).getByLabelText("Năm bắt đầu"), "2024");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations",
      "POST",
      "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      "Đã tạo thế hệ “Thế hệ thứ 12”.",
    );
  });

  it("submit 401 on edit closes the form modal and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) && init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên thế hệ");
    await user.clear(nameInput);
    await user.type(nameInput, "Thế hệ thứ 11 mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu thế hệ “Thế hệ thứ 11 mới”.",
    );
  });

  it("submit 403 on edit closes the form modal and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) && init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên thế hệ");
    await user.clear(nameInput);
    await user.type(nameInput, "Thế hệ thứ 11 mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "PATCH",
      "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      "Đã lưu thế hệ “Thế hệ thứ 11 mới”.",
    );
  });

  it("delete 401 closes the delete dialog and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) && init?.method === "DELETE",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "DELETE",
      "Phiên đăng nhập đã hết hạn.",
      "Đã xóa thế hệ “Thế hệ thứ 11”.",
    );
  });

  it("delete 403 closes the delete dialog and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) && init?.method === "DELETE",
      403,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "DELETE",
      "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      "Đã xóa thế hệ “Thế hệ thứ 11”.",
    );
  });

  // Rev 05 — draft preservation (FIX-01…FIX-05): a write failing with
  // 401/403 closes the modal/dialog AND keeps the draft in page state;
  // reopening the matching form restores it exactly.

  it("create 401 restores the full draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/generations") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo thế hệ “Thế hệ thứ 12”.",
    );
    await reauthenticate();
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Thế hệ thứ 12",
      slug: "the-he-thu-12",
      yearFrom: "2024",
      yearTo: "2028",
      isVisible: "false",
    });
  });

  it("create 403 restores the full draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/generations") && init?.method === "POST",
      403,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations",
      "POST",
      "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      "Đã tạo thế hệ “Thế hệ thứ 12”.",
    );
    await reauthenticate();
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Thế hệ thứ 12",
      slug: "the-he-thu-12",
      yearFrom: "2024",
      yearTo: "2028",
      isVisible: "false",
    });
  });

  it("edit 401 restores the edited draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) && init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu thế hệ “Thế hệ thứ 11 mới”.",
    );
    await reauthenticate();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Thế hệ thứ 11 mới",
      slug: "the-he-thu-11-moi",
      yearFrom: "2021",
      yearTo: "2025",
      isVisible: "false",
    });
  });

  it("edit 403 restores the edited draft when the form reopens", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) && init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "PATCH",
      "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      "Đã lưu thế hệ “Thế hệ thứ 11 mới”.",
    );
    await reauthenticate();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Thế hệ thứ 11 mới",
      slug: "the-he-thu-11-moi",
      yearFrom: "2021",
      yearTo: "2025",
      isVisible: "false",
    });
  });

  it("create success clears the pending draft", async () => {
    // First POST fails with 401 (draft saved), the retry succeeds.
    let postAttempts = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith("/api/v1/vehicles/generations") &&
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
        return jsonResponse({ data: GEN_NEW }, 201);
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo thế hệ “Thế hệ thứ 12”.",
    );
    await reauthenticate();
    // Reopen: the draft is restored...
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    const reopened = screen.getByRole("dialog");
    expectDraftInDialog(reopened, {
      name: "Thế hệ thứ 12",
      slug: "the-he-thu-12",
      yearFrom: "2024",
      yearTo: "2028",
      isVisible: "false",
    });
    // ...and submitting it now succeeds, clearing the pending draft.
    await user.click(
      within(reopened).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Đã tạo thế hệ “Thế hệ thứ 12”."),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Reopening create again must be empty — no draft left.
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "",
      slug: "",
      yearFrom: "",
      yearTo: "",
      isVisible: "true",
    });
  });

  it("edit success clears the pending draft", async () => {
    // First PATCH fails with 401 (draft saved), the retry succeeds.
    let patchAttempts = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) &&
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
            ...GEN_CURRENT,
            name: "Thế hệ thứ 11 mới",
            slug: "the-he-thu-11-moi",
            yearFrom: 2021,
            yearTo: 2025,
            isVisible: false,
          },
        });
      }
      if (url.includes("/api/v1/admin/vehicles/generations")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const dialog = await openEditAndChangeDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu thế hệ “Thế hệ thứ 11 mới”.",
    );
    await reauthenticate();
    // Reopen: the draft is restored...
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const reopened = screen.getByRole("dialog");
    expectDraftInDialog(reopened, {
      name: "Thế hệ thứ 11 mới",
      slug: "the-he-thu-11-moi",
      yearFrom: "2021",
      yearTo: "2025",
      isVisible: "false",
    });
    // ...and submitting it now succeeds, clearing the pending draft.
    await user.click(
      within(reopened).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Đã lưu thế hệ “Thế hệ thứ 11 mới”."),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Reopening edit shows the saved data (the list mock still returns
    // the original generation) — the edited draft must NOT come back.
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Thế hệ thứ 11",
      slug: "the-he-thu-11",
      yearFrom: "2020",
      yearTo: "",
      isVisible: "true",
    });
  });

  it("delete 401 does not remove the generation from the list", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) && init?.method === "DELETE",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "DELETE",
      "Phiên đăng nhập đã hết hạn.",
      "Đã xóa thế hệ “Thế hệ thứ 11”.",
    );
    // The generation is still there: re-authenticate and the list shows it again.
    await reauthenticate();
    expect(screen.getAllByText("Thế hệ thứ 11").length).toBeGreaterThan(0);
  });

  it("delete 403 does not remove the generation from the list", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith(
          "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        ) && init?.method === "DELETE",
      403,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "DELETE",
      "Tài khoản của bạn không có quyền xem danh sách thế hệ.",
      "Đã xóa thế hệ “Thế hệ thứ 11”.",
    );
    // The generation is still there: re-authenticate and the list shows it again.
    await reauthenticate();
    expect(screen.getAllByText("Thế hệ thứ 11").length).toBeGreaterThan(0);
  });

  it("opening a different form does not consume the pending create draft", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/generations") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo thế hệ “Thế hệ thứ 12”.",
    );
    await reauthenticate();
    // Open EDIT on the first row: the create draft must NOT be restored here.
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const editDialog = screen.getByRole("dialog");
    expectDraftInDialog(editDialog, {
      name: "Thế hệ thứ 11",
      slug: "the-he-thu-11",
      yearFrom: "2020",
      yearTo: "",
      isVisible: "true",
    });
    // Cancel the edit: the create draft must survive.
    await user.click(within(editDialog).getByRole("button", { name: "Hủy" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // Open create: the draft is still there.
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Thế hệ thứ 12",
      slug: "the-he-thu-12",
      yearFrom: "2024",
      yearTo: "2028",
      isVisible: "false",
    });
  });

  it("the restored draft is consumed exactly once", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/generations") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitForList();
    const user = userEvent.setup();
    const dialog = await openCreateAndFillDraft(user);
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo thế hệ" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/generations",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo thế hệ “Thế hệ thứ 12”.",
    );
    await reauthenticate();
    // First reopen restores the draft...
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "Thế hệ thứ 12",
      slug: "the-he-thu-12",
      yearFrom: "2024",
      yearTo: "2028",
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
    await user.click(screen.getByRole("button", { name: "Tạo thế hệ" }));
    expectDraftInDialog(screen.getByRole("dialog"), {
      name: "",
      slug: "",
      yearFrom: "",
      yearTo: "",
      isVisible: "true",
    });
  });

  it("every row links to its variants with generationId and the parent hints", async () => {
    mockList();
    renderPage();
    await waitForList();
    const links = screen.getAllByTestId("generation-variants-link");
    // Desktop table + mobile card each render the link once per row.
    expect(links).toHaveLength(4);
    expect(links[0]).toHaveAttribute(
      "href",
      "/vehicles/variants?generationId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" +
        "&generationName=Th%E1%BA%BF%20h%E1%BB%87%20th%E1%BB%A9%2011" +
        `&modelId=${MODEL_ID}&modelName=Vios` +
        `&makeId=${MAKE_ID}&makeName=Toyota`,
    );
  });
});
