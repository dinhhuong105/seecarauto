import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PermissionsModule } from "../permissions/permissions.module";
import { RbacModule } from "../rbac/rbac.module";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";

// UsersModule (M06-04, Pha 1) — the User Role Assignment & User
// Permission Exceptions endpoints. Imports RbacModule (PermissionsGuard,
// RbacService — reused, never re-implemented) and AuthModule
// (JwtAuthGuard). PermissionsModule is imported directly for DI:
// PermissionsGuard needs PermissionService, and RbacModule imports it
// but does not re-export it (same pattern as RolesModule — the plan's
// "PermissionsModule unneeded" was wrong; without it the app fails to
// boot with "can't resolve dependencies of the PermissionsGuard").
// PrismaService is @Global, so no PrismaModule import is needed.
// Exports UsersService so M06-05/M06-07 can reuse it if needed.
@Module({
  imports: [RbacModule, AuthModule, PermissionsModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
