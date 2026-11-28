"use client";

import { Button } from "@seecarauto/ui";
import {
  AVAILABILITY_LABELS,
  PRODUCT_STATUS_BADGE_CLASSES,
  PRODUCT_STATUS_LABELS,
  formatVnd,
  type AdminProductSummary,
  type AvailabilityStatus,
  type ProductStatus,
} from "../../lib/products-api";

/**
 * Admin product table (M03-01 B3-01, wireframe §3, Table §5.7).
 * Local component for products only — not a shared primitive.
 * Rows show `AdminProductSummary.status` exactly as the API returns it.
 * Row click opens the detail page; the per-row delete button stops
 * propagation so it never navigates. Delete renders only when the
 * account may delete (canDelete) — never a locked/greyed button.
 *
 * Responsive (B3-05/AC-11): below the `md` breakpoint only Sản phẩm,
 * Giá and Trạng thái are shown — SKU, Thương hiệu, Danh mục, Tình
 * trạng and the per-row delete action are hidden. An 8-column table
 * cannot fit a 390px viewport: its min-content width expands Chrome's
 * layout viewport (measured 672px) even inside `overflow-x-auto`, so
 * the page itself scrolls horizontally. Delete stays available on the
 * edit page, and brand/category/availability are shown there too.
 * The 720px min-width therefore applies only at `md` and above.
 */
export function ProductTable({
  products,
  canDelete,
  onRowClick,
  onDelete,
}: {
  products: AdminProductSummary[];
  canDelete: boolean;
  onRowClick: (product: AdminProductSummary) => void;
  onDelete: (product: AdminProductSummary) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-md border border-neutral-200 bg-white">
      <table className="w-full border-collapse text-left md:min-w-[720px]">
        <thead>
          <tr className="border-b border-neutral-200 bg-neutral-50 text-body-sm font-semibold text-neutral-900">
            <th scope="col" className="px-4 py-3">
              Sản phẩm
            </th>
            <th scope="col" className="hidden px-4 py-3 md:table-cell">
              SKU
            </th>
            <th scope="col" className="hidden px-4 py-3 md:table-cell">
              Thương hiệu
            </th>
            <th scope="col" className="hidden px-4 py-3 md:table-cell">
              Danh mục
            </th>
            <th scope="col" className="px-4 py-3 text-right">
              Giá
            </th>
            <th scope="col" className="hidden px-4 py-3 md:table-cell">
              Tình trạng
            </th>
            <th scope="col" className="px-4 py-3">
              Trạng thái
            </th>
            {canDelete ? (
              <th scope="col" className="hidden px-4 py-3 md:table-cell">
                <span className="sr-only">Thao tác</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {products.map((product) => (
            <tr
              key={product.id}
              data-testid={`product-row-${product.id}`}
              onClick={() => onRowClick(product)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onRowClick(product);
              }}
              tabIndex={0}
              className="cursor-pointer border-b border-neutral-200 last:border-b-0 hover:bg-neutral-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500"
            >
              <td className="px-4 py-3">
                <p className="font-medium text-neutral-900">{product.name}</p>
                <p className="text-caption text-neutral-500">{product.slug}</p>
              </td>
              <td className="hidden px-4 py-3 font-mono text-body-sm text-neutral-900 md:table-cell">
                {product.sku}
              </td>
              <td className="hidden px-4 py-3 text-body-sm text-neutral-900 md:table-cell">
                {product.brand.name}
              </td>
              <td className="hidden px-4 py-3 text-body-sm text-neutral-900 md:table-cell">
                {product.category.name}
              </td>
              <td className="px-4 py-3 text-right text-body-sm font-medium text-neutral-900">
                {formatVnd(product.price)}
              </td>
              <td className="hidden px-4 py-3 text-body-sm text-neutral-900 md:table-cell">
                {AVAILABILITY_LABELS[
                  product.availabilityStatus as AvailabilityStatus
                ] ?? product.availabilityStatus}
              </td>
              <td className="px-4 py-3">
                <span
                  className={`inline-block rounded-full px-2 py-0.5 text-caption font-medium ${PRODUCT_STATUS_BADGE_CLASSES[product.status as ProductStatus] ?? "bg-neutral-100 text-neutral-900"}`}
                >
                  {PRODUCT_STATUS_LABELS[product.status as ProductStatus] ??
                    product.status}
                </span>
              </td>
              {canDelete ? (
                <td className="hidden px-4 py-3 md:table-cell">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Xóa ${product.name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(product);
                    }}
                  >
                    Xóa
                  </Button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
