import {
  ValidateIf,
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from "class-validator";

// Optional-but-not-nullable field (FIX-B2-01): skipped only when the
// property is `undefined` (absent); an explicit `null` fails validation
// with 400 VALIDATION_ERROR. Plain `@IsOptional()` treats `null` as
// optional and skips every following validator, so `null` reaches the
// service (which only checks `!== undefined`) and then Prisma —
// surfacing as 503 SERVICE_UNAVAILABLE instead of 400. Use this
// decorator for every DTO field that may be omitted but must never be
// `null`, EXCEPT `description` in PATCH (null clears the description)
// and the nullable issuer fields in POST identifiers (OpenAPI declares
// them `["string", "null"]`). The constraint name "NOT_NULL" becomes
// the Error Catalog detail code via the global exceptionFactory
// mapping (app-setup.ts), same pattern as `IsAbsent` / "FORBIDDEN".
// (Implemented with `registerDecorator` instead of the built-in
// `@IsNotNull()`: the installed class-validator does not export it.)
export function IsOptionalNonNullable(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    ValidateIf((o: Record<string, unknown>) => o[propertyName] !== undefined)(
      object,
      propertyName,
    );
    registerDecorator({
      name: "NOT_NULL",
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return value !== null;
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} không được là null.`;
        },
      },
    });
  };
}
