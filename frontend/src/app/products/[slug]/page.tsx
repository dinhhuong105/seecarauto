import { revalidatePath } from "next/cache";
import Link from "next/link";
import { permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { CONTACT_PHONE, productUrl } from "@seecarauto/shared";
import { fetchProductPage } from "./fetch-product.server";
import ProductDetailView from "../../../components/search/ProductDetailView";
import SearchRetry from "../../../components/search/SearchRetry";

/**
 * Public product detail page (M03-10 Step 2, plan Rev 03 §4.2, SSR).
 *
 * Server Component: reads `params.slug` + `searchParams.from`, hands
 * them untouched to the server helper, and renders by the single
 * `FetchProductPageResult` contract:
 * redirect → `permanentRedirect(location)` immediately (308, FIX-02 —
 * no fetch happened on that branch beyond the helper's own call);
 * ready → ProductDetailView; not-found → not-found UI (no retry);
 * rate-limited → aria-live region (FIX-05) + SearchRetry;
 * error → generic error UI + SearchRetry (no countdown).
 * This file never fetches directly and never imports
 * `search-api.ts`/`search-utils.ts` — only the helper does.
 *
 * Retry = a server action that revalidates this product path; the
 * client never fetches product data itself (plan §3.2).
 */

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams: { [key: string]: string | string[] | undefined };
}): Promise<Metadata> {
  const result = await fetchProductPage(params.slug, searchParams.from);
  if (result.kind !== "ready") {
    // A product that cannot be shown is not indexed.
    return { robots: { index: false, follow: true } };
  }
  const { product } = result;
  // Canonical is built from the slug (the API canonical is always
  // null — GAP-06) and NEVER contains `from` (Q-01).
  const canonical = productUrl(product.slug);
  const firstImage = product.images.length > 0 ? product.images[0] : undefined;
  return {
    title: product.seo.title ?? product.name,
    description: product.seo.description ?? undefined,
    robots: { index: true, follow: true },
    alternates: { canonical },
    openGraph: {
      title: product.seo.title ?? product.name,
      description: product.seo.description ?? undefined,
      ...(firstImage !== undefined
        ? { images: [{ url: firstImage.imageUrl }] }
        : {}),
    },
  };
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams: { [key: string]: string | string[] | undefined };
}) {
  const result = await fetchProductPage(params.slug, searchParams.from);

  if (result.kind === "redirect") {
    permanentRedirect(result.location);
  }

  // Server action: re-fetch this product page (route refresh).
  // Passed to SearchRetry's onRetry — the client never fetches
  // product data itself.
  async function retryProductPage() {
    "use server";
    revalidatePath(`/products/${params.slug}`);
  }

  if (result.kind === "ready") {
    return (
      <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
        <ProductDetailView product={result.product} backUrl={result.backUrl} />
      </main>
    );
  }

  if (result.kind === "not-found") {
    return (
      <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          Không tìm thấy sản phẩm.
        </h1>
        <p className="mt-4 text-base text-slate-600">
          Sản phẩm không tồn tại hoặc chưa được đăng bán.
        </p>
        <p className="mt-4 text-base">
          <Link
            href={result.backUrl}
            className="font-semibold text-blue-700 underline"
          >
            ← Quay lại kết quả tìm kiếm
          </Link>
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
      </main>
    );
  }

  if (result.kind === "rate-limited") {
    return (
      <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
        {/*
          FIX-05: the live region is a SIBLING of SearchRetry, not
          inside it. Its text is rendered ONCE from the server's
          retryAfterSeconds and never updates while the countdown
          ticks (the ticking number lives in SearchRetry's own state,
          outside this region) — so a screen reader reads it once
          when the view appears, not every second.
        */}
        <p aria-live="polite" className="mt-6 text-base text-slate-900">
          Đã vượt giới hạn thao tác. Vui lòng chờ khoảng{" "}
          {result.retryAfterSeconds} giây rồi thử lại.
        </p>
        <SearchRetry
          retryAfterSeconds={result.retryAfterSeconds}
          label="Thử lại"
          onRetry={retryProductPage}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
      <p role="alert" className="mt-6 text-base text-slate-900">
        Đã xảy ra lỗi. Vui lòng thử lại sau.
      </p>
      <SearchRetry
        retryAfterSeconds={null}
        label="Thử lại"
        onRetry={retryProductPage}
      />
    </main>
  );
}
