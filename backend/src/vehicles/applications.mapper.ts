import type { Prisma } from "@prisma/client";

// VehicleApplication -> API response (M04-04 Step 3, Plan Rev 03
// §3.1). Base view reuses the existing OpenAPI
// VehicleApplicationSummary flat shape (denormalized names, no
// nested objects); list items add createdAt/updatedAt, detail adds
// fitmentCount + fitmentChangeLogCount (D-13, F-01 counts).

export const APPLICATION_SELECT = {
  id: true,
  makeId: true,
  modelId: true,
  generationId: true,
  variantId: true,
  year: true,
  createdAt: true,
  updatedAt: true,
  make: { select: { name: true, slug: true } },
  model: { select: { name: true, slug: true } },
  generation: { select: { name: true } },
  variant: { select: { name: true } },
} as const;

export type VehicleApplicationRow = Prisma.VehicleApplicationGetPayload<{
  select: typeof APPLICATION_SELECT;
}>;

export interface VehicleApplicationSummaryView {
  id: string;
  makeId: string;
  makeName: string;
  makeSlug: string;
  modelId: string;
  modelName: string;
  modelSlug: string;
  generationId: string | null;
  generationName: string | null;
  variantId: string | null;
  variantName: string | null;
  year: number | null;
}

export interface VehicleApplicationListItemView extends VehicleApplicationSummaryView {
  createdAt: string;
  updatedAt: string;
}

export interface VehicleApplicationDetailView extends VehicleApplicationListItemView {
  fitmentCount: number;
  fitmentChangeLogCount: number;
}

export function toApplicationSummary(
  row: VehicleApplicationRow,
): VehicleApplicationSummaryView {
  return {
    id: row.id,
    makeId: row.makeId,
    makeName: row.make.name,
    makeSlug: row.make.slug,
    modelId: row.modelId,
    modelName: row.model.name,
    modelSlug: row.model.slug,
    generationId: row.generationId,
    generationName: row.generation?.name ?? null,
    variantId: row.variantId,
    variantName: row.variant?.name ?? null,
    year: row.year,
  };
}

export function toApplicationListItem(
  row: VehicleApplicationRow,
): VehicleApplicationListItemView {
  return {
    ...toApplicationSummary(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toApplicationDetail(
  row: VehicleApplicationRow,
  counts: { fitments: number; fitmentChangeLogs: number },
): VehicleApplicationDetailView {
  return {
    ...toApplicationListItem(row),
    fitmentCount: counts.fitments,
    fitmentChangeLogCount: counts.fitmentChangeLogs,
  };
}

/** Audit snapshot: the 5 U2 fields + id, no timestamps. */
export function toApplicationAuditSnapshot(row: {
  id: string;
  makeId: string;
  modelId: string;
  generationId: string | null;
  variantId: string | null;
  year: number | null;
}): Record<string, unknown> {
  return {
    id: row.id,
    makeId: row.makeId,
    modelId: row.modelId,
    generationId: row.generationId,
    variantId: row.variantId,
    year: row.year,
  };
}
