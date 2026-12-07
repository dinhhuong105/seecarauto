import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModelTable } from "./ModelTable";
import type { AdminModelSummary } from "../../lib/vehicles-api";

const MAKE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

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

const META = { page: 1, limit: 20, total: 2, totalPages: 1 };

function renderTable(
  overrides: Partial<Parameters<typeof ModelTable>[0]> = {},
) {
  const props = {
    models: [COROLLA, HIDDEN],
    meta: META,
    status: "ready" as const,
    errorMessage: null,
    retryAfterSeconds: null,
    onRetry: vi.fn(),
    page: 1,
    limit: 20,
    onPageChange: vi.fn(),
    onLimitChange: vi.fn(),
    canUpdate: true,
    canDelete: true,
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onToggleVisibility: vi.fn(),
    togglingId: null,
    toggleError: null,
    emptyMessage: "Chưa có dòng xe nào.",
    parentMakeId: MAKE_ID,
    parentMakeName: "Toyota",
    ...overrides,
  };
  return { ...render(<ModelTable {...props} />), props };
}

describe("ModelTable", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders desktop rows and mobile cards with name, slug and visibility badge", () => {
    renderTable();
    expect(screen.getAllByTestId("model-row")).toHaveLength(2);
    expect(screen.getAllByTestId("model-card")).toHaveLength(2);
    expect(screen.getAllByText("Corolla").length).toBeGreaterThan(0);
    expect(screen.getAllByText("corolla").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã hiển thị").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 dòng xe"),
    ).toBeInTheDocument();
  });

  it("the visibility toggle calls the handler with the row", async () => {
    vi.useRealTimers();
    const { props } = renderTable();
    const user = userEvent.setup();
    // Desktop table + mobile card each render the toggle once per row.
    expect(
      screen.getAllByRole("button", { name: "Ẩn dòng xe Corolla" }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("button", { name: "Hiện dòng xe Dòng xe ẩn" }),
    ).toHaveLength(2);
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn dòng xe Corolla" })[0],
    );
    expect(props.onToggleVisibility).toHaveBeenCalledWith(COROLLA);
  });

  it("the in-flight toggle is disabled", () => {
    renderTable({ togglingId: COROLLA.id });
    expect(
      screen.getAllByRole("button", { name: "Ẩn dòng xe Corolla" })[0],
    ).toBeDisabled();
    expect(
      screen.getAllByRole("button", { name: "Hiện dòng xe Dòng xe ẩn" })[0],
    ).not.toBeDisabled();
  });

  it("a row-level toggle error renders under the toggle of that row", () => {
    renderTable({
      toggleError: { id: HIDDEN.id, message: "Không thể đổi trạng thái." },
    });
    expect(screen.getAllByText("Không thể đổi trạng thái.")).toHaveLength(2);
  });

  it("the toggle is hidden without vehicles.update", () => {
    renderTable({ canUpdate: false });
    expect(
      screen.queryByRole("button", { name: "Ẩn dòng xe Corolla" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Hiện dòng xe Dòng xe ẩn" }),
    ).not.toBeInTheDocument();
  });

  it("every row links to its generations with modelId, modelName, makeId and encoded makeName", () => {
    renderTable();
    const links = screen.getAllByTestId("model-generations-link");
    // Desktop table + mobile card each render the link once per row.
    expect(links).toHaveLength(4);
    expect(links[0]).toHaveAttribute(
      "href",
      "/vehicles/generations?modelId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb&modelName=Corolla&makeId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa&makeName=Toyota",
    );
    expect(links[1]).toHaveAttribute(
      "href",
      "/vehicles/generations?modelId=cccccccc-cccc-4ccc-8ccc-cccccccccccc&modelName=D%C3%B2ng%20xe%20%E1%BA%A9n&makeId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa&makeName=Toyota",
    );
  });

  it("without a parent makeName hint the generations link omits makeName", () => {
    renderTable({ parentMakeName: null });
    const links = screen.getAllByTestId("model-generations-link");
    expect(links[0]).toHaveAttribute(
      "href",
      "/vehicles/generations?modelId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb&modelName=Corolla&makeId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
  });

  it("loading renders the skeleton, error renders the message + retry", async () => {
    vi.useRealTimers();
    const { rerender, props } = renderTable({ status: "loading" });
    expect(screen.getByTestId("model-skeleton")).toBeInTheDocument();
    rerender(
      <ModelTable
        {...props}
        status="error"
        errorMessage="Lỗi tải dòng xe."
        retryAfterSeconds={null}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Lỗi tải dòng xe.");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it("disables retry while the Retry-After countdown runs, using the real retryAfter value", () => {
    renderTable({
      status: "error",
      errorMessage: "Quá nhanh.",
      retryAfterSeconds: 30,
    });
    const retry = screen.getByRole("button", { name: /Thử lại sau 30 giây/ });
    expect(retry).toBeDisabled();
  });

  it("re-enables retry when the countdown reaches 0", () => {
    renderTable({
      status: "error",
      errorMessage: "Quá nhanh.",
      retryAfterSeconds: 3,
    });
    expect(
      screen.getByRole("button", { name: /Thử lại sau 3 giây/ }),
    ).toBeDisabled();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    const retry = screen.getByRole("button", { name: "Thử lại" });
    expect(retry).not.toBeDisabled();
  });

  it("ready + 0 rows with no filter shows 'Chưa có dòng xe nào.'", () => {
    renderTable({
      models: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Chưa có dòng xe nào.",
    });
    expect(screen.getByText("Chưa có dòng xe nào.")).toBeInTheDocument();
  });

  it("ready + 0 rows with a filter shows the filter-no-match message", () => {
    renderTable({
      models: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Không có kết quả phù hợp với bộ lọc hiện tại.",
    });
    expect(
      screen.getByText("Không có kết quả phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
  });

  it("ready + 0 rows after a delete shows the emptied-page message", () => {
    renderTable({
      models: [],
      meta: { page: 2, limit: 20, total: 20, totalPages: 1 },
      page: 2,
      emptyMessage: "Trang hiện tại không còn dữ liệu.",
    });
    expect(
      screen.getByText("Trang hiện tại không còn dữ liệu."),
    ).toBeInTheDocument();
  });

  it("totalPages=0 shows 'Trang 1/1' and disables both page buttons", () => {
    renderTable({
      models: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Chưa có dòng xe nào.",
    });
    expect(screen.getByText("Trang 1/1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trước" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sau" })).toBeDisabled();
  });

  it("pagination buttons call onPageChange and the limit select calls onLimitChange", async () => {
    vi.useRealTimers();
    const { props } = renderTable({
      meta: { page: 2, limit: 20, total: 45, totalPages: 3 },
      page: 2,
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Trước" }));
    expect(props.onPageChange).toHaveBeenCalledWith(1);
    await user.click(screen.getByRole("button", { name: "Sau" }));
    expect(props.onPageChange).toHaveBeenCalledWith(3);
    await user.selectOptions(
      screen.getByLabelText("Số dòng xe mỗi trang"),
      "50",
    );
    expect(props.onLimitChange).toHaveBeenCalledWith(50);
  });

  it("edit/delete buttons are hidden without the matching permission", () => {
    renderTable({ canUpdate: false, canDelete: false });
    expect(
      screen.queryByRole("button", { name: "Sửa" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xóa" }),
    ).not.toBeInTheDocument();
  });

  it("the actions column stays for the drill-down without update/delete permission", () => {
    renderTable({ canUpdate: false, canDelete: false });
    expect(screen.getByText("Thao tác")).toBeInTheDocument();
    expect(screen.getAllByTestId("model-generations-link")).toHaveLength(4);
  });

  it("edit and delete buttons call their handlers with the row", async () => {
    vi.useRealTimers();
    const { props } = renderTable();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expect(props.onEdit).toHaveBeenCalledWith(COROLLA);
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    expect(props.onDelete).toHaveBeenCalledWith(COROLLA);
  });
});
