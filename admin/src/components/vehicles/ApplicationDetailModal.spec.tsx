import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "../../lib/api-client";
import type {
  AdminApplicationDetail,
  AdminApplicationSummary,
} from "../../lib/vehicles-api";
import { ApplicationDetailModal } from "./ApplicationDetailModal";

// M04-04 Step 4 §3.4/§3.7 — detail counts via public detail, neutral
// label, load failure never renders 0, 404 handling; delete dialog
// hard-delete wording, both counts, counts-load-failure still allows
// confirm, 409 details verbatim, parent-changed on DELETE.

const SUMMARY: AdminApplicationSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  makeId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  makeName: "Toyota",
  makeSlug: "toyota",
  modelId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  modelName: "Vios",
  modelSlug: "vios",
  generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  generationName: "Thế hệ 2023",
  variantId: null,
  variantName: null,
  year: 2023,
  createdAt: "2026-12-12T01:00:00.000Z",
  updatedAt: "2026-12-12T02:00:00.000Z",
};

const DETAIL: AdminApplicationDetail = {
  ...SUMMARY,
  fitmentCount: 2,
  fitmentChangeLogCount: 3,
};

function mockClient(get: (url: string) => Promise<unknown>): ApiClient {
  return {
    request: vi.fn(),
    requestDetailed: vi.fn(),
    get: vi.fn(get),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as ApiClient;
}

const okGet = () => Promise.resolve({ data: DETAIL });

describe("ApplicationDetailModal", () => {
  it("shows summary + both counts with the neutral label", async () => {
    const client = mockClient(okGet);
    render(
      <ApplicationDetailModal
        open
        application={SUMMARY}
        client={client}
        onClose={vi.fn()}
        onNotFound={vi.fn()}
      />,
    );
    expect(
      await screen.findByText("Số bản ghi liên kết fitment"),
    ).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(
      screen.getByText("Số bản ghi lịch sử thay đổi fitment"),
    ).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(client.get).toHaveBeenCalledTimes(1);
    expect(client.get).toHaveBeenCalledWith(
      `/api/v1/vehicles/applications/${SUMMARY.id}`,
    );
  });

  it("load failure shows error + retry, never counts 0", async () => {
    const client = mockClient(() =>
      Promise.reject(new ApiError(503, "SERVICE_UNAVAILABLE", "Máy chủ bận.")),
    );
    render(
      <ApplicationDetailModal
        open
        application={SUMMARY}
        client={client}
        onClose={vi.fn()}
        onNotFound={vi.fn()}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Máy chủ bận.");
    expect(
      screen.queryByText("Số bản ghi liên kết fitment"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });

  it("404 reports not-found (page closes + reloads)", async () => {
    const onNotFound = vi.fn();
    const client = mockClient(() =>
      Promise.reject(new ApiError(404, "VEHICLE_NOT_FOUND", "Không tìm thấy.")),
    );
    render(
      <ApplicationDetailModal
        open
        application={SUMMARY}
        client={client}
        onClose={vi.fn()}
        onNotFound={onNotFound}
      />,
    );
    await waitFor(() => expect(onNotFound).toHaveBeenCalledTimes(1));
  });
});
