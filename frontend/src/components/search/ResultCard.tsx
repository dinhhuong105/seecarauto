import type { ProductSummary } from "../../lib/search-api";
import { formatPriceVnd, matchTypeLabel } from "../../lib/search-utils";

/**
 * One search result card (M03-09 Step 3, plan §4.6).
 *
 * DISPLAY-ONLY (gate RQ-61): the product name is plain TEXT — there is
 * no `<a href="/products/...">` in this card, no "Add to cart" button,
 * no vehicle-fitment block, no rating/"sold" data. The card renders
 * exactly the values it receives, in the order `data[]` gives them
 * (AC-04F); it never re-sorts.
 */
export default function ResultCard({ product }: { product: ProductSummary }) {
  const badge = matchTypeLabel(product.matchType);
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-sm border border-neutral-200 bg-white">
      <div className="flex aspect-square items-center justify-center bg-neutral-100">
        {product.imageUrl !== null ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.imageUrl}
            alt={product.name}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="text-sm text-neutral-500">Chưa có ảnh</span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="line-clamp-2 text-base font-semibold leading-snug text-slate-900">
          {product.name}
        </h3>
        <p className="font-mono text-xs text-neutral-500">
          SKU {product.sku} · {product.brand.name}
        </p>
        <p className="text-base font-semibold text-primary-700">
          {formatPriceVnd(product.price)}
        </p>
        <p
          className={
            product.availabilityStatus === "IN_STOCK"
              ? "text-sm text-success-600"
              : "text-sm text-neutral-500"
          }
        >
          {product.availabilityStatus === "IN_STOCK" ? "Còn hàng" : "Hết hàng"}
        </p>
        {badge !== null ? (
          <p className="mt-1 inline-flex w-fit rounded-sm bg-primary-50 px-2 py-0.5 text-xs text-info-600">
            {badge}
          </p>
        ) : null}
      </div>
    </article>
  );
}
