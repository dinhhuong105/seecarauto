// Swagger env-gating parse matrix (M06-05 Step 2A — D-2, decision C).
//
// Unit spec, no HTTP/DB/Redis. Covers parseSwaggerEnabled (pure) and the
// validateSwaggerEnv ConfigModule adapter. The e2e spec
// (backend/test/swagger.e2e-spec.ts) proves the HTTP behaviour on the real
// app; this spec locks the parse contract:
//
//   - unset / "" / "false" (trimmed, case-insensitive) → disabled (false)
//   - "true" (trimmed, case-insensitive) → enabled (true)
//   - any other non-empty string → throws Error naming SWAGGER_ENABLED

import { parseSwaggerEnabled, validateSwaggerEnv } from "./swagger";

describe("parseSwaggerEnabled", () => {
  it.each([
    ["undefined (missing variable)", undefined, false],
    ["empty string", "", false],
    ['"false"', "false", false],
    ['"FALSE"', "FALSE", false],
    ['" False " (trim + case-insensitive)', " False ", false],
    ['"true"', "true", true],
    ['"TRUE"', "TRUE", true],
    ['" true " (trim + case-insensitive)', " true ", true],
  ])("%s → %s", (_label, raw, expected) => {
    expect(parseSwaggerEnabled({ SWAGGER_ENABLED: raw })).toBe(expected);
  });

  it.each([["yes"], ["1"], ["on"], ["ture"]])(
    '"%s" throws an Error naming SWAGGER_ENABLED',
    (raw) => {
      expect(() => parseSwaggerEnabled({ SWAGGER_ENABLED: raw })).toThrow(
        /SWAGGER_ENABLED/,
      );
    },
  );

  it("throw message contains the received value", () => {
    expect(() => parseSwaggerEnabled({ SWAGGER_ENABLED: "yes" })).toThrow(
      /"yes"/,
    );
  });

  it("ignores unrelated variables", () => {
    expect(
      parseSwaggerEnabled({ OTHER_VAR: "yes", SWAGGER_ENABLED: "true" }),
    ).toBe(true);
  });
});

describe("validateSwaggerEnv (ConfigModule validate-hook adapter)", () => {
  it("returns the config object unchanged when the variable is unset", () => {
    const config: Record<string, unknown> = { PORT: "3002" };
    expect(validateSwaggerEnv(config)).toBe(config);
  });

  it('returns the config object unchanged when SWAGGER_ENABLED="true"', () => {
    const config: Record<string, unknown> = { SWAGGER_ENABLED: "true" };
    expect(validateSwaggerEnv(config)).toBe(config);
  });

  it('throws when SWAGGER_ENABLED="yes" (fail-fast at startup)', () => {
    expect(() => validateSwaggerEnv({ SWAGGER_ENABLED: "yes" })).toThrow(
      /SWAGGER_ENABLED/,
    );
  });

  it("stringifies non-string config values before parsing (same shape as validateAuthEnv)", () => {
    // ConfigModule passes raw values; a boolean true must not crash the
    // adapter — String(true) === "true" → enabled.
    const config: Record<string, unknown> = { SWAGGER_ENABLED: true };
    expect(validateSwaggerEnv(config)).toBe(config);
  });
});
