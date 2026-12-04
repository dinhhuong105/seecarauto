"use client";

/**
 * Search pagination (M03-09 Step 3, plan §4.9).
 *
 * Prev/Next + compact page numbers (first, last, current ±1, ellipsis
 * when totalPages > 7). Not rendered when totalPages ≤ 1. A page change
 * only emits `onPageChange(nextPage)` to the controller — this
 * component never imports the router and never touches the URL itself
 * (FIX-S3-R01).
 */
export default function SearchPagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1) return null;

  const pages: (number | "…")[] = [];
  const push = (value: number | "…") => {
    if (pages[pages.length - 1] !== value) pages.push(value);
  };
  if (totalPages <= 7) {
    for (let p = 1; p <= totalPages; p += 1) push(p);
  } else {
    push(1);
    if (page > 3) push("…");
    for (let p = page - 1; p <= page + 1; p += 1) {
      if (p > 1 && p < totalPages) push(p);
    }
    if (page < totalPages - 2) push("…");
    push(totalPages);
  }

  const buttonClass =
    "min-w-10 rounded-sm border border-neutral-200 bg-white px-3 py-2 text-sm text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50";
  const activeClass =
    "min-w-10 rounded-sm border border-primary-600 bg-primary-600 px-3 py-2 text-sm font-semibold text-white";

  return (
    <nav aria-label="Phân trang kết quả tìm kiếm" className="mt-6">
      <ul className="flex flex-wrap items-center gap-2">
        <li>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className={buttonClass}
          >
            Trước
          </button>
        </li>
        {pages.map((value, index) =>
          value === "…" ? (
            <li
              key={`ellipsis-${index}`}
              aria-hidden="true"
              className="px-1 text-sm text-neutral-500"
            >
              …
            </li>
          ) : (
            <li key={value}>
              <button
                type="button"
                aria-current={value === page ? "page" : undefined}
                onClick={() => onPageChange(value)}
                className={value === page ? activeClass : buttonClass}
              >
                {value}
              </button>
            </li>
          ),
        )}
        <li>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className={buttonClass}
          >
            Sau
          </button>
        </li>
      </ul>
    </nav>
  );
}
