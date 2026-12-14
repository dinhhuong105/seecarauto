import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api-client";
import {
  YEAR_SOURCE_LABELS,
  attachFitment,
  bulkAttachFitments,
  detachFitment,
  listApplicationFitments,
  listFitmentChangeLogs,
  listProductFitments,
} from "./fitments-api";

function mockClient(impl: Partial<ApiClient>): ApiClient {
  return {
    request: vi.fn(),
    requestDetailed: vi.fn(),
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    ...impl,
  } as unknown as ApiClient;
}

const PRODUCT = "11111111-1111-4111-8111-111111111111";
const APP = "22222222-2222-4222-8222-222222222222";

describe("fitments-api", () => {
  it("attach posts to admin product fitments and unwraps data", async () => {
    const post = vi.fn().mockResolvedValue({ data: { id: "f1" } });
    const result = await attachFitment(mockClient({ post }), PRODUCT, {
      vehicleApplicationId: APP,
      confirmGeneral: true,
    });
    expect(post).toHaveBeenCalledWith(
      `/api/v1/admin/products/${PRODUCT}/fitments`,
      { vehicleApplicationId: APP, confirmGeneral: true },
    );
    expect(result).toEqual({ id: "f1" });
  });

  it("bulk posts ids to bulk endpoint", async () => {
    const post = vi.fn().mockResolvedValue({ data: { attached: 2 } });
    await bulkAttachFitments(mockClient({ post }), PRODUCT, {
      vehicleApplicationIds: [APP],
      fitmentNote: "TEST",
    });
    expect(post).toHaveBeenCalledWith(
      `/api/v1/admin/products/${PRODUCT}/fitments/bulk`,
      { vehicleApplicationIds: [APP], fitmentNote: "TEST" },
    );
  });

  it("detach deletes product/application pair", async () => {
    const del = vi.fn().mockResolvedValue({ data: { deleted: true } });
    await detachFitment(mockClient({ delete: del }), PRODUCT, APP);
    expect(del).toHaveBeenCalledWith(
      `/api/v1/admin/products/${PRODUCT}/fitments/${APP}`,
    );
  });

  it("list endpoints carry page/limit", async () => {
    const get = vi.fn().mockResolvedValue({ data: [], meta: {} });
    const client = mockClient({ get });
    await listProductFitments(client, PRODUCT, 2, 20);
    await listApplicationFitments(client, APP, 1, 20);
    await listFitmentChangeLogs(client, PRODUCT, 3, 20);
    expect(get.mock.calls.map((call) => call[0])).toEqual([
      `/api/v1/admin/products/${PRODUCT}/fitments?page=2&limit=20`,
      `/api/v1/admin/vehicles/applications/${APP}/fitments?page=1&limit=20`,
      `/api/v1/admin/products/${PRODUCT}/fitment-change-logs?page=3&limit=20`,
    ]);
  });

  it("has neutral labels for all five year sources", () => {
    expect(Object.keys(YEAR_SOURCE_LABELS).sort()).toEqual([
      "GENERAL",
      "NHTSA",
      "NHTSA_VN",
      "UNKNOWN",
      "VN",
    ]);
    expect(YEAR_SOURCE_LABELS.UNKNOWN).toContain("Chưa xác định");
  });
});
