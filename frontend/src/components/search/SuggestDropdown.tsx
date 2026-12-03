/**
 * Suggest dropdown (M03-09 Step 2, plan §2.2 — DISPLAY-ONLY).
 *
 * Renders suggest items as TEXT — never as links. There is no `<a href>`
 * anywhere in this component (RQ-61 unanswered; PRODUCT click-through is
 * gated, BRAND/CATEGORY have no owning task and the `/search` fallback was
 * NOT approved — FIX-P03-07). Selecting an item only fills its NAME into
 * the SearchBox (the parent owns that behaviour); this component never
 * navigates and never submits.
 *
 * Items arrive from the API already ordered PRODUCT → BRAND → CATEGORY
 * (M03-08 Q-08) and capped at 8; the render caps at 8 defensively and
 * keeps the received order (it does not re-sort — a wrong order from the
 * API is a contract mismatch, not something the client papers over).
 */
import type { SuggestItem, SuggestType } from "../../lib/search-api";

export const SUGGEST_ERROR_MESSAGE = "Gợi ý tạm thời không khả dụng";

const TYPE_LABELS: Record<SuggestType, string> = {
  PRODUCT: "Sản phẩm",
  BRAND: "Thương hiệu",
  CATEGORY: "Danh mục",
};

export interface SuggestDropdownProps {
  /** Items to show (already ordered PRODUCT → BRAND → CATEGORY). */
  items: SuggestItem[];
  /** Index of the keyboard-focused item, -1 when none. */
  activeIndex: number;
  /** True when the suggest call failed (429/503/network) — shows the
   *  error state alone, never a fake empty list (AC-09). */
  error: boolean;
  /** id of the listbox element (for the combobox aria-controls). */
  listboxId: string;
  /** Called when the user picks an item (Enter on a focused item or
   *  click). The parent fills the item NAME into the SearchBox. */
  onSelect: (item: SuggestItem) => void;
  /** Called on mouse hover so the keyboard focus follows the pointer. */
  onActiveChange: (index: number) => void;
}

export default function SuggestDropdown({
  items,
  activeIndex,
  error,
  listboxId,
  onSelect,
  onActiveChange,
}: SuggestDropdownProps) {
  const visibleItems = items.slice(0, 8);
  return (
    <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-sm border border-neutral-200 bg-white shadow-lg">
      {error ? (
        <p role="status" className="px-3 py-2 text-body-sm text-neutral-500">
          {SUGGEST_ERROR_MESSAGE}
        </p>
      ) : (
        <ul role="listbox" id={listboxId} aria-label="Gợi ý tìm kiếm">
          {visibleItems.map((item, index) => (
            <li
              key={`${item.type}:${item.id}`}
              id={`${listboxId}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 ${
                index === activeIndex ? "bg-primary-50" : ""
              }`}
              onMouseDown={(event) => {
                // Keep focus in the input so the click registers before
                // any blur handler can close the dropdown.
                event.preventDefault();
              }}
              onMouseEnter={() => onActiveChange(index)}
              onClick={() => onSelect(item)}
            >
              <span className="min-w-0">
                <span className="block truncate text-body font-medium text-neutral-900">
                  {item.name}
                </span>
                <span className="block truncate font-mono text-caption text-neutral-500">
                  {item.slug}
                </span>
              </span>
              <span className="shrink-0 text-caption text-neutral-500">
                {TYPE_LABELS[item.type]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
