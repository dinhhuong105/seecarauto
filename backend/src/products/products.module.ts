import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { QueueModule } from "../queue/queue.module";
import { RbacModule } from "../rbac/rbac.module";
import { RedisModule } from "../redis/redis.module";
import {
  AdminProductsController,
  ProductsController,
} from "./products.controller";
import { ProductsService } from "./products.service";
import { PublicRateLimitGuard } from "./public-rate-limit.guard";

// ProductsModule (M03-01, Stage 2 B2) — the 7 Products endpoints (5
// admin + 2 public). Imports RbacModule (PermissionsGuard,
// RbacAuditService — reused, never re-implemented), AuthModule
// (JwtAuthGuard), RedisModule (CacheService, RateLimitService) and
// QueueModule (QueueRegistryService for catalog-sync enqueue). No guard,
// audit helper or search indexer of its own. Exports ProductsService so
// later product tasks (M03-02/03/04) can reuse it.
@Module({
  imports: [RbacModule, AuthModule, RedisModule, QueueModule],
  controllers: [AdminProductsController, ProductsController],
  providers: [ProductsService, PublicRateLimitGuard],
  exports: [ProductsService],
})
export class ProductsModule {}
