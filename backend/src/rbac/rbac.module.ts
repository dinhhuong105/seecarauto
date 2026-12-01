import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PermissionsModule } from "../permissions/permissions.module";
import { AuditLogsController } from "./audit-logs.controller";
import { AuditLogsService } from "./audit-logs.service";
import { RbacAuditService } from "./audit.service";
import { PermissionsGuard } from "./permissions.guard";
import { RbacService } from "./rbac.service";

// RbacModule (M02-06, RB-13) — the authorization foundation module.
// Imports PermissionsModule (shared resolve) and AuthModule (reuses
// JwtAuthGuard); provides PermissionsGuard, RbacAuditService and
// RbacService so M03–M07 modules can attach the guard and call the
// mutations. No circular dependency: neither PermissionsModule nor
// AuthModule imports RbacModule.
//
// M06-07 Step 2: the module also OWNS the audit-log read endpoint —
// AuditLogsController + AuditLogsService live here (plan Option 1),
// next to the audit writer helper, because the endpoint is the 12th
// RBAC endpoint (RB-15) and reuses exactly this module's guard and
// error types. No new module: the controller needs nothing a separate
// module would add (PrismaService is @Global).
@Module({
  imports: [PermissionsModule, AuthModule],
  controllers: [AuditLogsController],
  providers: [
    PermissionsGuard,
    RbacAuditService,
    RbacService,
    AuditLogsService,
  ],
  exports: [PermissionsGuard, RbacAuditService, RbacService],
})
export class RbacModule {}
