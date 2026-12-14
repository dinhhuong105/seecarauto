import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PermissionsModule } from "../permissions/permissions.module";
import { QueueModule } from "../queue/queue.module";
import { RbacModule } from "../rbac/rbac.module";
import { RedisModule } from "../redis/redis.module";
import {
  AdminApplicationFitmentsController,
  FitmentsController,
} from "./fitments.controller";
import { FitmentsService } from "./fitments.service";

// FitmentsModule (M04-05 Step 3) — 6 admin operations. Imports
// RbacModule (PermissionsGuard, RbacAuditService), AuthModule
// (JwtAuthGuard), PermissionsModule, RedisModule (CacheService) and
// QueueModule (catalog-sync enqueue after commit).
@Module({
  imports: [
    RbacModule,
    AuthModule,
    PermissionsModule,
    RedisModule,
    QueueModule,
  ],
  controllers: [FitmentsController, AdminApplicationFitmentsController],
  providers: [FitmentsService],
  exports: [FitmentsService],
})
export class FitmentsModule {}
