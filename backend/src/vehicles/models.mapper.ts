import type { Prisma } from "@prisma/client";

// VehicleModel -> API response (M04-02 Step 1c, OpenAPI VehicleModel).
// Exactly the schema fields (same discipline as MakesService's
// toMakeSummary — no createdAt/updatedAt in responses).
//
// NOTE (contract interpretation, Step 1c report): API_SPEC §10:240
// says getVehicleModel returns "kèm hãng" — but the OpenAPI
// VehicleModel schema has only `makeId`, no nested `make` object.
// This mapper follows the OpenAPI schema exactly (`makeId` is the
// link to the make); the make's own name/slug are reachable via
// GET /vehicles/makes/{slug}. The admin row shape is identical to
// the public shape (both expose makeId + isVisible).

export type VehicleModelRow = Prisma.VehicleModelGetPayload<{
  select: {
    id: true;
    makeId: true;
    name: true;
    slug: true;
    isVisible: true;
  };
}>;

export interface VehicleModelResponse {
  id: string;
  makeId: string;
  name: string;
  slug: string;
  isVisible: boolean;
}

export function toVehicleModelResponse(
  row: VehicleModelRow,
): VehicleModelResponse {
  return {
    id: row.id,
    makeId: row.makeId,
    name: row.name,
    slug: row.slug,
    isVisible: row.isVisible,
  };
}

/** Audit snapshot: business fields only, no timestamps (same shape
 *  as MakesService's toMakeAuditSnapshot). */
export function toVehicleModelAuditSnapshot(row: {
  id: string;
  makeId: string;
  name: string;
  slug: string;
  isVisible: boolean;
}): Record<string, unknown> {
  return {
    id: row.id,
    makeId: row.makeId,
    name: row.name,
    slug: row.slug,
    isVisible: row.isVisible,
  };
}
