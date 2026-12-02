// Swagger env-gating HTTP matrix (M06-05 Step 2A — D-2, decision C).
//
// Boots the REAL app with different SWAGGER_ENABLED values and asserts the
// §3.4 behaviour matrix on all four docs paths, plus /api/v1/health staying
// 200 in every boot. Boot frame mirrors enforcement.e2e-spec.ts
// (Test.createTestingModule({ imports: [AppModule] }), configureApp,
// trust proxy, app.init()) with ONE difference: after configureApp the spec
// calls `if (parseSwaggerEnabled(process.env)) setupSwagger(app)` — the same
// statement main.ts uses, so parseSwaggerEnabled is the single source of
// truth for the on/off decision.
//
// Env switching: ConfigModule validation runs when the app module is
// instantiated, so process.env.SWAGGER_ENABLED must be set BEFORE the
// compile() call. Each describe does jest.resetModules() + a dynamic
// require() of AppModule so no module state leaks between cases, and
// afterAll closes the app, deletes the variable and resets modules again.
// This cleanup is mandatory: the full e2e serial (--runInBand) runs every
// spec in ONE process, so a leftover variable would leak into later specs.
//
// Real behaviour, probed against the built app (30/11/2026) — the plan's
// §3.4 matrix said GET /api/docs/docs → 200 when enabled; the probe shows
// the static mount answers the bare path with a 301 redirect to the
// slash-ending path (express.static directory redirect) and 200 there.
// The spec asserts the REAL behaviour (301 + Location), not the plan's
// shorthand — the redirect itself proves the static mount is live.

import "reflect-metadata";
import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import * as request from "supertest";
import { configureApp } from "../src/app-setup";
import { parseSwaggerEnabled, setupSwagger } from "../src/swagger";

jest.setTimeout(60_000);

const DOCS_PATHS = [
  "/api/docs",
  "/api/docs-json",
  "/api/docs-yaml",
  "/api/docs/docs",
] as const;

async function bootApp(): Promise<INestApplication> {
  // Fresh module registry per case (see header): the AppModule class is
  // required dynamically AFTER the env var is set for this case.
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { AppModule } = require("../src/app.module") as {
    AppModule: new (...args: never[]) => unknown;
  };
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleFixture.createNestApplication();
  configureApp(app);
  app.getHttpAdapter().getInstance().set("trust proxy", true);
  if (parseSwaggerEnabled(process.env)) {
    setupSwagger(app);
  }
  await app.init();
  return app;
}

async function shutdownApp(app: INestApplication | undefined): Promise<void> {
  if (app !== undefined) {
    await app.close();
  }
  delete process.env.SWAGGER_ENABLED;
  jest.resetModules();
}

describe("Swagger env-gating (M06-05 Step 2A, D-2)", () => {
  describe('SWAGGER_ENABLED="true" (docs ON)', () => {
    let app: INestApplication;

    beforeAll(async () => {
      process.env.SWAGGER_ENABLED = "true";
      app = await bootApp();
    });

    afterAll(async () => {
      await shutdownApp(app);
    });

    it("GET /api/docs → 200 HTML (Swagger UI)", async () => {
      await request(app.getHttpServer())
        .get("/api/docs")
        .expect(200)
        .expect((res) => {
          expect(res.headers["content-type"]).toMatch(/text\/html/);
          expect(res.text).toContain("swagger-ui");
        });
    });

    it("GET /api/docs-json → 200 JSON with title SEECARAUTO API", async () => {
      await request(app.getHttpServer())
        .get("/api/docs-json")
        .expect(200)
        .expect((res) => {
          expect(res.body.info.title).toBe("SEECARAUTO API");
          expect(res.body.openapi).toBe("3.0.0");
        });
    });

    it("GET /api/docs-json contains the 3 M03-03 operations (AC-21)", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/docs-json")
        .expect(200);
      const paths = res.body.paths as Record<string, Record<string, unknown>>;
      // docs-json paths carry the full /api/v1 prefix (unlike the
      // server-relative keys in docs/api/openapi.yaml).
      expect(paths["/api/v1/products/{productId}/identifiers"]).toBeDefined();
      expect(
        paths["/api/v1/products/{productId}/identifiers"].post,
      ).toBeDefined();
      expect(
        paths["/api/v1/products/{productId}/identifiers/{identifierId}"],
      ).toBeDefined();
      expect(
        paths["/api/v1/products/{productId}/identifiers/{identifierId}"].delete,
      ).toBeDefined();
      expect(paths["/api/v1/identifiers/lookup"]).toBeDefined();
      expect(paths["/api/v1/identifiers/lookup"].get).toBeDefined();
    });

    it("GET /api/docs-json: the 3 M03-03 operations carry the full Stage 1 response set (FIX-S2-R01-02)", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/docs-json")
        .expect(200);
      const paths = res.body.paths as Record<string, Record<string, any>>;
      // Assert RESPONSE KEYS in the generated Swagger JSON (from the
      // controller @ApiResponse decorators), not just route existence.
      const post = paths["/api/v1/products/{productId}/identifiers"].post;
      expect(Object.keys(post.responses).sort()).toEqual([
        "201",
        "400",
        "401",
        "403",
        "404",
        "429",
        "503",
      ]);
      const del =
        paths["/api/v1/products/{productId}/identifiers/{identifierId}"].delete;
      expect(Object.keys(del.responses).sort()).toEqual([
        "204",
        "400",
        "401",
        "403",
        "404",
        "429",
        "503",
      ]);
      const lookup = paths["/api/v1/identifiers/lookup"].get;
      expect(Object.keys(lookup.responses).sort()).toEqual([
        "200",
        "400",
        "429",
        "503",
      ]);
    });

    it("GET /api/docs-yaml → 200 YAML", async () => {
      await request(app.getHttpServer())
        .get("/api/docs-yaml")
        .expect(200)
        .expect((res) => {
          expect(res.headers["content-type"]).toMatch(/yaml/);
          expect(res.text).toContain("SEECARAUTO API");
        });
    });

    it("GET /api/docs/docs → 301 redirect to the slash-ending static path", async () => {
      await request(app.getHttpServer())
        .get("/api/docs/docs")
        .expect(301)
        .expect("Location", "/api/docs/docs/");
    });

    it("GET /api/docs/docs/ → 200 (static swagger-ui index)", async () => {
      await request(app.getHttpServer())
        .get("/api/docs/docs/")
        .expect(200)
        .expect((res) => {
          expect(res.headers["content-type"]).toMatch(/text\/html/);
        });
    });

    it("GET /api/v1/health → 200 (gating does not break the app)", async () => {
      await request(app.getHttpServer()).get("/api/v1/health").expect(200);
    });
  });

  describe("SWAGGER_ENABLED unset (docs OFF by default)", () => {
    let app: INestApplication;

    beforeAll(async () => {
      delete process.env.SWAGGER_ENABLED;
      app = await bootApp();
    });

    afterAll(async () => {
      await shutdownApp(app);
    });

    it.each(DOCS_PATHS)("GET %s → 404 (route not registered)", async (p) => {
      await request(app.getHttpServer()).get(p).expect(404);
    });

    it("GET /api/docs/docs/ → 404 (no static mount either)", async () => {
      await request(app.getHttpServer()).get("/api/docs/docs/").expect(404);
    });

    it("GET /api/v1/health → 200 (gating does not break the app)", async () => {
      await request(app.getHttpServer()).get("/api/v1/health").expect(200);
    });
  });

  describe('SWAGGER_ENABLED="false" (docs OFF)', () => {
    let app: INestApplication;

    beforeAll(async () => {
      process.env.SWAGGER_ENABLED = "false";
      app = await bootApp();
    });

    afterAll(async () => {
      await shutdownApp(app);
    });

    it.each(DOCS_PATHS)("GET %s → 404 (route not registered)", async (p) => {
      await request(app.getHttpServer()).get(p).expect(404);
    });

    it("GET /api/v1/health → 200 (gating does not break the app)", async () => {
      await request(app.getHttpServer()).get("/api/v1/health").expect(200);
    });
  });

  describe('SWAGGER_ENABLED="yes" (invalid value — fail-fast)', () => {
    afterEach(() => {
      delete process.env.SWAGGER_ENABLED;
      jest.resetModules();
    });

    it("compile() rejects with the SWAGGER_ENABLED error — the app never boots", async () => {
      process.env.SWAGGER_ENABLED = "yes";
      jest.resetModules();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { AppModule } = require("../src/app.module") as {
        AppModule: new (...args: never[]) => unknown;
      };
      await expect(
        Test.createTestingModule({ imports: [AppModule] }).compile(),
      ).rejects.toThrow(/SWAGGER_ENABLED/);
    });
  });
});
