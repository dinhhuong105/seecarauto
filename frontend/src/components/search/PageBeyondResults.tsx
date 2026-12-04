/**
 * Page-beyond results — state B only (M03-09 Step 3, plan §4.8).
 *
 * Shown when `page > totalPages` with `data: []` (§2.16 D3). No FR-040
 * suggestions here, no "not found" wording, no silent redirect. The
 * button only emits `onGoToFirstPage()` to the controller; this
 * component never touches the URL itself (FIX-S3-R01).
 */
export default function PageBeyondResults({
  totalPages,
  onGoToFirstPage,
}: {
  totalPages: number;
  onGoToFirstPage: () => void;
}) {
  return (
    <div className="mt-6 rounded-sm border border-neutral-200 bg-white p-6">
      <p className="text-base text-slate-900">Trang này không còn kết quả.</p>
      <p className="mt-2 text-sm text-slate-600">Chỉ có {totalPages} trang.</p>
      <button
        type="button"
        onClick={onGoToFirstPage}
        className="mt-4 rounded-sm bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
      >
        Về trang 1
      </button>
    </div>
  );
}
