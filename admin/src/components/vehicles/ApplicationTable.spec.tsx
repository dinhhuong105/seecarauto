import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { AdminApplicationSummary } from "../../lib/vehicles-api";
import { ApplicationTable } from "./ApplicationTable";

// M04-04 Step 4 §3.2 — columns, "Chung" badge for year=null, "—" for
// empty generation/variant, permission-gated actions, mobile cards,
// retryAfter countdown, fixed pagination (no limit picker, Q4-05).

const FITMENT: AdminApplicationSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  makeId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  makeName: "Toyota",
  makeSlug: "toyota",
  modelId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  modelName: "Vios",
  modelSlug: "vios",
  generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  generationName: "Thế hệ 2023",
  variantId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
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

function renderTable(
  overrides: Partial<Parameters<typeof ApplicationTable>[0]> = {},
) {
  const props = {
    applications: [FITMENT, GENERAL],
    meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    status: "ready" as const,
    onRetry: vi.fn(),
    page: 1,
    onPageChange: vi.fn(),
    canView: true,
    canUpdate: true,
    canDelete: true,
    onView: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    emptyMessage: "Chưa có cấu hình xe nào.",
    ...overrides,
  };
  render(<ApplicationTable {...props} />);
  return props;
}

describe("ApplicationTable", () => {
  it("renders columns, year, Chung badge and — placeholders", () => {
    renderTable();
    const table = screen.getByTestId("application-table");
    for (const header of [
      "Hãng xe",
      "Dòng xe",
      "Thế hệ",
      "Phiên bản",
      "Năm",
      "Cập nhật",
      "Thao tác",
    ]) {
      expect(
        within(table).getByRole("columnheader", { name: header }),
      ).toBeInTheDocument();
    }
    const rows = within(table).getAllByTestId("application-row");
    expect(rows[0]).toHaveAttribute("data-application-id", FITMENT.id);
    expect(within(rows[0]).getByText("2023")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Chung")).toBeInTheDocument();
    expect(within(rows[1]).getAllByText("—")).toHaveLength(2);
  });

  it("mobile cards carry the same record marker", () => {
    renderTable();
    const cards = screen.getAllByTestId("application-card");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute("data-application-id", FITMENT.id);
    expect(within(cards[1]).getByText("Chung")).toBeInTheDocument();
  });

  it("actions render per permission (view-only sees only Xem)", () => {
    renderTable({ canUpdate: false, canDelete: false });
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

  it("no-update still allows delete and vice versa", () => {
    const { unmount } = render(
      <ApplicationTable
        applications={[FITMENT]}
        meta={{ page: 1, limit: 20, total: 1, totalPages: 1 }}
        status="ready"
        onRetry={vi.fn()}
        page={1}
        onPageChange={vi.fn()}
        canView
        canUpdate={false}
        canDelete
        onView={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        emptyMessage=""
      />,
    );
    let table = screen.getByTestId("application-table");
    expect(
      within(table).getByRole("button", { name: "Xóa" }),
    ).toBeInTheDocument();
    expect(
      within(table).queryByRole("button", { name: "Sửa" }),
    ).not.toBeInTheDocument();
    unmount();
    renderTable({ applications: [FITMENT], canDelete: false });
    table = screen.getByTestId("application-table");
    expect(
      within(table).getByRole("button", { name: "Sửa" }),
    ).toBeInTheDocument();
    expect(
      within(table).queryByRole("button", { name: "Xóa" }),
    ).not.toBeInTheDocument();
  });

  it("clicking actions reports the exact record", async () => {
    const user = userEvent.setup();
    const props = renderTable();
    const table = screen.getByTestId("application-table");
    await user.click(within(table).getAllByRole("button", { name: "Xem" })[1]);
    expect(props.onView).toHaveBeenCalledWith(GENERAL);
    await user.click(within(table).getAllByRole("button", { name: "Sửa" })[0]);
    expect(props.onEdit).toHaveBeenCalledWith(FITMENT);
    await user.click(within(table).getAllByRole("button", { name: "Xóa" })[0]);
    expect(props.onDelete).toHaveBeenCalledWith(FITMENT);
  });

  it("empty state shows the page message and pagination footer", () => {
    renderTable({
      applications: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Không có kết quả phù hợp với bộ lọc hiện tại.",
    });
    expect(
      screen.getByText("Không có kết quả phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
    expect(screen.getByText("Trang 1/1")).toBeInTheDocument();
  });

  it("error state locks retry during retryAfter countdown", () => {
    renderTable({
      status: "error",
      errorMessage: "Quá nhiều yêu cầu.",
      retryAfterSeconds: 30,
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Quá nhiều yêu cầu.");
    expect(
      screen.getByRole("button", { name: /Thử lại sau 30 giây/ }),
    ).toBeDisabled();
  });

  it("pagination has no page-size picker (fixed 20, Q4-05)", () => {
    renderTable({
      meta: { page: 1, limit: 20, total: 45, totalPages: 3 },
    });
    expect(
      screen.getByText("Hiển thị 1–20 trong 45 cấu hình xe"),
    ).toBeInTheDocument();
    expect(screen.getByText("Trang 1/3")).toBeInTheDocument();
    expect(screen.queryByLabelText(/mỗi trang/)).not.toBeInTheDocument();
  });
});
