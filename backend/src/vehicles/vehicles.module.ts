import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PermissionsModule } from "../permissions/permissions.module";
import { RbacModule } from "../rbac/rbac.module";
import { RedisModule } from "../redis/redis.module";
import {
  AdminGenerationsController,
  GenerationsController,
} from "./generations.controller";
import { GenerationsService } from "./generations.service";
import { AdminMakesController, MakesController } from "./makes.controller";
import { MakesService } from "./makes.service";
import {
  AdminModelsController,
  ModelsController,
  VehiclePageController,
} from "./models.controller";
import { ModelsService } from "./models.service";
import {
  AdminVariantsController,
  VariantsController,
} from "./variants.controller";
import { VariantsService } from "./variants.service";
import {
  AdminApplicationsController,
  ApplicationsController,
} from "./applications.controller";
import { ApplicationsService } from "./applications.service";

// VehiclesModule (M04-01 Step 1c, Q-09 = A; M04-02 Step 1c adds
// models/generations/variants) — the Vehicles resource group under
// /vehicles/**, one permission module `vehicles.*`. Imports RbacModule
// (PermissionsGuard, RbacAuditService), AuthModule (JwtAuthGuard),
// PermissionsModule (PermissionService) and RedisModule (CacheService).
// Deliberately NO QueueModule: models/generations/variants never
// enqueue catalog-sync (same Q-06 = A as makes —
// CatalogSyncJobData.entityType has no vehicle entry and the Meili
// product doc does not embed them).
//
// Controller order matters (R-04): VehiclePageController is LAST —
// its GET /vehicles/{makeSlug}/{modelSlug} would otherwise swallow
// the literal `models`/`generations` segments. Express matches the
// resource routes first; the page controller only sees two-segment
// paths that are not under /vehicles/models or /vehicles/generations.

@Module({
  imports: [RbacModule, AuthModule, PermissionsModule, RedisModule],
  controllers: [
    AdminMakesController,
    MakesController,
    AdminModelsController,
    ModelsController,
    AdminGenerationsController,
    GenerationsController,
    AdminVariantsController,
    VariantsController,
    // M04-04 Step 3: applications BEFORE VehiclePageController
    // (R-04 literal segment).
    AdminApplicationsController,
    ApplicationsController,
    VehiclePageController,
  ],
  providers: [
    MakesService,
    ModelsService,
    GenerationsService,
    VariantsService,
    ApplicationsService,
  ],
  exports: [
    MakesService,
    ModelsService,
    GenerationsService,
    VariantsService,
    ApplicationsService,
  ],
})
export class VehiclesModule {}
