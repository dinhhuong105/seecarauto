/**
 * Spec for SearchPagination (M03-09 Step 3, plan §6.1).
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SearchPagination from "./SearchPagination";

describe("SearchPagination", () => {
  it("totalPages <= 1 → renders nothing", () => {
    const { container } = render(
      <SearchPagination page={1} totalPages={1} onPageChange={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("prev disabled on page 1, next disabled on the last page", () => {
    const { rerender } = render(
      <SearchPagination page={1} totalPages={3} onPageChange={vi.fn()} />,
    );
    expect(screen.getByText("Trước")).toBeDisabled();
    expect(screen.getByText("Sau")).not.toBeDisabled();
    rerender(
      <SearchPagination page={3} totalPages={3} onPageChange={vi.fn()} />,
    );
    expect(screen.getByText("Trước")).not.toBeDisabled();
    expect(screen.getByText("Sau")).toBeDisabled();
  });

  it("clicking prev/next calls onPageChange with page ± 1", () => {
    const onPageChange = vi.fn();
    render(
      <SearchPagination page={2} totalPages={3} onPageChange={onPageChange} />,
    );
    fireEvent.click(screen.getByText("Sau"));
    expect(onPageChange).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByText("Trước"));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it("clicking a page number calls onPageChange with that page", () => {
    const onPageChange = vi.fn();
    render(
      <SearchPagination page={1} totalPages={3} onPageChange={onPageChange} />,
    );
    fireEvent.click(screen.getByText("2"));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it("current page is marked aria-current=page", () => {
    render(<SearchPagination page={2} totalPages={3} onPageChange={vi.fn()} />);
    expect(screen.getByText("2")).toHaveAttribute("aria-current", "page");
  });

  it("ellipsis appears when totalPages > 7, window is current ± 1", () => {
    render(
      <SearchPagination page={5} totalPages={10} onPageChange={vi.fn()} />,
    );
    expect(screen.getAllByText("…")).toHaveLength(2);
    for (const n of ["1", "4", "5", "6", "10"]) {
      expect(screen.getByText(n)).toBeInTheDocument();
    }
    expect(screen.queryByText("2")).not.toBeInTheDocument();
    expect(screen.queryByText("9")).not.toBeInTheDocument();
  });

  it("no ellipsis when totalPages <= 7", () => {
    render(<SearchPagination page={3} totalPages={7} onPageChange={vi.fn()} />);
    expect(screen.queryByText("…")).not.toBeInTheDocument();
    for (const n of ["1", "2", "3", "4", "5", "6", "7"]) {
      expect(screen.getByText(n)).toBeInTheDocument();
    }
  });
});
