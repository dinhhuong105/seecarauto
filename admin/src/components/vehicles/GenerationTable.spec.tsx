import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GenerationTable } from "./GenerationTable";
import type { AdminGenerationSummary } from "../../lib/vehicles-api";

const MODEL_ID = "11111111-1111-4111-8111-111111111111";
const MAKE_ID = "22222222-2222-4222-8222-222222222222";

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

const META = { page: 1, limit: 20, total: 2, totalPages: 1 };

function renderTable(
  overrides: Partial<Parameters<typeof GenerationTable>[0]> = {},
) {
  const props = {
    generations: [GEN_CURRENT, GEN_OLD],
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
    parentModelId: MODEL_ID,
    parentModelName: "Vios",
    ancestorMakeId: MAKE_ID,
    ancestorMakeName: "Toyota",
    emptyMessage: "Chưa có thế hệ nào.",
    ...overrides,
  };
  return { ...render(<GenerationTable {...props} />), props };
}

describe("GenerationTable", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders rows with name, slug, years and visibility badge", () => {
    renderTable();
    const rows = screen.getAllByTestId("generation-row");
    expect(rows).toHaveLength(2);
    expect(screen.getAllByText("Thế hệ thứ 11").length).toBeGreaterThan(0);
    expect(screen.getAllByText("the-he-thu-11").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2020 – nay").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2015 – 2019").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Đã ẩn").length).toBeGreaterThan(0);
    expect(screen.getByText("Hiển thị 1–2 trong 2 thế hệ")).toBeInTheDocument();
  });

  it("loading renders the skeleton, error renders the message + retry", async () => {
    vi.useRealTimers();
    const { rerender, props } = renderTable({ status: "loading" });
    expect(screen.getByTestId("generation-skeleton")).toBeInTheDocument();
    rerender(
      <GenerationTable
        {...props}
        status="error"
        errorMessage="Lỗi tải thế hệ."
        retryAfterSeconds={null}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Lỗi tải thế hệ.");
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

  it("ready + 0 rows with no filter shows 'Chưa có thế hệ nào.'", () => {
    renderTable({
      generations: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Chưa có thế hệ nào.",
    });
    expect(screen.getByText("Chưa có thế hệ nào.")).toBeInTheDocument();
  });

  it("ready + 0 rows with a filter shows the filter-no-match message", () => {
    renderTable({
      generations: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Không có kết quả phù hợp với bộ lọc hiện tại.",
    });
    expect(
      screen.getByText("Không có kết quả phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
  });

  it("ready + 0 rows after a delete shows the emptied-page message", () => {
    renderTable({
      generations: [],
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
      generations: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      emptyMessage: "Chưa có thế hệ nào.",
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
      screen.getByLabelText("Số thế hệ mỗi trang"),
      "50",
    );
    expect(props.onLimitChange).toHaveBeenCalledWith(50);
  });

  it("the visibility toggle calls the handler with the row", async () => {
    vi.useRealTimers();
    const { props } = renderTable();
    const user = userEvent.setup();
    // Desktop table + mobile card each render the toggle once per row.
    expect(
      screen.getAllByRole("button", { name: "Ẩn thế hệ Thế hệ thứ 11" }),
    ).toHaveLength(2);
    await user.click(
      screen.getAllByRole("button", { name: "Ẩn thế hệ Thế hệ thứ 11" })[0],
    );
    expect(props.onToggleVisibility).toHaveBeenCalledWith(GEN_CURRENT);
    await user.click(
      screen.getAllByRole("button", { name: "Hiện thế hệ Thế hệ thứ 10" })[0],
    );
    expect(props.onToggleVisibility).toHaveBeenCalledWith(GEN_OLD);
  });

  it("the in-flight toggle is disabled and a toggle error shows under the toggle", async () => {
    vi.useRealTimers();
    renderTable({
      togglingId: GEN_CURRENT.id,
      toggleError: { id: GEN_CURRENT.id, message: "Không thể đổi trạng thái." },
    });
    const toggle = screen.getAllByRole("button", {
      name: "Ẩn thế hệ Thế hệ thứ 11",
    })[0];
    expect(toggle).toBeDisabled();
    // Desktop row + mobile card each show the row-level error, and
    // only for the row that failed.
    expect(screen.getAllByText("Không thể đổi trạng thái.")).toHaveLength(2);
  });

  it("toggle buttons are hidden without vehicles.update", () => {
    renderTable({ canUpdate: false });
    expect(
      screen.queryByRole("button", { name: "Ẩn thế hệ Thế hệ thứ 11" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Hiện thế hệ Thế hệ thứ 10" }),
    ).not.toBeInTheDocument();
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
    expect(screen.getAllByTestId("generation-variants-link")).toHaveLength(4);
  });

  it("every row links to its variants with generationId + encoded names + ancestor hints", () => {
    renderTable();
    const links = screen.getAllByTestId("generation-variants-link");
    // Desktop table + mobile card each render the link once per row.
    expect(links).toHaveLength(4);
    expect(links[0]).toHaveAttribute(
      "href",
      "/vehicles/variants?generationId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" +
        "&generationName=Th%E1%BA%BF%20h%E1%BB%87%20th%E1%BB%A9%2011" +
        "&modelId=11111111-1111-4111-8111-111111111111&modelName=Vios" +
        "&makeId=22222222-2222-4222-8222-222222222222&makeName=Toyota",
    );
    expect(links[1]).toHaveAttribute(
      "href",
      "/vehicles/variants?generationId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" +
        "&generationName=Th%E1%BA%BF%20h%E1%BB%87%20th%E1%BB%A9%2010" +
        "&modelId=11111111-1111-4111-8111-111111111111&modelName=Vios" +
        "&makeId=22222222-2222-4222-8222-222222222222&makeName=Toyota",
    );
  });

  it("without ancestor hints the drill-down omits the hint params", () => {
    renderTable({
      parentModelName: null,
      ancestorMakeId: null,
      ancestorMakeName: null,
    });
    const links = screen.getAllByTestId("generation-variants-link");
    expect(links[0]).toHaveAttribute(
      "href",
      "/vehicles/variants?generationId=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" +
        "&generationName=Th%E1%BA%BF%20h%E1%BB%87%20th%E1%BB%A9%2011" +
        "&modelId=11111111-1111-4111-8111-111111111111",
    );
  });

  it("edit and delete buttons call their handlers with the row", async () => {
    vi.useRealTimers();
    const { props } = renderTable();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: "Sửa" })[0]);
    expect(props.onEdit).toHaveBeenCalledWith(GEN_CURRENT);
    await user.click(screen.getAllByRole("button", { name: "Xóa" })[0]);
    expect(props.onDelete).toHaveBeenCalledWith(GEN_CURRENT);
  });

  it("the mobile card renders name, years and actions", () => {
    renderTable();
    const cards = screen.getAllByTestId("generation-card");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent("Thế hệ thứ 11");
    expect(cards[0]).toHaveTextContent("2020 – nay");
    expect(cards[1]).toHaveTextContent("2015 – 2019");
  });
});
