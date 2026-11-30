import { IsString } from "class-validator";
import { validate } from "class-validator";
import { IsOptionalNonNullable } from "./optional-non-nullable.decorator";

// FIX-B2-01: `@IsOptionalNonNullable()` must skip validation only when
// the property is `undefined`; an explicit `null` fails with the
// `NOT_NULL` constraint (detail code `NOT_NULL`), and a present value
// still runs the other validators.
class TestDto {
  @IsOptionalNonNullable()
  @IsString()
  name?: string;
}

describe("IsOptionalNonNullable", () => {
  it("skips validation when the property is undefined", async () => {
    const dto = new TestDto();
    expect(await validate(dto)).toHaveLength(0);
  });

  it("fails when the property is explicitly null", async () => {
    const dto = new TestDto();
    dto.name = null as unknown as string;
    const errors = await validate(dto);
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe("name");
    expect(errors[0].constraints).toHaveProperty("NOT_NULL");
  });

  it("passes when the property is a valid value", async () => {
    const dto = new TestDto();
    dto.name = "E2E Bơm nước";
    expect(await validate(dto)).toHaveLength(0);
  });

  it("still runs the other validators for a present invalid value", async () => {
    const dto = new TestDto();
    dto.name = 42 as unknown as string;
    const errors = await validate(dto);
    expect(errors).toHaveLength(1);
    expect(errors[0].constraints).toHaveProperty("isString");
    expect(errors[0].constraints).not.toHaveProperty("NOT_NULL");
  });
});
