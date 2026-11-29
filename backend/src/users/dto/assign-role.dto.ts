import { IsString, ValidateIf } from "class-validator";

// POST /users/{userId}/roles body (API_SPEC §11.6, OpenAPI
// assignRoleToUser). `roleId` is required; its UUID format is checked by
// RbacService.assertUuidField (not by @IsUUID() here — the global pipe's
// CONSTRAINT_CODES maps 'isUUID' but class-validator names the
// constraint 'isUuid', so a pipe @IsUUID() error would leak "ISUUID").
// Presence is checked by UsersService.assignRole (missing/null roleId ->
// exactly one detail { field: "roleId", code: "REQUIRED" }); the pipe
// only checks the TYPE when the field is present.
export class AssignRoleDto {
  @ValidateIf((o) => o.roleId !== undefined && o.roleId !== null)
  @IsString({ message: "roleId phải là chuỗi." })
  roleId!: string;
}
