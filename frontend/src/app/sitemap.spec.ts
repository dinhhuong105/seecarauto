import { beforeEach, describe, expect, it, vi } from "vitest";
import sitemap from "./sitemap";

const mocks = vi.hoisted(() => ({ listVehicleMakes: vi.fn() }));

vi.mock("../lib/vehicles-api", () => ({
  listVehicleMakes: mocks.listVehicleMakes,
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sitemap (S4-C09)", () => {
  it("chỉ /, /vehicles và trang hãng — không model/năm khi chưa chứng minh có sản phẩm", async () => {
    mocks.listVehicleMakes.mockResolvedValue([
      { id: "1", name: "Toyota", slug: "toyota", logoUrl: null },
      { id: "2", name: "Hyundai", slug: "hyundai", logoUrl: null },
    ]);
    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);
    expect(urls).toHaveLength(4);
    expect(urls[0]).toMatch(/\/$/);
    expect(urls).toContainEqual(expect.stringMatching(/\/vehicles$/));
    expect(urls).toContainEqual(
      expect.stringMatching(/\/vehicles\/toyota$/),
    );
    expect(urls).toContainEqual(
      expect.stringMatching(/\/vehicles\/hyundai$/),
    );
    // No model pages, no query/year URLs.
    expect(urls.some((url) => url.includes("?"))).toBe(false);
    expect(
      urls.some((url) => /\/vehicles\/[^/]+\/[^/]+$/.test(url)),
    ).toBe(false);
  });

  it("API lỗi → vẫn trả entries tĩnh, không 500", async () => {
    mocks.listVehicleMakes.mockRejectedValue(new Error("down"));
    const entries = await sitemap();
    expect(entries).toHaveLength(2);
  });
});
