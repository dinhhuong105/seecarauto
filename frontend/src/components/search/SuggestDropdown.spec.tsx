/**
 * Tests for SuggestDropdown (M03-09 Step 2, plan §4).
 *
 * DISPLAY-ONLY is asserted directly: the rendered dropdown contains
 * ZERO `<a href>` elements.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SuggestDropdown, { SUGGEST_ERROR_MESSAGE } from "./SuggestDropdown";
import type { SuggestItem } from "../../lib/search-api";

const ITEMS: SuggestItem[] = [
  {
    type: "PRODUCT",
    id: "p1",
    name: "Má phanh Toyota",
    slug: "ma-phanh-toyota",
  },
  { type: "PRODUCT", id: "p2", name: "Lọc dầu Toyota", slug: "loc-dau-toyota" },
  { type: "PRODUCT", id: "p3", name: "Bơm nước Aisin", slug: "bom-nuoc-aisin" },
  { type: "BRAND", id: "b1", name: "Toyota", slug: "toyota" },
  { type: "BRAND", id: "b2", name: "Aisin", slug: "aisin" },
  { type: "BRAND", id: "b3", name: "Denso", slug: "denso" },
  { type: "CATEGORY", id: "c1", name: "Má phanh", slug: "ma-phanh" },
  { type: "CATEGORY", id: "c2", name: "Lọc dầu", slug: "loc-dau" },
  {
    type: "CATEGORY",
    id: "c3",
    name: "Hệ thống làm mát",
    slug: "he-thong-lam-mat",
  },
];

function renderDropdown(
  overrides: Partial<React.ComponentProps<typeof SuggestDropdown>> = {},
) {
  const props = {
    items: ITEMS,
    activeIndex: -1,
    error: false,
    listboxId: "search-suggest-listbox",
    onSelect: vi.fn(),
    onActiveChange: vi.fn(),
    ...overrides,
  };
  const utils = render(<SuggestDropdown {...props} />);
  return { ...utils, props };
}

describe("SuggestDropdown — render", () => {
  it("render đúng tối đa 8 mục, đúng thứ tự nhóm PRODUCT → BRAND → CATEGORY", () => {
    renderDropdown();
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(8);
    expect(options[0]).toHaveTextContent("Má phanh Toyota");
    expect(options[1]).toHaveTextContent("Lọc dầu Toyota");
    expect(options[2]).toHaveTextContent("Bơm nước Aisin");
    expect(options[3]).toHaveTextContent("Toyota");
    expect(options[4]).toHaveTextContent("Aisin");
    expect(options[5]).toHaveTextContent("Denso");
    expect(options[6]).toHaveTextContent("Má phanh");
    expect(options[7]).toHaveTextContent("Lọc dầu");
  });

  it("mỗi mục có nhãn loại + slug phụ monospace", () => {
    const { container } = renderDropdown();
    expect(screen.getAllByText("Sản phẩm")).toHaveLength(3);
    expect(screen.getAllByText("Thương hiệu")).toHaveLength(3);
    expect(screen.getAllByText("Danh mục")).toHaveLength(2);
    const slugs = container.querySelectorAll("span.font-mono");
    expect(slugs.length).toBe(8);
    expect(slugs[0]).toHaveTextContent("ma-phanh-toyota");
    expect(slugs[3]).toHaveTextContent("toyota");
    expect(slugs[6]).toHaveTextContent("ma-phanh");
  });

  it("không render 'xe tương thích'", () => {
    renderDropdown();
    expect(screen.queryByText(/xe tương thích/i)).not.toBeInTheDocument();
  });

  it("không có thẻ <a href> nào trong dropdown (display-only)", () => {
    const { container } = renderDropdown();
    expect(container.querySelectorAll("a[href]")).toHaveLength(0);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("role listbox/option + aria-selected di chuyển theo activeIndex", () => {
    renderDropdown({ activeIndex: 2 });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options[2]).toHaveAttribute("aria-selected", "true");
    expect(options[0]).toHaveAttribute("aria-selected", "false");
  });
});

describe("SuggestDropdown — error state (AC-09)", () => {
  it("trạng thái lỗi suggest hiện thông báo, không hiện danh sách rỗng giả", () => {
    renderDropdown({ error: true, items: [] });
    expect(screen.getByText(SUGGEST_ERROR_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });
});

describe("SuggestDropdown — selection", () => {
  it("click trên mục gọi onSelect với đúng item, không điều hướng", async () => {
    const user = userEvent.setup();
    const { props } = renderDropdown();
    await user.click(screen.getByText("Toyota"));
    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(ITEMS[3]);
  });

  it("hover trên mục gọi onActiveChange với đúng index", async () => {
    const user = userEvent.setup();
    const { props } = renderDropdown();
    await user.hover(screen.getByText("Denso"));
    expect(props.onActiveChange).toHaveBeenCalledWith(5);
  });
});
