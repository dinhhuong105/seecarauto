// Swagger / OpenAPI docs gating (M06-05 Step 2A — D-2, decision C).
//
// Swagger is served only when the SWAGGER_ENABLED environment variable is
// explicitly "true". Unset / empty / "false" disables it (default OFF, so
// production never exposes /api/docs unless the deployment opts in). Any
// other non-empty value fails fast at startup instead of silently
// misbehaving at runtime — the same fail-fast philosophy as the auth,
// Redis and Meilisearch config validators.
//
// Enabling Swagger adds NO auth: when enabled, the docs are public exactly
// as before (decision C is env-gating, not auth-gating).

import { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";

/**
 * Parse the SWAGGER_ENABLED value from a plain env record (pure function —
 * it never reads process.env directly so it is unit-testable).
 *
 * - `undefined`, `""` or `"false"` (trimmed, case-insensitive) → false.
 * - `"true"` (trimmed, case-insensitive) → true.
 * - Any other non-empty string → throws Error naming the variable and the
 *   value received.
 */
export function parseSwaggerEnabled(
  env: Record<string, string | undefined>,
): boolean {
  const raw = env.SWAGGER_ENABLED;
  if (raw === undefined) {
    return false;
  }
  const value = raw.trim().toLowerCase();
  if (value === "" || value === "false") {
    return false;
  }
  if (value === "true") {
    return true;
  }
  throw new Error(
    `SWAGGER_ENABLED has an invalid value: ${JSON.stringify(raw)}. Expected "true" or "false" (or unset).`,
  );
}

/**
 * ConfigModule `validate` hook: validates the SWAGGER_ENABLED variable and
 * returns the config object unchanged. Same shape as `validateAuthEnv`
 * (auth.config.ts) — throws on a malformed value so the app fails fast at
 * startup on every boot (production + e2e).
 */
export function validateSwaggerEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const env: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(config)) {
    env[key] = value === undefined ? undefined : String(value);
  }
  parseSwaggerEnabled(env);
  return config;
}

/**
 * Register the Swagger UI + JSON/YAML document routes. Moved verbatim from
 * main.ts (M06-05 Step 2A) — title, description, version and path are
 * unchanged. Served paths (see @nestjs/swagger setup): `/api/docs` (UI
 * HTML), `/api/docs-json`, `/api/docs-yaml`, plus the static swagger-ui
 * assets under `/api/docs` and `/api/docs/docs`. The global `/api/v1`
 * prefix does NOT apply to these routes (no `useGlobalPrefix`).
 */
export function setupSwagger(app: INestApplication): void {
  // Swagger / OpenAPI docs at /api/docs.
  const swaggerConfig = new DocumentBuilder()
    .setTitle("SEECARAUTO API")
    .setDescription(
      "SeeCar Auto — Automotive Parts E-commerce Platform API (REST, /api/v1).",
    )
    .setVersion("0.1.0")
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup("api/docs", app, document);
}
