import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VariantTable } from "./VariantTable";
import type { AdminVariantSummary } from "../../lib/vehicles-api";

const V1: AdminVariantSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  generationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "1.5L CVT",
  slug: "15l-cvt",
  note: "Bản tiêu chuẩn",
  isVisible: true,
};

const HIDDEN: AdminVariantSummary = {
  id: "22222222-2222-4222-8222-222222222222",
  generationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "2.0L Turbo",
  slug: "20l-turbo",
  note: null,
  isVisible: false,
};

const META = { page: 1, limit: 20, total: 2, totalPages: 1 };

function renderTable(
  overrides: Partial<Parameters<typeof VariantTable>[0]> = {},
) {
  const props = {
    variants: [V1, HIDDEN],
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
    togglingId: null,
    toggleError: null,
    onToggleVisibility: vi.fn(),
    emptyMessage: "Chưa có phiên bản nào.",
    ...overrides,
  };
  return { ...render(<VariantTable {...props} />), props };
}

describe("VariantTable", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders rows with name, slug, note and visibility badge — no drill-down link", () => {
    renderTable();
    const rows = screen.getAllByTestId("variant-row");
    expect(rows).toHaveLength(2);
    expect(screen.getAllByText("1.5L CVT").length).toBeGreaterThan(0);
    expect(screen.getAllByText("15l-cvt").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Bản tiêu chuẩn").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(
      screen.getByText("Hiển thị 1–2 trong 2 phiên bản"),
    ).toBeInTheDocument();
    // Variants are the leaf: no drill-down link anywhere.
    expect(
      document.querySelectorAll('a[href*="/vehicles/variants"]'),
    ).toHaveLength(0);
    expect(screen.queryByText("Thế hệ")).not.toBeInTheDocument();
  });

  it("a null or empty note renders as —", () => {
    renderTable({
      variants: [
        HIDDEN,
        { ...V1, id: "33333333-3333-4333-8333-333333333333", note: "" },
      ],
    });
    // Desktop table + mobile card each render "—" once per note-less row.
    expect(screen.getAllByText("—")).toHaveLength(4);
    expect(screen.queryByText("Bản tiêu chuẩn")).not.toBeInTheDocument();
  });

  it("the visibility toggle calls the handler with the row", async () => {
    vi.useRealTimers();
    const { props } = renderTable();
    const user = userEvent.setup();
    // Desktop table + mobile card each render the toggle once.
    const hideButtons = screen.getAllByRole("button", {
      name: "Ẩn phiên bản 1.5L CVT",
    });
    expect(hideButtons).toHaveLength(2);
    await user.click(hideButtons[0]);
    expect(props.onToggleVisibility).toHaveBeenCalledWith(V1);
    const showButtons = screen.getAllByRole("button", {
      name: "Hiện phiên bản 2.0L Turbo",
    });
    expect(showButtons).toHaveLength(2);
    await user.click(showButtons[0]);
    expect(props.onToggleVisibility).toHaveBeenCalledWith(HIDDEN);
  });

  it("the toggle is hidden without vehicles.update and disabled while in flight", () => {
    const { rerender, props } = renderTable({ canUpdate: false });
    expect(
      screen.queryByRole("button", { name: "Ẩn phiên bản 1.5L CVT" }),
    ).not.toBeInTheDocument();
    rerender(<VariantTable {...props} canUpdate togglingId={V1.id} />);
    const toggling = screen.getAllByRole("button", {
      name: "Ẩn phiên bản 1.5L CVT",
    });
    expect(toggling).toHaveLength(2);
    toggling.forEach((button) => expect(button).toBeDisabled());
    // The other row's toggle stays enabled.
    expect(
      screen.getAllByRole("button", { name: "Hiện phiên bản 2.0L Turbo" })[0],
    ).not.toBeDisabled();
  });

  it("a row-level toggle error shows under the toggle of that row only", () => {
    renderTable({
      toggleError: { id: V1.id, message: "Không thể đổi trạng thái hiển thị." },
    });
    expect(
      screen.getAllByText("Không thể đổi trạng thái hiển thị."),
    ).toHaveLength(2);
    // Exactly one row/card carries the error (desktop + mobile each once).
    expect(screen.getAllByRole("alert")).toHaveLength(2);
  });

  it("loading renders the skeleton, error renders the message + retry", async () => {
    vi.useRealTimers();
    const { rerender, props } = renderTable({ status: "loading" });
    expect(screen.getByTestId("variant-skeleton")).toBeInTheDocument();
    rerender(
      <VariantTable
        {...props}
        status="error"
        errorMessage="Lỗi tải phiên bản."
        retryAfterSeconds={null}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Lỗi tải phiên bản.");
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

  it("ready + 0 rows with no filter shows 'Chưa có phiên bản nào.'", () => {
    renderTable({
      variants: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Chưa có phiên bản nào.",
    });
    expect(screen.getByText("Chưa có phiên bản nào.")).toBeInTheDocument();
  });

  it("ready + 0 rows with a filter shows the filter-no-match message", () => {
    renderTable({
      variants: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Không có kết quả phù hợp với bộ lọc hiện tại.",
    });
    expect(
      screen.getByText("Không có kết quả phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
  });

  it("ready + 0 rows after a delete shows the emptied-page message", () => {
    renderTable({
      variants: [],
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
      variants: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Chưa có phiên bản nào.",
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
      screen.getByLabelText("Số phiên bản mỗi trang"),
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

  it("edit and delete buttons call their handlers with the row", async () => {
    vi.useRealTimers();
    const { props } = renderTable();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expect(props.onEdit).toHaveBeenCalledWith(V1);
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    expect(props.onDelete).toHaveBeenCalledWith(V1);
  });

  it("mobile cards render the note, badge and toggle for each variant", () => {
    renderTable();
    const cards = screen.getAllByTestId("variant-card");
    expect(cards).toHaveLength(2);
    expect(screen.getByTestId("variant-mobile")).toBeInTheDocument();
    expect(screen.getByTestId("variant-table")).toBeInTheDocument();
  });
});
