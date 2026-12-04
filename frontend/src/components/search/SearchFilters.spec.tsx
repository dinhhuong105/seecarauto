/**
 * Spec for SearchFilters (M03-09 Step 3, plan §6.1).
 * Emits onChange only; never touches the router/URL.
 *
 * Real API: props are { params, onChange } (not `current`).
 * Labels: brand Select "Thương hiệu", sort Select "Sắp xếp",
 * badge "N bộ lọc đang bật", error "Không tải được danh mục/thương hiệu."
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import SearchFilters from "./SearchFilters";

vi.mock("../../lib/search-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/search-api")>();
  return {
    ...actual,
    listCategories: vi.fn().mockResolvedValue([
      {
        id: "c1",
        slug: "phanh",
        name: "Phanh",
        children: [
          { id: "c2", slug: "ma-phanh", name: "Má phanh", children: [] },
        ],
      },
    ]),
    listBrands: vi.fn().mockResolvedValue([
      { id: "b1", slug: "brand-a", name: "Brand A" },
      { id: "b2", slug: "brand-b", name: "Brand B" },
    ]),
  };
});

function renderFilters(props?: Partial<Parameters<typeof SearchFilters>[0]>) {
  return render(
    <SearchFilters
      params={{
        q: "ab",
        sort: "relevance",
        page: 1,
        limit: 20,
      }}
      onChange={vi.fn()}
      {...props}
    />,
  );
}

describe("SearchFilters", () => {
  it("category single-select: click toggles, emits page=1", async () => {
    const onChange = vi.fn();
    const { rerender } = renderFilters({ onChange });
    await screen.findByText("Phanh");
    fireEvent.click(screen.getByText("Phanh"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ categorySlug: "phanh", page: 1 }),
    );
    // The component is controlled: simulate the parent applying the
    // change, then clicking the selected category again deselects it.
    rerender(
      <SearchFilters
        params={{
          q: "ab",
          categorySlug: "phanh",
          sort: "relevance",
          page: 1,
          limit: 20,
        }}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByText("Phanh"));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ categorySlug: undefined, page: 1 }),
    );
  });

  it("child category selects the child slug", async () => {
    const onChange = vi.fn();
    renderFilters({ onChange });
    await screen.findByText("Má phanh");
    fireEvent.click(screen.getByText("Má phanh"));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ categorySlug: "ma-phanh", page: 1 }),
    );
  });

  it("brand select emits brandSlug + page=1", async () => {
    const onChange = vi.fn();
    renderFilters({ onChange });
    await screen.findByText("Brand A");
    fireEvent.change(screen.getByLabelText("Thương hiệu"), {
      target: { value: "brand-a" },
    });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ brandSlug: "brand-a", page: 1 }),
    );
  });

  it("sort select emits sort + page=1", async () => {
    const onChange = vi.fn();
    renderFilters({ onChange });
    fireEvent.change(screen.getByLabelText("Sắp xếp"), {
      target: { value: "price_asc" },
    });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "price_asc", page: 1 }),
    );
  });

  it("clear-all emits only q (+ vehicleApplicationId), page=1 (AC-19)", async () => {
    const onChange = vi.fn();
    renderFilters({
      onChange,
      params: {
        q: "ab",
        categorySlug: "phanh",
        brandSlug: "brand-a",
        vehicleApplicationId: "uuid-1",
        sort: "price_asc",
        page: 3,
        limit: 20,
      },
    });
    await screen.findByText("Phanh");
    fireEvent.click(screen.getByText("Xóa bộ lọc"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      q: "ab",
      vehicleApplicationId: "uuid-1",
      page: 1,
    });
  });

  it("badge counts only category + brand (not sort/page)", async () => {
    renderFilters({
      params: {
        q: "ab",
        categorySlug: "phanh",
        brandSlug: "brand-a",
        sort: "price_asc",
        page: 2,
        limit: 20,
      },
    });
    await screen.findByText("Phanh");
    expect(screen.getByText("2 bộ lọc đang bật")).toBeInTheDocument();
  });

  it("renders NO vehicle / price / status filter controls (AC-13)", async () => {
    const { container } = renderFilters();
    await screen.findByText("Phanh");
    expect(screen.queryByText(/theo xe/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/tình trạng/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/khoảng giá/i)).not.toBeInTheDocument();
    expect(container.querySelector('input[type="range"]')).toBeNull();
  });

  it("catalogue load error shows an error state + retry, and retry reloads", async () => {
    const { listCategories } = await import("../../lib/search-api");
    vi.mocked(listCategories).mockRejectedValueOnce(
      new Error("catalogue down"),
    );
    const onChange = vi.fn();
    renderFilters({ onChange });
    await waitFor(() =>
      expect(
        screen.getByText("Không tải được danh mục/thương hiệu."),
      ).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Thử lại"));
    await waitFor(() => expect(screen.getByText("Phanh")).toBeInTheDocument());
  });
});
