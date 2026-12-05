/**
 * Loading skeleton for /products/[slug] (M03-10 Step 2, plan §4.2,
 * Q-06 DECIDED: the detail page HAS a loading view).
 *
 * Minimal: one image block + 3 text lines. No fetch, no real data.
 */
export default function Loading() {
  return (
    <main
      className="mx-auto min-h-screen max-w-5xl px-4 py-12"
      aria-busy="true"
      data-testid="product-loading-skeleton"
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="aspect-square animate-pulse rounded-sm bg-neutral-200" />
        <div className="flex flex-col gap-3">
          <div className="h-8 animate-pulse rounded-sm bg-neutral-200" />
          <div className="h-5 w-2/3 animate-pulse rounded-sm bg-neutral-200" />
          <div className="h-5 w-1/3 animate-pulse rounded-sm bg-neutral-200" />
        </div>
      </div>
    </main>
  );
}
