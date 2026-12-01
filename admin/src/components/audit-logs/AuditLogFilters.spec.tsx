import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  AuditLogFilters,
  EMPTY_DRAFT_FILTERS,
  type AuditLogDraftFilters,
} from "./AuditLogFilters";

// M06-07 Step 3 Pha 2 — AuditLogFilters (wireframe 12b, 5 filters).
// The component owns only draft values; it never calls the API.

function renderFilters(draft: AuditLogDraftFilters = EMPTY_DRAFT_FILTERS) {
  const onDraftChange = vi.fn();
  const onApply = vi.fn();
  const onReset = vi.fn();
  render(
    <AuditLogFilters
      draft={draft}
      onDraftChange={onDraftChange}
      onApply={onApply}
      onReset={onReset}
    />,
  );
  return { onDraftChange, onApply, onReset };
}

/** Stateful wrapper — a controlled input needs a parent that applies
 * onDraftChange, otherwise each keystroke is reset by the fixed prop. */
function StatefulFilters({ onApply = vi.fn() }: { onApply?: () => void }) {
  const [draft, setDraft] = useState(EMPTY_DRAFT_FILTERS);
  return (
    <AuditLogFilters
      draft={draft}
      onDraftChange={setDraft}
      onApply={onApply}
      onReset={() => setDraft(EMPTY_DRAFT_FILTERS)}
    />
  );
}

describe("AuditLogFilters", () => {
  it("renders the 5 wireframe filters", () => {
    renderFilters();
    expect(screen.getByLabelText("Người")).toBeInTheDocument();
    expect(screen.getByLabelText("Từ ngày")).toBeInTheDocument();
    expect(screen.getByLabelText("Đến ngày")).toBeInTheDocument();
    expect(screen.getByLabelText("Module")).toBeInTheDocument();
    expect(screen.getByLabelText("Hành động")).toBeInTheDocument();
  });

  it("offers all 10 entityType values in the Module select, USER and users distinct", () => {
    renderFilters();
    const select = screen.getByLabelText("Module") as HTMLSelectElement;
    const values = [...select.options].map((option) => option.value);
    expect(values).toEqual([
      "",
      "ROLE",
      "ORDER",
      "FITMENT",
      "PRODUCT",
      "CATEGORY",
      "BRAND",
      "VEHICLE",
      "ARTICLE",
      "USER",
      "users",
    ]);
  });

  it("typing in Người keeps the full UUID in the draft", async () => {
    const user = userEvent.setup();
    render(<StatefulFilters />);
    await user.type(
      screen.getByLabelText("Người"),
      "11111111-2222-3333-4444-555555555555",
    );
    expect(screen.getByLabelText("Người") as HTMLInputElement).toHaveValue(
      "11111111-2222-3333-4444-555555555555",
    );
  });

  it("changing Module reports the exact value (users, not USER)", async () => {
    const user = userEvent.setup();
    const { onDraftChange } = renderFilters();
    await user.selectOptions(screen.getByLabelText("Module"), "users");
    expect(onDraftChange).toHaveBeenCalledWith({
      ...EMPTY_DRAFT_FILTERS,
      entityType: "users",
    });
  });

  it("clicking Áp dụng and Xóa bộ lọc calls the right callbacks", async () => {
    const user = userEvent.setup();
    const { onApply, onReset, onDraftChange } = renderFilters();
    await user.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onDraftChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
