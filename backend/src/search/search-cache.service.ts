import { Injectable, Logger } from "@nestjs/common";
import { CacheService } from "../redis/cache.service";

// Search cache invalidation (M03-08, Step 2 plan §5 — Q-04, FIX-05).
// The shared invalidation point for the whole `search` module: the
// catalog-sync processor calls this after a successful sync (any
// entityType), and the index rebuild calls it after a rebuild. M04 will
// reuse the same point when fitment changes (enqueue a catalog-sync
// product/upsert job, or inject this service directly).
//
// Contract (verified against CacheService, plan §1A — FIX-05):
// invalidateModule() returns the number of deleted keys (>= 0; 0 is
// still SUCCESS when the module is empty) and -1 is the ONLY failure
// value. Retry at most 3 times, only on -1, no sleep between attempts
// (same as the invalidateProductCache precedent). Never throws — the
// worst case of a failed invalidation is stale reads until the 60s TTL
// expires, and a failed invalidation must never fail a catalog-sync job.
const MAX_INVALIDATION_ATTEMPTS = 3;

@Injectable()
export class SearchCacheService {
  private readonly logger = new Logger(SearchCacheService.name);

  constructor(private readonly cache: CacheService) {}

  async invalidateSearchCache(): Promise<boolean> {
    for (let attempt = 1; attempt <= MAX_INVALIDATION_ATTEMPTS; attempt++) {
      let deleted: number;
      try {
        deleted = await this.cache.invalidateModule("search");
      } catch (error) {
        // FIX-S2-R01-02 / FIX-05: an exception is NOT a -1. Log and
        // return false WITHOUT retrying — the settled contract retries
        // only on the -1 return value. (In practice invalidateModule
        // never throws: deleteByPattern catches Redis errors and
        // returns -1. This branch is defensive, for a future
        // CacheService change.)
        this.logger.error(
          `Product search cache invalidation threw: ${error instanceof Error ? error.message : String(error)}`,
        );
        return false;
      }
      if (deleted >= 0) return true;
      this.logger.error(
        `Product search cache invalidation failed (attempt ${attempt}/${MAX_INVALIDATION_ATTEMPTS})`,
      );
    }
    this.logger.error(
      `Product search cache invalidation failed after ${MAX_INVALIDATION_ATTEMPTS} attempts — stale reads possible until TTL expiry`,
    );
    return false;
  }
}
