import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import {
  CreateApplicationDto,
  CreateGeneralApplicationDto,
  UpdateApplicationDto,
} from "./dto/application.dto";

const UUID = "11111111-1111-4111-8111-111111111111";
const UUID2 = "22222222-2222-4222-8222-222222222222";

async function errors(cls: never, body: Record<string, unknown>) {
  const dto = plainToInstance(cls, body);
  const errs = await validate(dto as object);
  return errs.map((e) => e.property);
}

describe("T3-U-01 application DTO validation", () => {
  it("create fitment valid", async () => {
    expect(
      await errors(CreateApplicationDto as never, {
        makeId: UUID,
        modelId: UUID2,
        year: 2020,
      }),
    ).toEqual([]);
  });
  it.each([
    [{ modelId: UUID2, year: 2020 }, "makeId"],
    [{ makeId: UUID, year: 2020 }, "modelId"],
    [{ makeId: UUID, modelId: UUID2 }, "year"],
    [{ makeId: "nope", modelId: UUID2, year: 2020 }, "makeId"],
    [{ makeId: UUID, modelId: UUID2, year: 1899 }, "year"],
    [{ makeId: UUID, modelId: UUID2, year: 2101 }, "year"],
    [{ makeId: UUID, modelId: UUID2, year: 2020.5 }, "year"],
    [
      { makeId: UUID, modelId: UUID2, year: 2020, generationId: "x" },
      "generationId",
    ],
  ])("rejects %j on %s", async (body, field) => {
    expect(await errors(CreateApplicationDto as never, body)).toContain(field);
  });

  it.each(["generationId", "variantId", "year"])(
    "general %s absent/null pass, non-null rejected (V-04)",
    async (field) => {
      const base = { makeId: UUID, modelId: UUID2 };
      expect(await errors(CreateGeneralApplicationDto as never, base)).toEqual(
        [],
      );
      expect(
        await errors(CreateGeneralApplicationDto as never, {
          ...base,
          [field]: null,
        }),
      ).toEqual([]);
      const value = field === "year" ? 2020 : UUID;
      expect(
        await errors(CreateGeneralApplicationDto as never, {
          ...base,
          [field]: value,
        }),
      ).toContain(field);
    },
  );
});

describe("T3-U-02 PATCH DTO absent vs null", () => {
  it("generationId/variantId null pass DTO (clear), absent passes", async () => {
    expect(await errors(UpdateApplicationDto as never, {})).toEqual([]);
    expect(
      await errors(UpdateApplicationDto as never, {
        generationId: null,
        variantId: null,
      }),
    ).toEqual([]);
  });
  it("year null passes DTO to service D-07 rejection (not dropped)", async () => {
    const dto = plainToInstance(UpdateApplicationDto, { year: null });
    expect(await validate(dto)).toEqual([]);
    expect(Object.prototype.hasOwnProperty.call(dto, "year")).toBe(true);
    expect(dto.year).toBeNull();
  });
  it("invalid uuid/year rejected", async () => {
    expect(
      await errors(UpdateApplicationDto as never, { makeId: "x" }),
    ).toContain("makeId");
    expect(
      await errors(UpdateApplicationDto as never, { year: 1800 }),
    ).toContain("year");
  });
});
