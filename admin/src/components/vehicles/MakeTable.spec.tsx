import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MakeTable } from "./MakeTable";
import type { AdminMakeSummary } from "../../lib/vehicles-api";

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

const META = { page: 1, limit: 20, total: 2, totalPages: 1 };

function renderTable(overrides: Partial<Parameters<typeof MakeTable>[0]> = {}) {
  const props = {
    makes: [TOYOTA, HIDDEN],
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
    emptyMessage: "Chưa có hãng xe nào.",
    ...overrides,
  };
  return { ...render(<MakeTable {...props} />), props };
}

describe("MakeTable", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders rows with name, slug, logo and visibility badge — no Mô tả column", () => {
    renderTable();
    const rows = screen.getAllByTestId("make-row");
    expect(rows).toHaveLength(2);
    expect(screen.getAllByText("Toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByText("toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByAltText("Logo Toyota").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(screen.queryByText("Mô tả")).not.toBeInTheDocument();
    expect(screen.queryByText("Thương hiệu Nhật Bản")).not.toBeInTheDocument();
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 hãng xe"),
    ).toBeInTheDocument();
  });

  it("a logo URL that fails to load falls back to — instead of the broken-image icon", () => {
    renderTable();
    // Desktop table + mobile card each render the logo once.
    expect(screen.getAllByAltText("Logo Toyota")).toHaveLength(2);
    fireEvent.error(screen.getAllByAltText("Logo Toyota")[0]);
    expect(screen.getAllByAltText("Logo Toyota")).toHaveLength(1);
  });

  it("loading renders the skeleton, error renders the message + retry", async () => {
    vi.useRealTimers();
    const { rerender, props } = renderTable({ status: "loading" });
    expect(screen.getByTestId("make-skeleton")).toBeInTheDocument();
    rerender(
      <MakeTable
        {...props}
        status="error"
        errorMessage="Lỗi tải hãng xe."
        retryAfterSeconds={null}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Lỗi tải hãng xe.");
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

  it("ready + 0 rows with no filter shows 'Chưa có hãng xe nào.'", () => {
    renderTable({
      makes: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Chưa có hãng xe nào.",
    });
    expect(screen.getByText("Chưa có hãng xe nào.")).toBeInTheDocument();
  });

  it("ready + 0 rows with a filter shows the filter-no-match message", () => {
    renderTable({
      makes: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Không có kết quả phù hợp với bộ lọc hiện tại.",
    });
    expect(
      screen.getByText("Không có kết quả phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
  });

  it("ready + 0 rows after a delete shows the emptied-page message", () => {
    renderTable({
      makes: [],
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
      makes: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Chưa có hãng xe nào.",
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
      screen.getByLabelText("Số hãng xe mỗi trang"),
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

  // M04-02 Step 2 §3.5: the "Thao tác" column always exists now — the
  // "Dòng xe" drill-down is navigation (vehicles.view is enough), so it
  // renders even when neither Sửa nor Xóa does.
  it("the actions column stays for the drill-down without update/delete permission", () => {
    renderTable({ canUpdate: false, canDelete: false });
    expect(screen.getByText("Thao tác")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sửa" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Xóa" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByTestId("make-models-link")).toHaveLength(4);
  });

  it("M04-02 Step 2 §3.5: every row links to its models with makeId + URL-encoded makeName hint", () => {
    renderTable();
    const links = screen.getAllByTestId("make-models-link");
    // Desktop table + mobile card each render the link once per row.
    expect(links).toHaveLength(4);
    expect(links[0]).toHaveAttribute(
      "href",
      "/vehicles/models?makeId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb&makeName=Toyota",
    );
    expect(links[1]).toHaveAttribute(
      "href",
      "/vehicles/models?makeId=cccccccc-cccc-4ccc-8ccc-cccccccccccc&makeName=H%C3%A3ng%20%E1%BA%A9n",
    );
  });

  it("edit and delete buttons call their handlers with the row", async () => {
    vi.useRealTimers();
    const { props } = renderTable();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expect(props.onEdit).toHaveBeenCalledWith(TOYOTA);
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    expect(props.onDelete).toHaveBeenCalledWith(TOYOTA);
  });
});
