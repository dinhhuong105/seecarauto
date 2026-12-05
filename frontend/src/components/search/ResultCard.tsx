import Link from "next/link";
import { productUrl } from "@seecarauto/shared";
import type { ProductSummary } from "../../lib/search-api";
import { formatPriceVnd, matchTypeLabel } from "../../lib/search-utils";

/**
 * One search result card (M03-09 Step 3, plan §4.6; click-through
 * added in M03-10 Step 3, plan §4.4).
 *
 * DISPLAY-ONLY except for the product link (gate RQ-61(a) DECIDED):
 * the image and the product name are links to the product detail
 * page (`/products/<slug>?from=<current /search URL>` when `backUrl`
 * is given, plain `/products/<slug>` otherwise). No "Add to cart"
 * button, no vehicle-fitment block, no rating/"sold" data. The card
 * renders exactly the values it receives, in the order `data[]`
 * gives them (AC-04F); it never re-sorts.
 */
export default function ResultCard({
  product,
  backUrl,
}: {
  product: ProductSummary;
  /** Current /search URL, passed down from the controller (Step 3). */
  backUrl?: string;
}) {
  const badge = matchTypeLabel(product.matchType);
  const href =
    backUrl !== undefined
      ? `${productUrl(product.slug)}?from=${encodeURIComponent(backUrl)}`
      : productUrl(product.slug);
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-sm border border-neutral-200 bg-white">
      <Link href={href} className="block">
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
      </Link>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="line-clamp-2 text-base font-semibold leading-snug text-slate-900">
          <Link href={href}>{product.name}</Link>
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
