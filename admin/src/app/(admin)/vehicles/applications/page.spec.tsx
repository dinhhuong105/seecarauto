import { useEffect } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@seecarauto/ui";
import {
  AdminAuthProvider,
  useAdminAuth,
} from "../../../../lib/token-provider";
import ApplicationsPage from "./page";
import type {
  AdminApplicationDetail,
  AdminApplicationSummary,
} from "../../../../lib/vehicles-api";

// M04-04 Step 4 — applications page states. fetch is stubbed; auth
// from AdminAuthProvider initialAuth (variants page spec pattern).
// Covers: no-token/no-view never call the API, permission combos,
// cascade filter + year validation, pagination, create Fitment/
// General payloads, mutation-success + reload-failure as two states
// (create/edit/delete), delete 409 in dialog, 401/403 on write with
// one-shot draft restore, detail counts only on "Xem".

const MAKE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MODEL_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GEN_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const VAR_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const FITMENT: AdminApplicationSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  makeId: MAKE_ID,
  makeName: "Toyota",
  makeSlug: "toyota",
  modelId: MODEL_ID,
  modelName: "Vios",
  modelSlug: "vios",
  generationId: GEN_ID,
  generationName: "Thế hệ 2023",
  variantId: VAR_ID,
  variantName: "1.5L CVT",
  year: 2023,
  createdAt: "2026-12-12T01:00:00.000Z",
  updatedAt: "2026-12-12T02:00:00.000Z",
};

const GENERAL: AdminApplicationSummary = {
  ...FITMENT,
  id: "22222222-2222-4222-8222-222222222222",
  generationId: null,
  generationName: null,
  variantId: null,
  variantName: null,
  year: null,
};

const DETAIL: AdminApplicationDetail = {
  ...FITMENT,
  fitmentCount: 0,
  fitmentChangeLogCount: 0,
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

function listBody<T>(data: T[], total = data.length, page = 1) {
  return {
    data,
    meta: { page, limit: 20, total, totalPages: Math.ceil(total / 20) },
  };
}

type SetAuthFn = (auth: { token: string; permissions: string[] }) => void;
let capturedSetAuth: SetAuthFn | null = null;

function CaptureAuth() {
  const { setAuth } = useAdminAuth();
  useEffect(() => {
    capturedSetAuth = setAuth;
  }, [setAuth]);
  return null;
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
        <ApplicationsPage />
      </AdminAuthProvider>
    </ToastProvider>,
  );
}

describe("ApplicationsPage", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    capturedSetAuth = null;
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function optionsResponse(url: string): Response | null {
    if (url.includes("/api/v1/admin/vehicles/makes"))
      return jsonResponse(
        listBody([
          {
            id: MAKE_ID,
            name: "Toyota",
            slug: "toyota",
            logoUrl: null,
            isVisible: true,
          },
        ]),
      );
    if (url.includes("/api/v1/admin/vehicles/models"))
      return jsonResponse(
        listBody([
          {
            id: MODEL_ID,
            makeId: MAKE_ID,
            name: "Vios",
            slug: "vios",
            isVisible: true,
          },
        ]),
      );
    if (url.includes("/api/v1/admin/vehicles/generations"))
      return jsonResponse(
        listBody([
          {
            id: GEN_ID,
            modelId: MODEL_ID,
            name: "Thế hệ 2023",
            slug: "the-he-2023",
            yearFrom: 2023,
            yearTo: null,
            isVisible: true,
          },
        ]),
      );
    if (url.includes("/api/v1/admin/vehicles/variants"))
      return jsonResponse(
        listBody([
          {
            id: VAR_ID,
            generationId: GEN_ID,
            name: "1.5L CVT",
            slug: "15l-cvt",
            note: null,
            isVisible: true,
          },
        ]),
      );
    return null;
  }

  function mockStandard(
    overrides: (
      url: string,
      init?: RequestInit,
    ) => Response | null | Promise<Response | null> = () => null,
  ) {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const overridden = await overrides(url, init);
      if (overridden) return overridden;
      const options = optionsResponse(url);
      if (options) return options;
      if (url.includes("/api/v1/admin/vehicles/applications"))
        return jsonResponse(listBody([FITMENT, GENERAL]));
      if (
        url.includes(`/api/v1/vehicles/applications/${FITMENT.id}`) &&
        (!init?.method || init.method === "GET")
      )
        return jsonResponse({ data: DETAIL });
      return jsonResponse({}, 404);
    });
  }

  function callsTo(part: string, method?: string) {
    return fetchMock.mock.calls.filter(
      ([url, init]) =>
        String(url).includes(part) &&
        (method === undefined || (init?.method ?? "GET") === method),
    );
  }

  it("no token -> login card, zero API calls", () => {
    mockStandard();
    renderPage(ALL_PERMS, null);
    expect(
      screen.getByText("Vui lòng đăng nhập để quản lý cấu hình xe."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no vehicles.view -> forbidden card, zero API calls", () => {
    mockStandard();
    renderPage(["vehicles.create"]);
    expect(
      screen.getByText(
        "Tài khoản của bạn không có quyền xem danh sách cấu hình xe.",
      ),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists applications with Chung badge; detail not called per row", async () => {
    mockStandard();
    renderPage();
    const table = await screen.findByTestId("application-table");
    expect(within(table).getByText("Chung")).toBeInTheDocument();
    expect(within(table).getByText("2023")).toBeInTheDocument();
    expect(callsTo("/api/v1/vehicles/applications/", "GET")).toHaveLength(0);
    expect(
      callsTo("/api/v1/admin/vehicles/applications", "GET").length,
    ).toBeGreaterThanOrEqual(1);
  });

  it("view-only: Xem visible, create/edit/delete hidden", async () => {
    mockStandard();
    renderPage(["vehicles.view"]);
    await screen.findByTestId("application-table");
    expect(
      screen.queryByRole("button", { name: "Thêm cấu hình theo năm" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Thêm cấu hình chung" }),
    ).not.toBeInTheDocument();
    const table = screen.getByTestId("application-table");
    expect(within(table).getAllByRole("button", { name: "Xem" })).toHaveLength(
      2,
    );
    expect(
      within(table).queryByRole("button", { name: "Sửa" }),
    ).not.toBeInTheDocument();
    expect(
      within(table).queryByRole("button", { name: "Xóa" }),
    ).not.toBeInTheDocument();
  });

  it("view+create: create buttons visible, edit/delete hidden", async () => {
    mockStandard();
    renderPage(["vehicles.view", "vehicles.create"]);
    await screen.findByTestId("application-table");
    expect(
      screen.getByRole("button", { name: "Thêm cấu hình theo năm" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Thêm cấu hình chung" }),
    ).toBeInTheDocument();
    const table = screen.getByTestId("application-table");
    expect(
      within(table).queryByRole("button", { name: "Sửa" }),
    ).not.toBeInTheDocument();
    expect(
      within(table).queryByRole("button", { name: "Xóa" }),
    ).not.toBeInTheDocument();
  });

  it("filter cascade + year applies exact params; invalid year calls no API", async () => {
    const user = userEvent.setup();
    mockStandard();
    renderPage();
    await screen.findByTestId("application-table");
    const filters = screen.getByTestId("application-filters");
    const makeSelect = within(filters).getByLabelText("Hãng xe");
    await waitFor(() => expect(makeSelect).not.toBeDisabled());
    await user.selectOptions(makeSelect, MAKE_ID);
    await user.type(within(filters).getByLabelText("Năm"), "2023");
    const listCallsBefore = callsTo(
      "/api/v1/admin/vehicles/applications",
      "GET",
    ).length;
    await user.click(within(filters).getByRole("button", { name: "Áp dụng" }));
    await waitFor(() =>
      expect(
        callsTo("/api/v1/admin/vehicles/applications", "GET").length,
      ).toBeGreaterThan(listCallsBefore),
    );
    const lastUrl = String(
      callsTo("/api/v1/admin/vehicles/applications", "GET").at(-1)?.[0],
    );
    expect(lastUrl).toContain(`makeId=${MAKE_ID}`);
    expect(lastUrl).toContain("year=2023");
    expect(lastUrl).toContain("page=1");
    expect(lastUrl).toContain("limit=20");
    expect(lastUrl).not.toContain("q=");

    // Invalid filter year: inline error, no new list request.
    const yearInput = within(filters).getByLabelText("Năm");
    await user.clear(yearInput);
    await user.type(yearInput, "1800");
    const before = callsTo("/api/v1/admin/vehicles/applications", "GET").length;
    await user.click(within(filters).getByRole("button", { name: "Áp dụng" }));
    expect(
      await screen.findByText("Năm phải là số nguyên từ 1900 đến 2100."),
    ).toBeInTheDocument();
    expect(callsTo("/api/v1/admin/vehicles/applications", "GET")).toHaveLength(
      before,
    );
  });

  it("pagination keeps applied filters and moves page", async () => {
    const user = userEvent.setup();
    mockStandard((url) => {
      if (url.includes("/api/v1/admin/vehicles/applications")) {
        const page = Number(new URLSearchParams(url.split("?")[1]).get("page"));
        return jsonResponse(listBody([FITMENT], 45, page));
      }
      return null;
    });
    renderPage();
    await screen.findByTestId("application-table");
    expect(screen.getByText("Trang 1/3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() =>
      expect(screen.getByText("Trang 2/3")).toBeInTheDocument(),
    );
    const lastUrl = String(
      callsTo("/api/v1/admin/vehicles/applications", "GET").at(-1)?.[0],
    );
    expect(lastUrl).toContain("page=2");
    expect(lastUrl).toContain("limit=20");
  });

  it("create Fitment posts payload then reloads the list (no faked row)", async () => {
    const user = userEvent.setup();
    mockStandard((url, init) => {
      if (
        url.endsWith("/api/v1/vehicles/applications") &&
        init?.method === "POST"
      )
        return jsonResponse({ data: DETAIL }, 201);
      return null;
    });
    renderPage();
    await screen.findByTestId("application-table");
    const listBefore = callsTo(
      "/api/v1/admin/vehicles/applications",
      "GET",
    ).length;
    await user.click(
      screen.getByRole("button", { name: "Thêm cấu hình theo năm" }),
    );
    const dialog = await screen.findByRole("dialog");
    const makeSelect = within(dialog).getByLabelText("Hãng xe");
    await waitFor(() => expect(makeSelect).not.toBeDisabled());
    await user.selectOptions(makeSelect, MAKE_ID);
    await waitFor(() =>
      expect(
        within(dialog).getByRole("option", { name: "Vios" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(
      within(dialog).getByLabelText("Dòng xe"),
      MODEL_ID,
    );
    await user.type(within(dialog).getByLabelText("Năm"), "2023");
    await user.click(
      within(dialog).getByRole("button", { name: "Thêm cấu hình" }),
    );
    await waitFor(() =>
      expect(callsTo("/api/v1/vehicles/applications", "POST")).toHaveLength(1),
    );
    const body = JSON.parse(
      String(callsTo("/api/v1/vehicles/applications", "POST")[0][1]?.body),
    ) as Record<string, unknown>;
    expect(body).toEqual({ makeId: MAKE_ID, modelId: MODEL_ID, year: 2023 });
    await waitFor(() =>
      expect(
        callsTo("/api/v1/admin/vehicles/applications", "GET").length,
      ).toBeGreaterThan(listBefore),
    );
    expect(await screen.findByText(/Đã thêm cấu hình/)).toBeInTheDocument();
  });

  it("create General posts only makeId+modelId to the general endpoint", async () => {
    const user = userEvent.setup();
    mockStandard((url, init) => {
      if (
        url.endsWith("/api/v1/vehicles/applications/general") &&
        init?.method === "POST"
      )
        return jsonResponse(
          {
            data: {
              ...DETAIL,
              year: null,
              generationId: null,
              variantId: null,
            },
          },
          201,
        );
      return null;
    });
    renderPage();
    await screen.findByTestId("application-table");
    await user.click(
      screen.getByRole("button", { name: "Thêm cấu hình chung" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText("Năm")).not.toBeInTheDocument();
    const makeSelect = within(dialog).getByLabelText("Hãng xe");
    await waitFor(() => expect(makeSelect).not.toBeDisabled());
    await user.selectOptions(makeSelect, MAKE_ID);
    await waitFor(() =>
      expect(
        within(dialog).getByRole("option", { name: "Vios" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(
      within(dialog).getByLabelText("Dòng xe"),
      MODEL_ID,
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Thêm cấu hình" }),
    );
    await waitFor(() =>
      expect(
        callsTo("/api/v1/vehicles/applications/general", "POST"),
      ).toHaveLength(1),
    );
    const body = JSON.parse(
      String(
        callsTo("/api/v1/vehicles/applications/general", "POST")[0][1]?.body,
      ),
    ) as Record<string, unknown>;
    expect(body).toEqual({ makeId: MAKE_ID, modelId: MODEL_ID });
  });

  // Mutation succeeded + reload failed = two distinct states.
  async function mutationReloadFailure(kind: "create" | "edit" | "delete") {
    const user = userEvent.setup();
    let listShouldFail = false;
    mockStandard((url, init) => {
      if (url.includes("/api/v1/admin/vehicles/applications")) {
        if (listShouldFail)
          return jsonResponse(
            {
              statusCode: 503,
              message: "Máy chủ bận.",
              error: "SERVICE_UNAVAILABLE",
            },
            503,
          );
        return jsonResponse(listBody([FITMENT, GENERAL]));
      }
      if (
        url.endsWith("/api/v1/vehicles/applications") &&
        init?.method === "POST"
      ) {
        listShouldFail = true;
        return jsonResponse({ data: DETAIL }, 201);
      }
      if (
        url.includes(`/api/v1/vehicles/applications/${FITMENT.id}`) &&
        init?.method === "PATCH"
      ) {
        listShouldFail = true;
        return jsonResponse({ data: { ...DETAIL, year: 2024 } });
      }
      if (
        url.includes(`/api/v1/vehicles/applications/${FITMENT.id}`) &&
        init?.method === "DELETE"
      ) {
        listShouldFail = true;
        return new Response(null, { status: 204 });
      }
      return null;
    });
    renderPage();
    const table = await screen.findByTestId("application-table");

    if (kind === "create") {
      await user.click(
        screen.getByRole("button", { name: "Thêm cấu hình theo năm" }),
      );
      const dialog = await screen.findByRole("dialog");
      const makeSelect = within(dialog).getByLabelText("Hãng xe");
      await waitFor(() => expect(makeSelect).not.toBeDisabled());
      await user.selectOptions(makeSelect, MAKE_ID);
      await waitFor(() =>
        expect(
          within(dialog).getByRole("option", { name: "Vios" }),
        ).toBeInTheDocument(),
      );
      await user.selectOptions(
        within(dialog).getByLabelText("Dòng xe"),
        MODEL_ID,
      );
      await user.type(within(dialog).getByLabelText("Năm"), "2023");
      await user.click(
        within(dialog).getByRole("button", { name: "Thêm cấu hình" }),
      );
    } else if (kind === "edit") {
      await user.click(
        within(table).getAllByRole("button", { name: "Sửa" })[0],
      );
      const dialog = await screen.findByRole("dialog");
      const yearInput = within(dialog).getByLabelText("Năm");
      await user.clear(yearInput);
      await user.type(yearInput, "2024");
      await waitFor(() =>
        expect(
          within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
        ).not.toBeDisabled(),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
      );
    } else {
      await user.click(
        within(table).getAllByRole("button", { name: "Xóa" })[0],
      );
      const dialog = await screen.findByRole("dialog");
      await within(dialog).findByText("Số bản ghi liên kết fitment: 0");
      await user.click(
        within(dialog).getByRole("button", { name: "Xóa cấu hình" }),
      );
    }

    // Success is reported AND the reload failure is separate.
    expect(
      await screen.findByText(/nhưng chưa tải lại được danh sách/),
    ).toBeInTheDocument();
    const mutationCalls =
      kind === "create"
        ? callsTo("/api/v1/vehicles/applications", "POST")
        : kind === "edit"
          ? callsTo("/api/v1/vehicles/applications/", "PATCH")
          : callsTo("/api/v1/vehicles/applications/", "DELETE");
    expect(mutationCalls).toHaveLength(1);

    // Retry only re-GETs the list; the mutation is never resent.
    listShouldFail = false;
    await user.click(
      screen.getByRole("button", { name: "Thử tải lại danh sách" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByText(/nhưng chưa tải lại được danh sách/),
      ).not.toBeInTheDocument(),
    );
    const mutationCallsAfter =
      kind === "create"
        ? callsTo("/api/v1/vehicles/applications", "POST")
        : kind === "edit"
          ? callsTo("/api/v1/vehicles/applications/", "PATCH")
          : callsTo("/api/v1/vehicles/applications/", "DELETE");
    expect(mutationCallsAfter).toHaveLength(1);
  }

  it("create success + reload failure are two states; retry is GET-only", async () => {
    await mutationReloadFailure("create");
  });

  it("edit success + reload failure are two states; retry is GET-only", async () => {
    await mutationReloadFailure("edit");
  });

  it("delete success + reload failure are two states; retry is GET-only", async () => {
    await mutationReloadFailure("delete");
  });

  it("delete 409 keeps the dialog open with server counts", async () => {
    const user = userEvent.setup();
    mockStandard((url, init) => {
      if (
        url.includes(`/api/v1/vehicles/applications/${FITMENT.id}`) &&
        init?.method === "DELETE"
      )
        return jsonResponse(
          {
            statusCode: 409,
            message: "Không thể xóa cấu hình xe còn dữ liệu liên quan.",
            error: "VEHICLE_HAS_CHILDREN",
            details: [
              {
                field: "fitmentCount",
                code: "VEHICLE_HAS_CHILDREN",
                message: "Còn 2 bản ghi liên kết fitment.",
              },
            ],
          },
          409,
        );
      if (url.includes(`/api/v1/vehicles/applications/${FITMENT.id}`))
        return jsonResponse({
          data: { ...DETAIL, fitmentCount: 2, fitmentChangeLogCount: 0 },
        });
      return null;
    });
    renderPage();
    const table = await screen.findByTestId("application-table");
    await user.click(within(table).getAllByRole("button", { name: "Xóa" })[0]);
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("Số bản ghi liên kết fitment: 2");
    await user.click(
      within(dialog).getByRole("button", { name: "Xóa cấu hình" }),
    );
    expect(
      await within(dialog).findByText("Còn 2 bản ghi liên kết fitment."),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Xóa cấu hình" }),
    ).toBeInTheDocument();
  });

  it("detail counts load only when Xem is clicked", async () => {
    const user = userEvent.setup();
    mockStandard();
    renderPage();
    const table = await screen.findByTestId("application-table");
    expect(callsTo("/api/v1/vehicles/applications/", "GET")).toHaveLength(0);
    await user.click(within(table).getAllByRole("button", { name: "Xem" })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByText("Số bản ghi liên kết fitment"),
    ).toBeInTheDocument();
    expect(callsTo("/api/v1/vehicles/applications/", "GET")).toHaveLength(1);
  });

  it("401 on create -> login state, draft restored once after re-auth, no auto-submit", async () => {
    const user = userEvent.setup();
    let writeStatus = 401;
    mockStandard((url, init) => {
      if (
        url.endsWith("/api/v1/vehicles/applications") &&
        init?.method === "POST"
      ) {
        if (writeStatus === 401)
          return jsonResponse(
            {
              statusCode: 401,
              message: "Phiên đăng nhập đã hết hạn.",
              error: "UNAUTHENTICATED",
            },
            401,
          );
        return jsonResponse({ data: DETAIL }, 201);
      }
      return null;
    });
    renderPage();
    await screen.findByTestId("application-table");
    await user.click(
      screen.getByRole("button", { name: "Thêm cấu hình theo năm" }),
    );
    const dialog = await screen.findByRole("dialog");
    const makeSelect = within(dialog).getByLabelText("Hãng xe");
    await waitFor(() => expect(makeSelect).not.toBeDisabled());
    await user.selectOptions(makeSelect, MAKE_ID);
    await waitFor(() =>
      expect(
        within(dialog).getByRole("option", { name: "Vios" }),
      ).toBeInTheDocument(),
    );
    await user.selectOptions(
      within(dialog).getByLabelText("Dòng xe"),
      MODEL_ID,
    );
    await user.type(within(dialog).getByLabelText("Năm"), "2025");
    await user.click(
      within(dialog).getByRole("button", { name: "Thêm cấu hình" }),
    );

    expect(
      await screen.findByText("Phiên đăng nhập đã hết hạn."),
    ).toBeInTheDocument();
    expect(callsTo("/api/v1/vehicles/applications", "POST")).toHaveLength(1);
    expect(screen.queryByText(/Đã thêm cấu hình/)).not.toBeInTheDocument();

    // Re-authenticate without remount: page state (draft) survives.
    writeStatus = 201;
    capturedSetAuth?.({ token: "fresh-token", permissions: ALL_PERMS });
    await screen.findByTestId("application-table");
    await user.click(
      screen.getByRole("button", { name: "Thêm cấu hình theo năm" }),
    );
    const reopened = await screen.findByRole("dialog");
    expect(within(reopened).getByLabelText("Năm")).toHaveValue(2025);
    expect(within(reopened).getByLabelText("Hãng xe")).toHaveValue(MAKE_ID);
    // Restoring never auto-submits.
    expect(callsTo("/api/v1/vehicles/applications", "POST")).toHaveLength(1);
  });

  it("403 on write (permission revoked mid-session) -> forbidden state, one attempt", async () => {
    const user = userEvent.setup();
    mockStandard((url, init) => {
      if (
        url.includes(`/api/v1/vehicles/applications/${FITMENT.id}`) &&
        init?.method === "PATCH"
      )
        return jsonResponse(
          {
            statusCode: 403,
            message: "Bạn không có quyền thực hiện thao tác này.",
            error: "FORBIDDEN",
          },
          403,
        );
      return null;
    });
    renderPage();
    const table = await screen.findByTestId("application-table");
    await user.click(within(table).getAllByRole("button", { name: "Sửa" })[0]);
    const dialog = await screen.findByRole("dialog");
    const yearInput = within(dialog).getByLabelText("Năm");
    await user.clear(yearInput);
    await user.type(yearInput, "2024");
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
      ).not.toBeDisabled(),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Lưu thay đổi" }),
    );
    expect(
      await screen.findByText(
        "Tài khoản của bạn không có quyền xem danh sách cấu hình xe.",
      ),
    ).toBeInTheDocument();
    expect(callsTo("/api/v1/vehicles/applications/", "PATCH")).toHaveLength(1);
  });

  it("list 429 shows server message and locks retry with countdown", async () => {
    mockStandard((url) => {
      if (url.includes("/api/v1/admin/vehicles/applications"))
        return jsonResponse(
          {
            statusCode: 429,
            message: "Quá nhiều yêu cầu.",
            error: "RATE_LIMITED",
            retryAfter: 30,
          },
          429,
        );
      return null;
    });
    renderPage();
    expect(await screen.findByText("Quá nhiều yêu cầu.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Thử lại sau 30 giây/ }),
    ).toBeDisabled();
  });
});
