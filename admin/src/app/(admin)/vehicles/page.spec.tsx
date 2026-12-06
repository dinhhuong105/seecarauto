import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import { AdminAuthProvider } from "../../../lib/token-provider";
import MakesPage from "./page";
import type { AdminMakeSummary } from "../../../lib/vehicles-api";

// M04-01 Step 2 — makes page states (M4-10). fetch is stubbed; auth
// comes from AdminAuthProvider initialAuth. The 409 delete path: page
// handleDelete rethrows, so the dialog keeps showing the API message
// itself (with the per-type counts). A stale list response must never
// overwrite a newer result (requestId guard, §4 Rev 04).

const TOYOTA: AdminMakeSummary = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  name: "Toyota",
  slug: "toyota",
  logoUrl: "https://cdn.example.com/toyota.png",
  isVisible: true,
};

const HIDDEN: AdminMakeSummary = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  name: "Hãng ẩn",
  slug: "hang-an",
  logoUrl: null,
  isVisible: false,
};

const HONDA: AdminMakeSummary = {
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  name: "Honda",
  slug: "honda",
  logoUrl: null,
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
  items: AdminMakeSummary[] = [TOYOTA, HIDDEN],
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
        <MakesPage />
      </AdminAuthProvider>
    </ToastProvider>,
  );
}

describe("MakesPage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockList() {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/api/v1/admin/vehicles/makes")) {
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
      if (url.includes("/api/v1/admin/vehicles/makes")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
  }

  // Shared §5.3 assertions after a write fails with 401/403: the denied
  // state is shown, the modal/dialog is gone (not merely hidden), no
  // success toast appears, the write was attempted exactly once (no
  // auto-retry), and the list was never reloaded. The draft is NOT
  // preserved — the modal/dialog closes per §5.3, so the draft goes
  // with it; what is asserted instead is that the failed write produced
  // no success outcome (no toast, no list reload).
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
        (url as string).includes("/api/v1/admin/vehicles/makes"),
      ),
    ).toHaveLength(1);
  }

  it("without a token shows the login card and never calls the API", async () => {
    renderPage(ALL_PERMS, null);
    expect(
      await screen.findByText("Vui lòng đăng nhập để quản lý hãng xe."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("without vehicles.view shows the forbidden card and never calls the API", async () => {
    renderPage([]);
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách hãng xe.",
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
        "Tài khoản của bạn không có quyền xem danh sách hãng xe.",
      ),
    ).toBeInTheDocument();
  });

  it("renders the list with logo, badges and the footer (no description)", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    expect(screen.getAllByText("Toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByAltText("Logo Toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(screen.queryByText("Mô tả")).not.toBeInTheDocument();
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 hãng xe"),
    ).toBeInTheDocument();
  });

  it("applying the isVisible filter sends it to the API and resets to page 1", async () => {
    mockList();
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("make-filters");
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
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("make-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên hãng xe"),
      "  Toyota  ",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("q=Toyota"),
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
      if (url.includes("/api/v1/admin/vehicles/makes")) {
        return listResponse([HONDA]);
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    expect(screen.getByTestId("make-skeleton")).toBeInTheDocument();
    const user = userEvent.setup();
    const filterForm = screen.getByTestId("make-filters");
    await user.type(
      within(filterForm).getByLabelText("Tìm theo tên hãng xe"),
      "Honda",
    );
    await user.click(
      within(filterForm).getByRole("button", { name: "Áp dụng" }),
    );
    // The newer request resolves with Honda only.
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(1),
    );
    expect(screen.getAllByText("Honda").length).toBeGreaterThan(0);
    // Now the stale first request resolves with the unfiltered list.
    resolveFirst(listResponse());
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The stale data must not overwrite the newer result.
    expect(screen.getAllByTestId("make-row")).toHaveLength(1);
    expect(screen.queryAllByText("Toyota")).toHaveLength(0);
  });

  it("create flow posts the new make and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/v1/vehicles/makes") && init?.method === "POST") {
        return jsonResponse({ data: HONDA }, 201);
      }
      if (url.includes("/api/v1/admin/vehicles/makes")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên hãng xe"), "Honda");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo hãng xe" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "http://localhost:3002/api/v1/vehicles/makes",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    expect(
      await screen.findByText("Đã tạo hãng xe “Honda”."),
    ).toBeInTheDocument();
  });

  it("edit flow patches by slug and shows a success toast", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith("/api/v1/vehicles/makes/toyota") &&
        init?.method === "PATCH"
      ) {
        return jsonResponse({ data: { ...TOYOTA, name: "Toyota mới" } }, 200);
      }
      if (url.includes("/api/v1/admin/vehicles/makes")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên hãng xe");
    await user.clear(nameInput);
    await user.type(nameInput, "Toyota mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    expect(
      await screen.findByText("Đã lưu hãng xe “Toyota mới”."),
    ).toBeInTheDocument();
  });

  it("delete flow removes the make and shows a success toast", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.endsWith("/api/v1/vehicles/makes/toyota") &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/vehicles/makes")) {
        return deleted ? listResponse([HIDDEN]) : listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa hãng xe" }),
    );
    expect(
      await screen.findByText("Đã xóa hãng xe “Toyota”."),
    ).toBeInTheDocument();
  });

  it("delete blocked by 409 keeps the dialog open with the API message", async () => {
    const blocked = "Hãng xe còn 3 dòng xe, 2 cấu hình xe và 1 mã OEM.";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/makes/") &&
        init?.method === "DELETE"
      ) {
        return jsonResponse(
          {
            statusCode: 409,
            message: blocked,
            error: "VEHICLE_HAS_CHILDREN",
            details: [
              {
                field: "models",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Hãng xe còn 3 dòng xe.",
              },
              {
                field: "applications",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Hãng xe còn 2 cấu hình xe.",
              },
              {
                field: "oemIdentifiers",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Hãng xe còn 1 mã OEM.",
              },
            ],
          },
          409,
        );
      }
      if (url.includes("/api/v1/admin/vehicles/makes")) {
        return listResponse();
      }
      return jsonResponse({}, 404);
    });
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa hãng xe" }),
    );
    expect(await within(dialog).findByText(blocked)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:3002/api/v1/vehicles/makes/toyota",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(screen.getAllByTestId("make-row")).toHaveLength(2);
  });

  it("deleting the last item of a page steps back one page", async () => {
    let deleted = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (
        url.includes("/api/v1/vehicles/makes/") &&
        init?.method === "DELETE"
      ) {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/api/v1/admin/vehicles/makes")) {
        const page = new URL(url).searchParams.get("page");
        if (page === "2" && !deleted) {
          return listResponse([HONDA], {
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
        return listResponse([TOYOTA, HIDDEN], {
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
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(1),
    );
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa hãng xe" }),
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
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
  });

  it("submit 401 closes the form modal and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/makes") && init?.method === "POST",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên hãng xe"), "Honda");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo hãng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/makes",
      "POST",
      "Phiên đăng nhập đã hết hạn.",
      "Đã tạo hãng xe “Honda”.",
    );
  });

  it("submit 403 on create closes the form modal and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/makes") && init?.method === "POST",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Tạo hãng xe" }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText("Tên hãng xe"), "Honda");
    await user.click(
      within(dialog).getByRole("button", { name: "Tạo hãng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/makes",
      "POST",
      "Tài khoản của bạn không có quyền xem danh sách hãng xe.",
      "Đã tạo hãng xe “Honda”.",
    );
  });

  it("submit 401 on edit closes the form modal and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/makes/toyota") &&
        init?.method === "PATCH",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên hãng xe");
    await user.clear(nameInput);
    await user.type(nameInput, "Toyota mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/makes/toyota",
      "PATCH",
      "Phiên đăng nhập đã hết hạn.",
      "Đã lưu hãng xe “Toyota mới”.",
    );
  });

  it("submit 403 on edit closes the form modal and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/makes/toyota") &&
        init?.method === "PATCH",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText("Tên hãng xe");
    await user.clear(nameInput);
    await user.type(nameInput, "Toyota mới");
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/makes/toyota",
      "PATCH",
      "Tài khoản của bạn không có quyền xem danh sách hãng xe.",
      "Đã lưu hãng xe “Toyota mới”.",
    );
  });

  it("delete 401 closes the delete dialog and shows the login card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/makes/toyota") &&
        init?.method === "DELETE",
      401,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa hãng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/makes/toyota",
      "DELETE",
      "Phiên đăng nhập đã hết hạn.",
      "Đã xóa hãng xe “Toyota”.",
    );
  });

  it("delete 403 closes the delete dialog and shows the forbidden card", async () => {
    mockWriteError(
      (url, init) =>
        url.endsWith("/api/v1/vehicles/makes/toyota") &&
        init?.method === "DELETE",
      403,
    );
    renderPage();
    await waitFor(() =>
      expect(screen.getAllByTestId("make-row")).toHaveLength(2),
    );
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa hãng xe" }),
    );
    await expectWriteAuthFailure(
      "/api/v1/vehicles/makes/toyota",
      "DELETE",
      "Tài khoản của bạn không có quyền xem danh sách hãng xe.",
      "Đã xóa hãng xe “Toyota”.",
    );
  });
});
