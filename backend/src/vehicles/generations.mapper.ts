import type { Prisma } from "@prisma/client";

// VehicleGeneration -> API response (M04-02 Step 1c, OpenAPI
// VehicleGeneration). Exactly the schema fields (same discipline
// as MakesService's toMakeSummary — no createdAt/updatedAt).
// `yearTo: null` means the generation is still in production. The
// admin row shape is identical to the public shape (both expose
// modelId + isVisible).

export type VehicleGenerationRow = Prisma.VehicleGenerationGetPayload<{
  select: {
    id: true;
    modelId: true;
    name: true;
    slug: true;
    yearFrom: true;
    yearTo: true;
    isVisible: true;
  };
}>;

export interface VehicleGenerationResponse {
  id: string;
  modelId: string;
  name: string;
  slug: string;
  yearFrom: number;
  yearTo: number | null;
  isVisible: boolean;
}

export function toVehicleGenerationResponse(
  row: VehicleGenerationRow,
): VehicleGenerationResponse {
  return {
    id: row.id,
    modelId: row.modelId,
    name: row.name,
    slug: row.slug,
    yearFrom: row.yearFrom,
    yearTo: row.yearTo,
    isVisible: row.isVisible,
  };
}

/** Audit snapshot: business fields only, no timestamps. */
export function toVehicleGenerationAuditSnapshot(row: {
  id: string;
  modelId: string;
  name: string;
  slug: string;
  yearFrom: number;
  yearTo: number | null;
  isVisible: boolean;
}): Record<string, unknown> {
  return {
    id: row.id,
    modelId: row.modelId,
    name: row.name,
    slug: row.slug,
    yearFrom: row.yearFrom,
    yearTo: row.yearTo,
    isVisible: row.isVisible,
  };
}
