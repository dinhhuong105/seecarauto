import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PermissionsModule } from "../permissions/permissions.module";
import { QueueModule } from "../queue/queue.module";
import { RbacModule } from "../rbac/rbac.module";
import { RedisModule } from "../redis/redis.module";
import {
  AdminProductsController,
  IdentifiersController,
  ProductsController,
  VehicleApplicationProductsController,
} from "./products.controller";
import { ProductsService } from "./products.service";
import { PublicRateLimitGuard } from "./public-rate-limit.guard";

// ProductsModule (M03-01, Stage 2 B2) — the 10 Products endpoints (5
// admin + 2 public + M03-03: 2 identifier admin + 1 public lookup).
// Imports RbacModule (PermissionsGuard,
// RbacAuditService — reused, never re-implemented), AuthModule
// (JwtAuthGuard), PermissionsModule (PermissionService — RbacModule
// imports it but does not re-export it, so this module imports it
// directly for DI, same as RolesModule), RedisModule (CacheService,
// RateLimitService) and QueueModule (QueueRegistryService for
// catalog-sync enqueue). No guard, audit helper or search indexer of
// its own. Exports ProductsService so later product tasks (M03-02/03/04)
// can reuse it.
@Module({
  imports: [
    RbacModule,
    AuthModule,
    PermissionsModule,
    RedisModule,
    QueueModule,
  ],
  controllers: [
    AdminProductsController,
    ProductsController,
    IdentifiersController,
    VehicleApplicationProductsController,
  ],
  providers: [ProductsService, PublicRateLimitGuard],
  // PublicRateLimitGuard is exported so later public endpoints
  // (M03-02 categories/brands) reuse the same 100/min/IP guard
  // instead of duplicating it.
  exports: [ProductsService, PublicRateLimitGuard],
})
export class ProductsModule {}
