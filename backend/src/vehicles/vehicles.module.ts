import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PermissionsModule } from "../permissions/permissions.module";
import { RbacModule } from "../rbac/rbac.module";
import { RedisModule } from "../redis/redis.module";
import { AdminMakesController, MakesController } from "./makes.controller";
import { MakesService } from "./makes.service";

// VehiclesModule (M04-01 Step 1c, Q-09 = A) — the Vehicles resource
// group under /vehicles/**, one permission module `vehicles.*`. Makes
// live here first; models/generations/variants/applications join the
// same module in M04-02/M04-04. Imports RbacModule
// (PermissionsGuard, RbacAuditService), AuthModule (JwtAuthGuard),
// PermissionsModule (PermissionService) and RedisModule (CacheService).
// Deliberately NO QueueModule: makes never enqueue catalog-sync
// (Q-06 = A — CatalogSyncJobData.entityType has no "make").

@Module({
  imports: [RbacModule, AuthModule, PermissionsModule, RedisModule],
  controllers: [AdminMakesController, MakesController],
  providers: [MakesService],
  exports: [MakesService],
})
export class VehiclesModule {}
