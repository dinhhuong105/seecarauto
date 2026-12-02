import { normalizeSearchCode, type ProductDocument } from "./search-document";

// matchType derivation (M03-08, Stage 1 AC-14, ADR-010).
// Pure function — no Nest, no Meilisearch. The match type is decided by
// STRING comparison against the fields that actually match the normalized
// query, NEVER by a hit's position/rank in the Meilisearch results
// (binding manager requirement, brief §11). Typo tolerance 0 on the code
// fields in the index settings is a second layer of defence; this
// function is the only thing that decides `matchType`.
//
// Priority (first match wins): SKU -> OEM -> MPN -> PART_NUMBER ->
// ALTERNATE_NUMBER -> NAME -> BRAND -> FUZZY (brief §6.1, API_SPEC §14).

export type MatchType =
  | "SKU_EXACT"
  | "OEM_EXACT"
  | "MPN_EXACT"
  | "PART_NUMBER_EXACT"
  | "ALTERNATE_NUMBER_EXACT"
  | "NAME"
  | "BRAND"
  | "FUZZY";

/** Lowercase + collapse whitespace — the name/brand comparison form. */
export function normalizeSearchName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().toLowerCase();
}

export function deriveMatchType(
  qNorm: string,
  qName: string,
  doc: ProductDocument,
): MatchType {
  // An empty normalized query must never match a code field: a code array
  // could contain "" and Array.includes("") would then return true.
  if (qNorm !== "") {
    if (qNorm === normalizeSearchCode(doc.sku)) return "SKU_EXACT";
    if (doc.oemCodes.includes(qNorm)) return "OEM_EXACT";
    if (doc.mpnCodes.includes(qNorm)) return "MPN_EXACT";
    if (doc.partCodes.includes(qNorm)) return "PART_NUMBER_EXACT";
    if (doc.alternateCodes.includes(qNorm)) return "ALTERNATE_NUMBER_EXACT";
  }
  if (qName !== "" && normalizeSearchName(doc.name).includes(qName)) {
    return "NAME";
  }
  if (qName !== "" && normalizeSearchName(doc.brandName).includes(qName)) {
    return "BRAND";
  }
  return "FUZZY";
}
