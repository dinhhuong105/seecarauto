import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate, type ValidationError } from "class-validator";
import { AssignRoleDto } from "./assign-role.dto";
import { UpdateUserPermissionsDto } from "./update-user-permissions.dto";

// DTO unit tests (M06-04, Stage 2 Pha 1).
//
// These tests lock the ValidationPipe behaviour of the two DTOs exactly as
// measured in plan §4a (verify-dto-design.ts, 35 cases). The pipe checks
// type/format ONLY when a field is present (@ValidateIf); presence of
// required fields is the service's job, so a missing field produces NO
// pipe error here — the service specs assert the REQUIRED details.
//
// The details[] mapping below is a verbatim copy of CONSTRAINT_CODES +
// toValidationDetails() from backend/src/app-setup.ts (kept in the spec
// only so the DTO assertions can speak in details[] terms). The
// authoritative proof of the real mapping is backend/test/users.e2e-spec.ts,
// which asserts the same details[] through the real HTTP pipe.

const CONSTRAINT_CODES: Record<string, string> = {
  isNotEmpty: "REQUIRED",
  isString: "INVALID_TYPE",
  minLength: "MIN_LENGTH",
  maxLength: "MAX_LENGTH",
  isUUID: "INVALID_FORMAT",
  isDefined: "REQUIRED",
};

type Detail = { field: string; code: string; message: string };

function toDetails(errors: ValidationError[]): Detail[] {
  const details: Detail[] = [];
  for (const error of errors) {
    const constraints = error.constraints ?? {};
    for (const constraint of Object.keys(constraints)) {
      details.push({
        field: error.property,
        code: CONSTRAINT_CODES[constraint] ?? constraint.toUpperCase(),
        message: constraints[constraint],
      });
    }
    if (error.children !== undefined && error.children.length > 0) {
      details.push(...toDetails(error.children));
    }
  }
  return details;
}

async function validateAssign(body: unknown): Promise<ValidationError[]> {
  return validate(plainToInstance(AssignRoleDto, body));
}

async function validateUpdate(body: unknown): Promise<ValidationError[]> {
  return validate(plainToInstance(UpdateUserPermissionsDto, body));
}

describe("AssignRoleDto (pipe)", () => {
  it("missing roleId: no pipe error (presence is the service's job)", async () => {
    expect(await validateAssign({})).toEqual([]);
  });

  it("roleId wrong type: exactly one INVALID_TYPE, bare leaf name", async () => {
    const details = toDetails(await validateAssign({ roleId: 42 }));
    expect(details).toEqual([
      { field: "roleId", code: "INVALID_TYPE", message: expect.any(String) },
    ]);
  });

  it("roleId bad-UUID string: no pipe error (format is assertUuidField's job)", async () => {
    expect(await validateAssign({ roleId: "not-a-uuid" })).toEqual([]);
  });

  it("roleId valid UUID: no error", async () => {
    expect(
      await validateAssign({ roleId: "11111111-1111-4111-8111-111111111111" }),
    ).toEqual([]);
  });
});

describe("UpdateUserPermissionsDto (pipe)", () => {
  it("missing permissions: no pipe error (presence is the service's job)", async () => {
    expect(await validateUpdate({})).toEqual([]);
  });

  it("permissions not an array: no pipe error, no NESTEDVALIDATION leak", async () => {
    expect(await validateUpdate({ permissions: "x" })).toEqual([]);
  });

  it("item granted wrong type: exactly one ISBOOLEAN, bare leaf name", async () => {
    const details = toDetails(
      await validateUpdate({
        permissions: [{ module: "products", action: "view", granted: "yes" }],
      }),
    );
    expect(details).toEqual([
      { field: "granted", code: "ISBOOLEAN", message: expect.any(String) },
    ]);
  });

  it("item granted missing: no pipe error (presence is the service's job)", async () => {
    expect(
      await validateUpdate({
        permissions: [{ module: "products", action: "view" }],
      }),
    ).toEqual([]);
  });

  it("item module wrong type: exactly one INVALID_TYPE, bare leaf name", async () => {
    const details = toDetails(
      await validateUpdate({
        permissions: [{ module: 42, action: "view", granted: true }],
      }),
    );
    expect(details).toEqual([
      { field: "module", code: "INVALID_TYPE", message: expect.any(String) },
    ]);
  });

  it("item granted null: no error (null deletes the override)", async () => {
    expect(
      await validateUpdate({
        permissions: [{ module: "products", action: "view", granted: null }],
      }),
    ).toEqual([]);
  });

  it("valid item: no error", async () => {
    expect(
      await validateUpdate({
        permissions: [{ module: "products", action: "view", granted: true }],
      }),
    ).toEqual([]);
  });
});
