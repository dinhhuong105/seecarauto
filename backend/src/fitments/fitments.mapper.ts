import type { Prisma } from "@prisma/client";
import { resolveYearSource, type YearSource } from "./provenance";

// Fitment -> API response (M04-05 Step 3, S3-FIX-01).

export const FITMENT_APPLICATION_SELECT = {
  id: true,
  makeId: true,
  modelId: true,
  generationId: true,
  variantId: true,
  year: true,
  updatedAt: true,
  make: { select: { name: true, slug: true } },
  model: { select: { name: true, slug: true } },
  generation: { select: { name: true } },
  variant: { select: { name: true } },
} as const;

export type FitmentApplicationRow = Prisma.VehicleApplicationGetPayload<{
  select: typeof FITMENT_APPLICATION_SELECT;
}>;

export interface FitmentApplicationView {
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
  yearSource: YearSource;
}

export function toFitmentApplication(
  row: FitmentApplicationRow,
): FitmentApplicationView {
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
    yearSource: resolveYearSource({
      id: row.id,
      makeSlug: row.make.slug,
      modelSlug: row.model.slug,
      generationId: row.generationId,
      variantId: row.variantId,
      year: row.year,
      updatedAt: row.updatedAt.toISOString(),
    }),
  };
}

export const FITMENT_SELECT = {
  id: true,
  productId: true,
  vehicleApplicationId: true,
  fitmentNote: true,
  createdAt: true,
  updatedAt: true,
  vehicleApplication: { select: FITMENT_APPLICATION_SELECT },
} as const;

export type FitmentRow = Prisma.ProductVehicleFitmentGetPayload<{
  select: typeof FITMENT_SELECT;
}>;

export interface FitmentItemView {
  id: string;
  productId: string;
  vehicleApplicationId: string;
  fitmentNote: string | null;
  createdAt: string;
  updatedAt: string;
  application: FitmentApplicationView;
}

export function toFitmentItem(row: FitmentRow): FitmentItemView {
  return {
    id: row.id,
    productId: row.productId,
    vehicleApplicationId: row.vehicleApplicationId,
    fitmentNote: row.fitmentNote,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    application: toFitmentApplication(row.vehicleApplication),
  };
}

export interface FitmentWarning {
  code: "GENERAL_YEAR_OVERLAP";
  modelId: string;
}

export const FITMENT_LOG_SELECT = {
  id: true,
  productId: true,
  vehicleApplicationId: true,
  action: true,
  changedByAdminId: true,
  createdAt: true,
  changedBy: { select: { username: true } },
  vehicleApplication: { select: FITMENT_APPLICATION_SELECT },
} as const;

export type FitmentLogRow = Prisma.FitmentChangeLogGetPayload<{
  select: typeof FITMENT_LOG_SELECT;
}>;

export interface FitmentLogItemView {
  id: string;
  productId: string;
  vehicleApplicationId: string;
  action: string;
  changedByAdminId: string;
  changedByName: string;
  createdAt: string;
  application: FitmentApplicationView;
}

export function toFitmentLogItem(row: FitmentLogRow): FitmentLogItemView {
  return {
    id: row.id,
    productId: row.productId,
    vehicleApplicationId: row.vehicleApplicationId,
    action: row.action,
    changedByAdminId: row.changedByAdminId,
    changedByName: row.changedBy.username,
    createdAt: row.createdAt.toISOString(),
    application: toFitmentApplication(row.vehicleApplication),
  };
}
