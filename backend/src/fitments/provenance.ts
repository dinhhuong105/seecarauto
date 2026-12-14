import { createHash } from "node:crypto";
import { Logger } from "@nestjs/common";
import {
  PROVENANCE_ENTRIES,
  PROVENANCE_SNAPSHOT_HASH,
  type ProvenanceEntry,
} from "./provenance-data";

// Year-source provenance (M04-05 Step 3, S3-FIX-03). Identity
// snapshot: a label is only assigned when the application ID is in
// the generated snapshot AND its current tuple (makeSlug,
// modelSlug, year, generation/variant null) still matches the
// snapshot entry AND its updatedAt still equals the snapshot
// updatedAt (S3-RPT-FIX-03: edit-then-revert bumps updatedAt via
// Prisma @updatedAt, so the label is not regained). Admin-created,
// edited, or delete-recreated applications are UNKNOWN — never guess a source from names or
// year ranges. A corrupt snapshot degrades everything to UNKNOWN
// (logged) and never breaks attach/detach/list.

export type YearSource = "NHTSA" | "VN" | "NHTSA_VN" | "UNKNOWN" | "GENERAL";

export interface ProvenanceApplication {
  id: string;
  makeSlug: string;
  modelSlug: string;
  generationId: string | null;
  variantId: string | null;
  year: number | null;
  updatedAt: string;
}

const logger = new Logger("FitmentProvenance");

function buildIndex(
  entries: readonly ProvenanceEntry[],
  expectedHash: string,
): Map<string, ProvenanceEntry> | null {
  try {
    const canonical = JSON.stringify(
      entries.map(
        ([applicationId, makeSlug, modelSlug, year, source, updatedAt]) => ({
          applicationId,
          makeSlug,
          modelSlug,
          year,
          source,
          updatedAt,
        }),
      ),
    );
    const hash = createHash("sha256").update(canonical).digest("hex");
    if (hash !== expectedHash) {
      logger.error(
        "Provenance snapshot hash mismatch — all year sources UNKNOWN",
      );
      return null;
    }
    return new Map(entries.map((e) => [e[0], e]));
  } catch (error) {
    logger.error(
      `Provenance snapshot load failed — all year sources UNKNOWN: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

let cachedIndex: Map<string, ProvenanceEntry> | null | undefined;

function snapshotIndex(): Map<string, ProvenanceEntry> | null {
  if (cachedIndex === undefined) {
    cachedIndex = buildIndex(PROVENANCE_ENTRIES, PROVENANCE_SNAPSHOT_HASH);
  }
  return cachedIndex;
}

/** Pure resolver over an explicit index (unit-testable fallback). */
export function resolveYearSourceWithIndex(
  app: ProvenanceApplication,
  index: Map<string, ProvenanceEntry> | null,
): YearSource {
  if (app.year === null) return "GENERAL";
  if (app.generationId !== null || app.variantId !== null) return "UNKNOWN";
  if (index === null) return "UNKNOWN";
  const entry = index.get(app.id);
  if (entry === undefined) return "UNKNOWN";
  const [, makeSlug, modelSlug, year, source, updatedAt] = entry;
  if (
    makeSlug !== app.makeSlug ||
    modelSlug !== app.modelSlug ||
    year !== app.year ||
    updatedAt !== app.updatedAt
  ) {
    return "UNKNOWN";
  }
  if (source === "NHTSA" || source === "VN" || source === "NHTSA_VN") {
    return source;
  }
  return "UNKNOWN";
}

export function resolveYearSource(app: ProvenanceApplication): YearSource {
  return resolveYearSourceWithIndex(app, snapshotIndex());
}

/** Test hook: build an index from arbitrary entries/hash. */
export function buildProvenanceIndexForTest(
  entries: readonly ProvenanceEntry[],
  expectedHash: string,
): Map<string, ProvenanceEntry> | null {
  return buildIndex(entries, expectedHash);
}

export function provenanceSnapshotHashForTest(
  entries: readonly ProvenanceEntry[],
): string {
  const canonical = JSON.stringify(
    entries.map(
      ([applicationId, makeSlug, modelSlug, year, source, updatedAt]) => ({
        applicationId,
        makeSlug,
        modelSlug,
        year,
        source,
        updatedAt,
      }),
    ),
  );
  return createHash("sha256").update(canonical).digest("hex");
}
