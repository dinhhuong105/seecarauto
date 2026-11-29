import { Type } from "class-transformer";
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  ValidateIf,
  ValidateNested,
} from "class-validator";

// One permission exception entry (OpenAPI PUT /users/{userId}/permissions
// item). `granted` is REQUIRED but nullable (GAP-03): true = allow,
// false = deny, null = delete the exception. No built-in decorator
// expresses "required but nullable" (@IsDefined rejects null,
// @IsNotEmpty rejects null), so the pipe only checks the TYPE when the
// field is present (non-null, non-undefined) and UsersService checks
// presence — missing granted -> exactly one detail
// { field: "permissions[i].granted", code: "REQUIRED" }.
export class UserPermissionEntryDto {
  @ValidateIf((o) => o.module !== undefined && o.module !== null)
  @IsString({ message: "Module phải là chuỗi." })
  @IsNotEmpty({ message: "Module là bắt buộc." })
  module!: string;

  @ValidateIf((o) => o.action !== undefined && o.action !== null)
  @IsString({ message: "Action phải là chuỗi." })
  @IsNotEmpty({ message: "Action là bắt buộc." })
  action!: string;

  @ValidateIf((o) => o.granted !== null && o.granted !== undefined)
  @IsBoolean({ message: "granted phải là boolean hoặc null." })
  granted!: boolean | null;
}

// PUT /users/{userId}/permissions body (API_SPEC §11.6, OpenAPI
// updateUserPermissionOverrides). The array REPLACES the whole exception
// state; an empty array deletes every exception. No @IsArray() here: the
// Array.isArray guard makes the pipe silent for a missing/null/non-array
// value, and UsersService returns exactly one REQUIRED / ISARRAY detail
// instead of the pipe's ISARRAY + NESTEDVALIDATION leak.
export class UpdateUserPermissionsDto {
  @ValidateIf((o) => Array.isArray(o.permissions))
  @ValidateNested({ each: true })
  @Type(() => UserPermissionEntryDto)
  permissions!: UserPermissionEntryDto[];
}
