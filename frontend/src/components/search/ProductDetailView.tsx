"use client";

import { useState } from "react";
import Link from "next/link";
import { CONTACT_PHONE } from "@seecarauto/shared";
import type { ProductDetail } from "../../lib/search-api";
import { formatPriceVnd } from "../../lib/search-utils";

/**
 * Product detail view (M03-10 Step 2, plan §4.3).
 *
 * Presentational, server-rendered: receives exactly what the API
 * returned — renders only real data, never invents text, price,
 * specs or stock numbers. A client component ONLY because the
 * gallery keeps the selected-image state (plan §6.1); it never
 * fetches. The gallery is the only stateful part.
 *
 * Renders: back link, gallery, name (the only <h1>), SKU · brand,
 * category (plain text — NO link, routes /brands/<slug> and
 * /parts/<slug> have NO OWNER), price, availability, description
 * (only when non-null), identifiers (only when non-empty), contact.
 *
 * NEVER renders: specifications (GAP-01 — always []), fitments /
 * fitmentNotice / vehicleApplicationId (GAP-07 / Q-02 DECIDED —
 * FR-039 gate closed), cart/checkout buttons, rating/sold count,
 * original price, `normalizedValue` or issuer UUIDs.
 */

/** Identifier type labels (plan §4.3). Unknown types fall back to the raw type string. */
const IDENTIFIER_LABELS: Record<string, string> = {
  OEM_NUMBER: "Mã OEM",
  MANUFACTURER_PART_NUMBER: "Mã nhà sản xuất",
  PART_NUMBER: "Mã phụ tùng",
  ALTERNATE_NUMBER: "Mã thay thế",
};

export default function ProductDetailView({
  product,
  backUrl,
}: {
  product: ProductDetail;
  backUrl: string;
}) {
  // Smallest displayOrder first (plan §6.1); the API already sorts,
  // but the view does not trust the order it receives.
  const images = [...product.images].sort(
    (a, b) => a.displayOrder - b.displayOrder,
  );
  const [selectedIndex, setSelectedIndex] = useState(0);
  const mainImage = images[selectedIndex] ?? null;

  return (
    <div>
      <p className="mb-6 text-base">
        <Link href={backUrl} className="font-semibold text-blue-700 underline">
          ← Quay lại kết quả tìm kiếm
        </Link>
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          {mainImage !== null ? (
            <>
              <div className="flex aspect-square items-center justify-center overflow-hidden rounded-sm bg-neutral-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={mainImage.imageUrl}
                  alt={mainImage.altText ?? product.name}
                  className="h-full w-full object-cover"
                />
              </div>
              {images.length > 1 ? (
                <div className="mt-3 flex gap-2">
                  {images.map((image, index) => (
                    <button
                      key={image.id}
                      type="button"
                      aria-label={`Xem ảnh ${index + 1}`}
                      aria-pressed={index === selectedIndex}
                      onClick={() => setSelectedIndex(index)}
                      className={
                        index === selectedIndex
                          ? "h-16 w-16 overflow-hidden rounded-sm ring-2 ring-primary-600"
                          : "h-16 w-16 overflow-hidden rounded-sm ring-1 ring-neutral-200"
                      }
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={image.imageUrl}
                        alt={image.altText ?? product.name}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex aspect-square items-center justify-center rounded-sm bg-neutral-100">
              <span className="text-sm text-neutral-500">Chưa có ảnh</span>
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold leading-snug text-slate-900 sm:text-3xl">
            {product.name}
          </h1>
          <p className="font-mono text-xs text-neutral-500">
            SKU {product.sku} · {product.brand.name}
          </p>
          <p className="text-sm text-slate-600">{product.category.name}</p>
          <p className="text-xl font-semibold text-primary-700">
            {formatPriceVnd(product.price)}
          </p>
          <p
            className={
              product.availabilityStatus === "IN_STOCK"
                ? "text-sm text-success-600"
                : "text-sm text-neutral-500"
            }
          >
            {product.availabilityStatus === "IN_STOCK"
              ? "Còn hàng"
              : "Hết hàng"}
          </p>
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
        </div>
      </div>
      {product.description !== null ? (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-900">Mô tả</h2>
          <p className="mt-2 whitespace-pre-line text-base text-slate-600">
            {product.description}
          </p>
        </section>
      ) : null}
      {product.identifiers.length > 0 ? (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-900">Mã định danh</h2>
          <ul className="mt-2 list-disc pl-5 text-base text-slate-600">
            {product.identifiers.map((identifier) => (
              <li key={identifier.id}>
                {IDENTIFIER_LABELS[identifier.identifierType] ??
                  identifier.identifierType}
                : {identifier.identifierValue}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
