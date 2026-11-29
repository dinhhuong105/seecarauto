import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PermissionsModule } from "../permissions/permissions.module";
import { RbacModule } from "../rbac/rbac.module";
import { PermissionsCatalogController } from "./permissions-catalog.controller";
import { PermissionsCatalogService } from "./permissions-catalog.service";

// PermissionsCatalogModule (M06-03, Pha 1 — FIX-01/RB-13). A separate
// feature module: it imports AuthModule (JwtAuthGuard) + PermissionsModule
// (PermissionService) + RbacModule (PermissionsGuard) and owns exactly one
// controller. No controller is added to PermissionsModule (that module
// stays independent and must never import AuthModule); no second guard,
// audit helper or catalog service is created. No module cycle: none of
// the three imported modules imports this one.
@Module({
  imports: [RbacModule, AuthModule, PermissionsModule],
  controllers: [PermissionsCatalogController],
  providers: [PermissionsCatalogService],
})
export class PermissionsCatalogModule {}
