import { CONTACT_PHONE } from "@seecarauto/shared";

/**
 * Empty results — state A only (M03-09 Step 3, plan §4.7, FR-040).
 *
 * Renders the 3 `suggestions` strings verbatim, in the order the API
 * returned them, plus the searched keyword, Zalo/hotline contact and
 * (when filters are active) a "clear filters" button. Never a blank
 * page. Only used for state A (§2.16 D1/D7/D10) — never for state B.
 * The button only emits `onClearFilters()` to the controller; this
 * component never touches the URL itself (FIX-S3-R01).
 */
export default function EmptyResults({
  q,
  suggestions,
  hasActiveFilters,
  onClearFilters,
}: {
  q: string;
  suggestions: string[];
  hasActiveFilters: boolean;
  onClearFilters: () => void;
}) {
  return (
    <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
      <p className="text-base text-slate-900">
        Không tìm thấy kết quả cho &quot;{q}&quot;.
      </p>
      {suggestions.length > 0 ? (
        <ul className="mt-4 list-disc pl-5 text-sm text-slate-600">
          {suggestions.map((suggestion) => (
            <li key={suggestion}>{suggestion}</li>
          ))}
        </ul>
      ) : null}
      <p className="mt-4 text-sm text-slate-600">
        Liên hệ Zalo{" "}
        <a
          className="font-semibold text-blue-700 underline"
          href="https://zalo.me/0886706338"
        >
          0886706338
        </a>{" "}
        hoặc hotline{" "}
        <a
          className="font-semibold text-blue-700 underline"
          href={`tel:${CONTACT_PHONE}`}
        >
          {CONTACT_PHONE}
        </a>
        .
      </p>
      {hasActiveFilters ? (
        <button
          type="button"
          onClick={onClearFilters}
          className="mt-4 rounded-sm bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          Xóa bộ lọc và tìm lại
        </button>
      ) : null}
    </div>
  );
}
