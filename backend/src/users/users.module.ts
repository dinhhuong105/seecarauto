import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { RbacModule } from "../rbac/rbac.module";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";

// UsersModule (M06-04, Pha 1) — the User Role Assignment & User
// Permission Exceptions endpoints. Imports RbacModule (PermissionsGuard,
// RbacService — reused, never re-implemented) and AuthModule
// (JwtAuthGuard). No guard, audit helper or mutation service of its own.
// PrismaService is @Global, so no PrismaModule import is needed.
// Exports UsersService so M06-05/M06-07 can reuse it if needed.
@Module({
  imports: [RbacModule, AuthModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
