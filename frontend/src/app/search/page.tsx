import { redirect } from "next/navigation";
import { fetchSearchPage } from "./fetch-search.server";
import SearchPageController from "./SearchPageController";

/**
 * Search results page (M03-09 Step 3, plan §4.1, SSR).
 *
 * Server Component: reads the raw `searchParams` (a plain object in
 * Next 14.2.5 — NOT a Promise), hands them untouched to the server
 * helper, and renders by the single `SearchPageResult` contract:
 * guidance → input guidance (no controller); redirect → server
 * `redirect(canonicalUrl)` immediately (no fetch happened on that
 * branch); ready → the controller with the serializable props.
 * This file never normalises, never fetches directly, and never
 * imports `search-api.ts`/`search-utils.ts` — only the helper does.
 */

export const metadata = {
  robots: { index: false },
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: { [key: string]: string | string[] | undefined };
}) {
  const result = await fetchSearchPage(searchParams);

  if (result.kind === "redirect") {
    redirect(result.canonicalUrl);
  }

  if (result.kind === "guidance") {
    return (
      <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          Kết quả tìm kiếm
        </h1>
        <p className="mt-4 text-base text-slate-600">
          Nhập ít nhất 2 ký tự để tìm kiếm.
        </p>
      </main>
    );
  }

  const { normalizedParams } = result.props;
  const q = normalizedParams.q;
  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
      <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
        Kết quả tìm kiếm cho &quot;{q}&quot;
      </h1>
      <SearchPageController {...result.props} />
    </main>
  );
}
