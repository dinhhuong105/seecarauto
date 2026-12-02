import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import type { CatalogSyncJobData } from "../queue/queue-definitions";
import { ProductIndexService } from "./product-index.service";
import { SearchCacheService } from "./search-cache.service";

// catalog-sync consumer (M02-03) — the business side of the queue whose
// infrastructure + payload contract M02-02 provided (INT-004).
// Payload: { entityType: 'product' | 'category' | 'brand',
//            entityId, action: 'upsert' | 'delete', updatedAt }.
// The processor re-reads fresh data from PostgreSQL at process time, so a
// retried or stale job just re-indexes the current state — never resurrects
// deleted data and never creates duplicate documents (upsert is by primary
// key `id`). A product 'delete' removes it from the index; a product that no
// longer exists in PostgreSQL is also removed by the 'upsert' path.
// Payloads carry no credentials, tokens or PII (Task Brief §5, M02-02).
//
// After a successful sync (any entityType) the whole `search` cache
// module is invalidated (M03-08, Q-04 — shared invalidation point).
// The invalidation never throws and a failed invalidation must never
// fail this job, so the job still returns its success string.
@Injectable()
export class CatalogSyncProcessor {
  private readonly logger = new Logger(CatalogSyncProcessor.name);

  constructor(
    private readonly products: ProductIndexService,
    private readonly searchCache: SearchCacheService,
  ) {}

  async process(job: Job<CatalogSyncJobData>): Promise<string> {
    const { entityType, entityId, action } = job.data;
    this.logger.log(
      `catalog-sync job ${job.id}: ${entityType} ${entityId} ${action}`,
    );
    let result: string;
    if (entityType === "product") {
      if (action === "delete") {
        result = await this.products.deleteProduct(entityId);
      } else {
        result = await this.products.indexProduct(entityId);
      }
    } else if (entityType === "category") {
      const count = await this.products.syncCategory(entityId);
      result = `category-synced:${count}`;
    } else {
      const count = await this.products.syncBrand(entityId);
      result = `brand-synced:${count}`;
    }
    await this.searchCache.invalidateSearchCache();
    return result;
  }
}
