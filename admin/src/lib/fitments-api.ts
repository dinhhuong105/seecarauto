/**
 * Fitments API layer for the admin UI (M04-05 Step 4).
 * Contract: Step 3 backend `backend/src/fitments/*` (6 operations,
 * products.view/update, catalog 39). yearSource comes only from the
 * backend fitment/history payloads — the applications selector API
 * does not return it (S4-FIX-08) and the UI never infers a source.
 */

import type { ApiClient } from "./api-client";
import type { PaginationMeta } from "./vehicles-api";

export type YearSource = "NHTSA" | "VN" | "NHTSA_VN" | "GENERAL" | "UNKNOWN";

export const YEAR_SOURCE_LABELS: Record<YearSource, string> = {
  NHTSA: "NHTSA — Mỹ (năm đời xe)",
  VN: "Việt Nam (năm lưu hành)",
  NHTSA_VN: "Hai nguồn (năm đời xe + năm lưu hành)",
  GENERAL: "Cấu hình chung (không giới hạn năm)",
  UNKNOWN: "Chưa xác định nguồn",
};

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

export interface FitmentItem {
  id: string;
  productId: string;
  vehicleApplicationId: string;
  fitmentNote: string | null;
  createdAt: string;
  updatedAt: string;
  application: FitmentApplicationView;
}

export interface FitmentWarning {
  code: "GENERAL_YEAR_OVERLAP";
  modelId: string;
}

export interface AttachFitmentResult extends FitmentItem {
  warnings: FitmentWarning[];
}

export interface BulkAttachResult {
  requested: number;
  unique: number;
  attached: number;
  skipped: number;
  fitments: FitmentItem[];
  warnings: FitmentWarning[];
}

export interface DetachFitmentResult {
  deleted: true;
  productId: string;
  vehicleApplicationId: string;
}

export interface FitmentLogItem {
  id: string;
  productId: string;
  vehicleApplicationId: string;
  action: string;
  changedByAdminId: string;
  changedByName: string;
  createdAt: string;
  application: FitmentApplicationView;
}

export interface FitmentListResult {
  data: FitmentItem[];
  meta: PaginationMeta;
}

export interface FitmentLogListResult {
  data: FitmentLogItem[];
  meta: PaginationMeta;
}

export interface AttachFitmentInput {
  vehicleApplicationId: string;
  fitmentNote?: string | null;
  confirmGeneral?: boolean;
}

export interface BulkAttachInput {
  vehicleApplicationIds: string[];
  fitmentNote?: string | null;
  confirmGeneral?: boolean;
}

export const MAX_BULK_FITMENT_IDS = 500;
export const MAX_FITMENT_NOTE_LENGTH = 2000;

function pageQuery(page?: number, limit?: number): string {
  const query = new URLSearchParams();
  if (page !== undefined) query.set("page", String(page));
  if (limit !== undefined) query.set("limit", String(limit));
  const text = query.toString();
  return text ? `?${text}` : "";
}

export async function attachFitment(
  client: ApiClient,
  productId: string,
  input: AttachFitmentInput,
): Promise<AttachFitmentResult> {
  const result = await client.post<{ data: AttachFitmentResult }>(
    `/api/v1/admin/products/${productId}/fitments`,
    input,
  );
  return result.data;
}

export async function bulkAttachFitments(
  client: ApiClient,
  productId: string,
  input: BulkAttachInput,
): Promise<BulkAttachResult> {
  const result = await client.post<{ data: BulkAttachResult }>(
    `/api/v1/admin/products/${productId}/fitments/bulk`,
    input,
  );
  return result.data;
}

export async function detachFitment(
  client: ApiClient,
  productId: string,
  vehicleApplicationId: string,
): Promise<DetachFitmentResult> {
  const result = await client.delete<{ data: DetachFitmentResult }>(
    `/api/v1/admin/products/${productId}/fitments/${vehicleApplicationId}`,
  );
  return result.data;
}

export async function listProductFitments(
  client: ApiClient,
  productId: string,
  page = 1,
  limit = 20,
): Promise<FitmentListResult> {
  return client.get<FitmentListResult>(
    `/api/v1/admin/products/${productId}/fitments${pageQuery(page, limit)}`,
  );
}

export async function listApplicationFitments(
  client: ApiClient,
  applicationId: string,
  page = 1,
  limit = 20,
): Promise<FitmentListResult> {
  return client.get<FitmentListResult>(
    `/api/v1/admin/vehicles/applications/${applicationId}/fitments${pageQuery(page, limit)}`,
  );
}

export async function listFitmentChangeLogs(
  client: ApiClient,
  productId: string,
  page = 1,
  limit = 20,
): Promise<FitmentLogListResult> {
  return client.get<FitmentLogListResult>(
    `/api/v1/admin/products/${productId}/fitment-change-logs${pageQuery(page, limit)}`,
  );
}

export function describeFitmentApplication(
  application: FitmentApplicationView,
): string {
  const parts = [application.makeName, application.modelName];
  if (application.generationName) parts.push(application.generationName);
  if (application.variantName) parts.push(application.variantName);
  parts.push(
    application.year === null ? "cấu hình chung" : `năm xe ${application.year}`,
  );
  return parts.join(" · ");
}
