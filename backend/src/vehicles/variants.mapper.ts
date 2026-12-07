import type { Prisma } from "@prisma/client";

// VehicleVariant -> API response (M04-02 Step 1c, plan §3.2).
// The OpenAPI VehicleVariant schema fields, PLUS `note` (see NOTE
// below). No createdAt/updatedAt (same discipline as
// MakesService's toMakeSummary).
//
// NOTE (contract gap, Step 1c report): `note` exists in plan §3.2
// and in schema.prisma (VehicleVariant.note) but NOT in the OpenAPI
// VehicleVariant schema / request bodies. The DTO accepts it and
// this mapper returns it, following the plan; ChatGPT rules on the
// OpenAPI gap in the Step 1c verdict. The admin row shape is
// identical to the public shape (both expose generationId +
// isVisible).

export type VehicleVariantRow = Prisma.VehicleVariantGetPayload<{
  select: {
    id: true;
    generationId: true;
    name: true;
    slug: true;
    note: true;
    isVisible: true;
  };
}>;

export interface VehicleVariantResponse {
  id: string;
  generationId: string;
  name: string;
  slug: string;
  note: string | null;
  isVisible: boolean;
}

export function toVehicleVariantResponse(
  row: VehicleVariantRow,
): VehicleVariantResponse {
  return {
    id: row.id,
    generationId: row.generationId,
    name: row.name,
    slug: row.slug,
    note: row.note,
    isVisible: row.isVisible,
  };
}

/** Audit snapshot: business fields only, no timestamps. */
export function toVehicleVariantAuditSnapshot(row: {
  id: string;
  generationId: string;
  name: string;
  slug: string;
  note: string | null;
  isVisible: boolean;
}): Record<string, unknown> {
  return {
    id: row.id,
    generationId: row.generationId,
    name: row.name,
    slug: row.slug,
    note: row.note,
    isVisible: row.isVisible,
  };
}
