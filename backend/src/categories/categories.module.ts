import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PermissionsModule } from "../permissions/permissions.module";
import { ProductsModule } from "../products/products.module";
import { QueueModule } from "../queue/queue.module";
import { RbacModule } from "../rbac/rbac.module";
import { RedisModule } from "../redis/redis.module";
import {
  AdminCategoriesController,
  CategoriesController,
} from "./categories.controller";
import { CategoriesService } from "./categories.service";

// CategoriesModule (M03-02 Step 2) — the 7 Categories endpoints (3
// admin mutations + 1 admin list + 3 public). Imports RbacModule
// (PermissionsGuard, RbacAuditService), AuthModule (JwtAuthGuard),
// PermissionsModule (PermissionService), RedisModule (CacheService),
// QueueModule (QueueRegistryService for catalog-sync enqueue) and
// ProductsModule (ProductsService for the sub-list delegation —
// GET /categories/{slug}/products is exactly GET /products with
// categorySlug fixed, API_SPEC §11.2; the public rate-limit guard
// comes from ProductsModule too).

@Module({
  imports: [
    RbacModule,
    AuthModule,
    PermissionsModule,
    RedisModule,
    QueueModule,
    ProductsModule,
  ],
  controllers: [AdminCategoriesController, CategoriesController],
  providers: [CategoriesService],
  exports: [CategoriesService],
})
export class CategoriesModule {}
