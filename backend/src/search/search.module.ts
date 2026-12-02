import { Module, OnModuleInit } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import {
  QUEUE_NAMES,
  type CatalogSyncJobData,
} from "../queue/queue-definitions";
import { QueueModule } from "../queue/queue.module";
import { QueueRegistryService } from "../queue/queue.service";
import { CatalogSyncProcessor } from "./catalog-sync.processor";
import { MeilisearchService } from "./meilisearch.service";
import { ProductIndexService } from "./product-index.service";
import { SearchCacheService } from "./search-cache.service";
import { SearchController } from "./search.controller";
import { SearchService } from "./search.service";

// SearchModule (M02-03 platform + M03-08 Step 2 handlers) — Meilisearch
// client, index settings, product indexing, catalog-sync queue
// consumer, and the public GET /api/v1/search + /api/v1/search/suggest
// handlers (M03-08). SearchService + SearchCacheService are provided
// here; SearchCacheService is the shared invalidation point for the
// whole `search` module (Q-04 — called from the catalog-sync processor
// and from the index rebuild, reused by M04 for fitment changes).

// SearchModule (M02-03) — Meilisearch infrastructure + Product Index.
// Registers the catalog-sync BullMQ worker here (the queue itself is created
// by QueueModule.onModuleInit, which runs before this module's onModuleInit
// because QueueModule is imported earlier in AppModule).
@Module({
  imports: [PrismaModule, QueueModule],
  controllers: [SearchController],
  providers: [
    MeilisearchService,
    ProductIndexService,
    CatalogSyncProcessor,
    SearchService,
    SearchCacheService,
  ],
  exports: [MeilisearchService, ProductIndexService],
})
export class SearchModule implements OnModuleInit {
  constructor(
    private readonly queues: QueueRegistryService,
    private readonly processor: CatalogSyncProcessor,
  ) {}

  onModuleInit(): void {
    this.queues.registerWorker<CatalogSyncJobData>(
      QUEUE_NAMES.catalogSync,
      (job) => this.processor.process(job),
    );
  }
}
