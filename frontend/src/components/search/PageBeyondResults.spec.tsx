/**
 * Spec for PageBeyondResults (M03-09 Step 3, plan §6.1).
 * State B only: no cards, no suggestions, no links.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import PageBeyondResults from "./PageBeyondResults";

describe("PageBeyondResults", () => {
  it("shows the page-beyond text with the total page count", () => {
    render(<PageBeyondResults totalPages={2} onGoToFirstPage={vi.fn()} />);
    expect(
      screen.getByText("Trang này không còn kết quả."),
    ).toBeInTheDocument();
    expect(screen.getByText("Chỉ có 2 trang.")).toBeInTheDocument();
  });

  it("button calls onGoToFirstPage", () => {
    const onGoToFirstPage = vi.fn();
    render(
      <PageBeyondResults totalPages={5} onGoToFirstPage={onGoToFirstPage} />,
    );
    fireEvent.click(screen.getByText("Về trang 1"));
    expect(onGoToFirstPage).toHaveBeenCalledTimes(1);
  });

  it("renders no links and no suggestions", () => {
    const { container } = render(
      <PageBeyondResults totalPages={2} onGoToFirstPage={vi.fn()} />,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(screen.queryByText(/Gợi ý:/)).not.toBeInTheDocument();
  });
});
