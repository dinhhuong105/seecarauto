import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { JwtAuthGuard, type RequestWithAdmin } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../rbac/permissions.guard";
import { RequirePermission } from "../rbac/require-permission.decorator";
import { AssignRoleDto } from "./dto/assign-role.dto";
import { UpdateUserPermissionsDto } from "./dto/update-user-permissions.dto";
import { UsersService } from "./users.service";

// Users endpoints (M06-04, Pha 1 — API_SPEC §11.6, OpenAPI RBAC).
// Every handler stacks JwtAuthGuard (authentication + adminAuthed rate
// limit, 300/min/account) + PermissionsGuard (@RequirePermission with
// exactly the code OpenAPI declares for the operation, §2.1). Success
// responses follow the INT-007 envelope: { data }. Errors follow the
// Error Catalog: { statusCode, message, error } (+ retryAfter / details
// where specified).
//
// Idempotency (F-2): POST re-assigning a role the account already has
// answers 200 (not 201) with no second audit row; DELETE removing a
// role the account does not have answers 204 with no audit row.
// No If-Match/ETag for PUT exceptions (GAP-03) — last-write-wins with
// the RbacService row lock; the audit row records who wrote last.
//
// Release gate (GAP-05, AC-13): DELETE + PUT deny are implemented and
// tested on this feature branch, but must NOT go live until M06-08
// completes Last-Super-Admin. No Last-Super-Admin logic exists here.
@ApiTags("Users")
@Controller("users")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post(":userId/roles")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("users.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Gán vai trò cho tài khoản admin" })
  @ApiResponse({ status: 201, description: "Vai trò đã gán" })
  @ApiResponse({
    status: 200,
    description: "Vai trò đã được gán trước đó (idempotent, không audit lần 2)",
  })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền users.update" })
  @ApiResponse({
    status: 404,
    description: "Tài khoản hoặc vai trò không tồn tại",
  })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async assignRole(
    @Param("userId") userId: string,
    @Body() body: AssignRoleDto,
    @Req() req: RequestWithAdmin,
    @Res({ passthrough: true }) res: Response,
  ) {
    const admin = requireAdmin(req);
    const result = await this.usersService.assignRole(
      userId,
      body,
      admin.userId,
    );
    res.status(result.changed ? 201 : 200);
    return { data: { userId: result.userId, roleId: result.roleId } };
  }

  @Delete(":userId/roles/:roleId")
  @HttpCode(204)
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("users.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Bỏ gán vai trò khỏi tài khoản admin" })
  @ApiResponse({ status: 204, description: "Đã bỏ gán vai trò" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({
    status: 403,
    description:
      "Không có quyền users.update hoặc thao tác khiến Super Admin cuối cùng mất quyền",
  })
  @ApiResponse({
    status: 404,
    description: "Tài khoản hoặc vai trò không tồn tại",
  })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async removeRole(
    @Param("userId") userId: string,
    @Param("roleId") roleId: string,
    @Req() req: RequestWithAdmin,
  ): Promise<void> {
    const admin = requireAdmin(req);
    await this.usersService.removeRole(userId, roleId, admin.userId);
  }

  @Get(":userId/permissions")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("users.view")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Ngoại lệ quyền theo tài khoản (admin)" })
  @ApiResponse({
    status: 200,
    description: "Ngoại lệ quyền của tài khoản",
  })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền users.view" })
  @ApiResponse({ status: 404, description: "Tài khoản không tồn tại" })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async getUserPermissions(@Param("userId") userId: string) {
    const data = await this.usersService.getUserPermissions(userId);
    return { data: { userId: data.userId, permissions: data.permissions } };
  }

  @Put(":userId/permissions")
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission("users.update")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Cập nhật ngoại lệ quyền theo tài khoản (admin)" })
  @ApiResponse({
    status: 200,
    description: "Ngoại lệ quyền sau khi cập nhật",
  })
  @ApiResponse({ status: 400, description: "Input không hợp lệ" })
  @ApiResponse({ status: 401, description: "Chưa đăng nhập" })
  @ApiResponse({ status: 403, description: "Không có quyền users.update" })
  @ApiResponse({ status: 404, description: "Tài khoản không tồn tại" })
  @ApiResponse({
    status: 429,
    description: "Vượt rate limit admin (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại",
        schema: { type: "string", example: "60" },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description:
      "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
    headers: {
      "Retry-After": {
        description: "Số giây nên chờ trước khi thử lại (mặc định 5)",
        schema: { type: "string", example: "5" },
      },
    },
  })
  async updateUserPermissions(
    @Param("userId") userId: string,
    @Body() body: UpdateUserPermissionsDto,
    @Req() req: RequestWithAdmin,
  ) {
    const admin = requireAdmin(req);
    const data = await this.usersService.updatePermissions(
      userId,
      body,
      admin.userId,
    );
    return { data: { userId: data.userId, permissions: data.permissions } };
  }
}

/** JwtAuthGuard guarantees this is set; defensive check for type safety. */
function requireAdmin(req: RequestWithAdmin) {
  const admin = req.admin;
  if (admin === undefined) {
    throw new Error("JwtAuthGuard did not attach admin");
  }
  return admin;
}
