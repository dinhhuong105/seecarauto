import type { Metadata } from "next";
import { SITE_NAME } from "@seecarauto/shared";

/**
 * SEO helpers for the public vehicle pages (M04-07 Step 4, S4-C09).
 * Canonical is always the query-free path; any URL carrying a query
 * (?year=, filters, page…) is noindex so thin/filtered variants never
 * compete with the canonical page.
 */

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://seecarauto.vercel.app"
).replace(/\/$/, "");

export function hasSearchQuery(raw: {
  [key: string]: string | string[] | undefined;
}): boolean {
  return Object.values(raw).some(
    (value) =>
      value !== undefined && !(Array.isArray(value) && value.length === 0),
  );
}

function vehicleMetadata(input: {
  title: string;
  description: string;
  canonicalPath: string;
  hasQuery: boolean;
  // M07-S4-FIX-SEO-01: thin pages (model pages without proven
  // products) stay noindex by default; canonical is unchanged.
  forceNoindex?: boolean;
}): Metadata {
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical: input.canonicalPath },
    robots: { index: !input.hasQuery && !input.forceNoindex, follow: true },
    openGraph: {
      title: input.title,
      description: input.description,
      url: input.canonicalPath,
      siteName: SITE_NAME,
      locale: "vi_VN",
      type: "website",
    },
  };
}

export function vehiclesIndexMetadata(hasQuery: boolean): Metadata {
  return vehicleMetadata({
    title: `Phụ tùng ô tô theo hãng xe | ${SITE_NAME}`,
    description:
      "Chọn hãng xe, dòng xe và năm xe để xem phụ tùng ô tô phù hợp tại SeeCar Auto. SĐT/Zalo: 0886706338.",
    canonicalPath: "/vehicles",
    hasQuery,
  });
}

export function vehicleMakeMetadata(input: {
  makeName: string;
  makeSlug: string;
  hasQuery: boolean;
}): Metadata {
  return vehicleMetadata({
    title: `Phụ tùng ô tô ${input.makeName} theo dòng xe | ${SITE_NAME}`,
    description: `Chọn dòng xe ${input.makeName} và năm xe để xem phụ tùng ô tô phù hợp tại SeeCar Auto. SĐT/Zalo: 0886706338.`,
    canonicalPath: `/vehicles/${input.makeSlug}`,
    hasQuery: input.hasQuery,
  });
}

export function vehicleModelMetadata(input: {
  makeName: string;
  modelName: string;
  makeSlug: string;
  modelSlug: string;
  hasQuery: boolean;
}): Metadata {
  return vehicleMetadata({
    title: `Phụ tùng ô tô ${input.makeName} ${input.modelName} | ${SITE_NAME}`,
    description: `Phụ tùng ô tô cho ${input.makeName} ${input.modelName} theo năm xe tại SeeCar Auto. SĐT/Zalo: 0886706338.`,
    canonicalPath: `/vehicles/${input.makeSlug}/${input.modelSlug}`,
    hasQuery: input.hasQuery,
    // Thin-content guard: no endpoint proves this model has
    // PUBLISHED fitment products yet, so model pages are noindex
    // by default (canonical kept). Revisit when that proof exists.
    forceNoindex: true,
  });
}
