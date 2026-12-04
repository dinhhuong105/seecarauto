/**
 * Spec for EmptyResults (M03-09 Step 3, plan §6.1).
 * State A only: the 3 FR-040 suggestion strings from the API response,
 * verbatim and in API order, plus the keyword, Zalo/hotline links and
 * the clear-filters button (only when filters are active).
 *
 * Real rendering: the suggestion <ul> is the API strings verbatim;
 * the contact line is "Liên hệ Zalo [0886706338] hoặc hotline
 * [0886706338]." — both links carry the number as their text.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import EmptyResults from "./EmptyResults";

const FR040 = [
  "Kiểm tra lại mã",
  "Thử tìm theo tên",
  "Liên hệ Zalo/hotline kèm mã cần tìm",
];

describe("EmptyResults", () => {
  it("renders the exact 3 FR-040 suggestions in API order + the keyword", () => {
    render(
      <EmptyResults
        q="má phanh"
        suggestions={FR040}
        hasActiveFilters={false}
        onClearFilters={vi.fn()}
      />,
    );
    expect(
      screen.getByText(/Không tìm thấy kết quả cho "má phanh"/),
    ).toBeInTheDocument();
    const list = screen.getByRole("list");
    const items = list.querySelectorAll("li");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Kiểm tra lại mã");
    expect(items[1]).toHaveTextContent("Thử tìm theo tên");
    expect(items[2]).toHaveTextContent("Liên hệ Zalo/hotline kèm mã cần tìm");
  });

  it("API suggestions render in the API order, verbatim", () => {
    render(
      <EmptyResults
        q="ab"
        suggestions={["đĩa phanh", "bố thắng"]}
        hasActiveFilters={false}
        onClearFilters={vi.fn()}
      />,
    );
    const list = screen.getByRole("list");
    const items = list.querySelectorAll("li");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("đĩa phanh");
    expect(items[1]).toHaveTextContent("bố thắng");
  });

  it("empty suggestions → no list at all (never a blank page)", () => {
    render(
      <EmptyResults
        q="ab"
        suggestions={[]}
        hasActiveFilters={false}
        onClearFilters={vi.fn()}
      />,
    );
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(
      screen.getByText(/Không tìm thấy kết quả cho "ab"/),
    ).toBeInTheDocument();
  });

  it("Zalo + hotline links use CONTACT_PHONE 0886706338", () => {
    render(
      <EmptyResults
        q="ab"
        suggestions={[]}
        hasActiveFilters={false}
        onClearFilters={vi.fn()}
      />,
    );
    const links = screen.getAllByText("0886706338");
    expect(links).toHaveLength(2);
    expect(links[0].closest("a")).toHaveAttribute(
      "href",
      "https://zalo.me/0886706338",
    );
    expect(links[1].closest("a")).toHaveAttribute("href", "tel:0886706338");
  });

  it("clear-filters button appears only when filters are active", () => {
    const { rerender } = render(
      <EmptyResults
        q="ab"
        suggestions={[]}
        hasActiveFilters={false}
        onClearFilters={vi.fn()}
      />,
    );
    expect(screen.queryByText("Xóa bộ lọc và tìm lại")).not.toBeInTheDocument();
    rerender(
      <EmptyResults
        q="ab"
        suggestions={[]}
        hasActiveFilters={true}
        onClearFilters={vi.fn()}
      />,
    );
    expect(screen.getByText("Xóa bộ lọc và tìm lại")).toBeInTheDocument();
  });

  it("clicking clear-filters calls onClearFilters, no navigation", () => {
    const onClearFilters = vi.fn();
    render(
      <EmptyResults
        q="ab"
        suggestions={[]}
        hasActiveFilters={true}
        onClearFilters={onClearFilters}
      />,
    );
    fireEvent.click(screen.getByText("Xóa bộ lọc và tìm lại"));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });
});
