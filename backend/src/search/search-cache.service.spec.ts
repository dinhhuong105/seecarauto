import type { CacheService } from "../redis/cache.service";
import { SearchCacheService } from "./search-cache.service";

// SearchCacheService unit tests (M03-08, Step 2 plan §8.1 — FIX-05).
// The real contract (verified against CacheService, plan §1A):
// invalidateModule() returns the number of deleted keys (>= 0; 0 is
// still SUCCESS when the module is empty) and -1 is the ONLY failure
// value. Retry at most 3 times, only on -1, no sleep. Never throws.

function fakeCache(invalidateModule: jest.Mock): CacheService {
  return { invalidateModule } as unknown as CacheService;
}

describe("SearchCacheService.invalidateSearchCache", () => {
  it("returns true on first success (deleted >= 0, including 0)", async () => {
    const invalidateModule = jest.fn().mockResolvedValue(0);
    const service = new SearchCacheService(fakeCache(invalidateModule));
    await expect(service.invalidateSearchCache()).resolves.toBe(true);
    expect(invalidateModule).toHaveBeenCalledTimes(1);
    expect(invalidateModule).toHaveBeenCalledWith("search");
  });

  it("returns true when keys were deleted", async () => {
    const invalidateModule = jest.fn().mockResolvedValue(7);
    const service = new SearchCacheService(fakeCache(invalidateModule));
    await expect(service.invalidateSearchCache()).resolves.toBe(true);
    expect(invalidateModule).toHaveBeenCalledTimes(1);
  });

  it("retries only on -1 and succeeds on the second attempt", async () => {
    const invalidateModule = jest
      .fn()
      .mockResolvedValueOnce(-1)
      .mockResolvedValueOnce(3);
    const service = new SearchCacheService(fakeCache(invalidateModule));
    await expect(service.invalidateSearchCache()).resolves.toBe(true);
    expect(invalidateModule).toHaveBeenCalledTimes(2);
  });

  it("returns false after 3 failed attempts (-1 every time)", async () => {
    const invalidateModule = jest.fn().mockResolvedValue(-1);
    const service = new SearchCacheService(fakeCache(invalidateModule));
    await expect(service.invalidateSearchCache()).resolves.toBe(false);
    expect(invalidateModule).toHaveBeenCalledTimes(3);
  });

  it("returns false after exactly 1 attempt (NO retry) when invalidateModule throws (FIX-S2-R01-02 / FIX-05)", async () => {
    const invalidateModule = jest
      .fn()
      .mockRejectedValue(new Error("Redis down"));
    const service = new SearchCacheService(fakeCache(invalidateModule));
    await expect(service.invalidateSearchCache()).resolves.toBe(false);
    // An exception is NOT a -1: the settled contract retries only on
    // the -1 return value, so a throwing invalidateModule is called
    // exactly once.
    expect(invalidateModule).toHaveBeenCalledTimes(1);
  });
});
