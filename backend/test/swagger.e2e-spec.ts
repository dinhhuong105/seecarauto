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

    it("GET /api/docs-json: 429/503 responses carry Retry-After header metadata matching OpenAPI Stage 1 (FIX-S2-R02-02)", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/docs-json")
        .expect(200);
      const paths = res.body.paths as Record<string, Record<string, any>>;
      // Assert DESCRIPTION + headers["Retry-After"] STRUCTURE/VALUES in
      // the generated Swagger JSON — existence of the response key alone
      // (Rev 01) did not catch a description-only Retry-After.
      const expectRetryAfter = (
        responses: Record<string, any>,
        status: "429" | "503",
        expectedDescription: string,
        expectedHeaderDescription: string,
        expectedExample: string,
      ) => {
        expect(responses[status].description).toBe(expectedDescription);
        const header = responses[status].headers?.["Retry-After"];
        expect(header).toBeDefined();
        expect(header.description).toBe(expectedHeaderDescription);
        expect(header.schema?.type).toBe("string");
        expect(header.schema?.example).toBe(expectedExample);
      };
      const post = paths["/api/v1/products/{productId}/identifiers"].post;
      expectRetryAfter(
        post.responses,
        "429",
        "Vượt rate limit admin (kèm header Retry-After)",
        "Số giây nên chờ trước khi thử lại",
        "60",
      );
      expectRetryAfter(
        post.responses,
        "503",
        "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
        "Số giây nên chờ trước khi thử lại (mặc định 5)",
        "5",
      );
      const del =
        paths["/api/v1/products/{productId}/identifiers/{identifierId}"].delete;
      expectRetryAfter(
        del.responses,
        "429",
        "Vượt rate limit admin (kèm header Retry-After)",
        "Số giây nên chờ trước khi thử lại",
        "60",
      );
      expectRetryAfter(
        del.responses,
        "503",
        "Không xác minh được quyền / lỗi tạm thời (kèm header Retry-After)",
        "Số giây nên chờ trước khi thử lại (mặc định 5)",
        "5",
      );
      const lookup = paths["/api/v1/identifiers/lookup"].get;
      expect(lookup.responses["429"].description).toContain("100 lần/phút/IP");
      expectRetryAfter(
        lookup.responses,
        "429",
        "Vượt rate limit tra cứu (100 lần/phút/IP, kèm header Retry-After)",
        "Số giây nên chờ trước khi thử lại",
        "60",
      );
      expectRetryAfter(
        lookup.responses,
        "503",
        "Dependency tạm thời không khả dụng (kèm header Retry-After)",
        "Số giây nên chờ trước khi thử lại (mặc định 5)",
        "5",
      );
    });

    it("GET /api/docs-json contains the 2 M03-08 operations (AC-19)", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/docs-json")
        .expect(200);
      const paths = res.body.paths as Record<string, Record<string, unknown>>;
      // docs-json paths carry the full /api/v1 prefix (unlike the
      // server-relative keys in docs/api/openapi.yaml).
      expect(paths["/api/v1/search"]).toBeDefined();
      expect(paths["/api/v1/search"].get).toBeDefined();
      expect(paths["/api/v1/search/suggest"]).toBeDefined();
      expect(paths["/api/v1/search/suggest"].get).toBeDefined();
    });

    it("GET /api/docs-json: the 2 M03-08 operations carry the full Stage 1 response set (FIX-04)", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/docs-json")
        .expect(200);
      const paths = res.body.paths as Record<string, Record<string, any>>;
      // Assert RESPONSE KEYS in the generated Swagger JSON (from the
      // controller @ApiResponse decorators), not just route existence.
      const search = paths["/api/v1/search"].get;
      expect(Object.keys(search.responses).sort()).toEqual([
        "200",
        "400",
        "429",
        "503",
      ]);
      const suggest = paths["/api/v1/search/suggest"].get;
      expect(Object.keys(suggest.responses).sort()).toEqual([
        "200",
        "400",
        "429",
        "503",
      ]);
    });

    it("GET /api/docs-json: 429 carries all 4 headers, 503 carries only Retry-After (FIX-04)", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/docs-json")
        .expect(200);
      const paths = res.body.paths as Record<string, Record<string, any>>;
      // Assert DESCRIPTION + headers STRUCTURE/VALUES in the generated
      // Swagger JSON — existence of the response key alone did not
      // catch a description-only Retry-After (M03-03 Rev 02 lesson).
      // Convention (API_SPEC §16, FIX-04): Retry-After is mandatory on
      // 429 AND 503; the 3 X-RateLimit-* headers are returned only when
      // the request was actually rate-limited, so 503 must NOT carry
      // them.
      const expectHeader = (
        headers: Record<string, any> | undefined,
        name: string,
        expectedDescription: string,
        expectedExample: string,
      ) => {
        const header = headers?.[name];
        expect(header).toBeDefined();
        expect(header.description).toBe(expectedDescription);
        expect(header.schema?.type).toBe("string");
        expect(header.schema?.example).toBe(expectedExample);
      };
      const expectRateLimitHeaders = (responses: Record<string, any>) => {
        expect(responses["429"].description).toBe(
          "Vượt rate limit tìm kiếm (60 lần/phút/IP, kèm header Retry-After + X-RateLimit-*)",
        );
        expectHeader(
          responses["429"].headers,
          "Retry-After",
          "Số giây nên chờ trước khi thử lại",
          "60",
        );
        expectHeader(
          responses["429"].headers,
          "X-RateLimit-Limit",
          "Giới hạn request/phút cho endpoint này",
          "60",
        );
        expectHeader(
          responses["429"].headers,
          "X-RateLimit-Remaining",
          "Số request còn lại trong cửa sổ hiện tại",
          "59",
        );
        expectHeader(
          responses["429"].headers,
          "X-RateLimit-Reset",
          "Thời điểm Unix (giây) khi cửa sổ giới hạn được đặt lại",
          "1764662400",
        );
        expect(responses["503"].description).toBe(
          "Meilisearch tạm thời không khả dụng (kèm header Retry-After)",
        );
        expect(Object.keys(responses["503"].headers ?? {}).sort()).toEqual([
          "Retry-After",
        ]);
        expectHeader(
          responses["503"].headers,
          "Retry-After",
          "Số giây nên chờ trước khi thử lại (mặc định 5)",
          "5",
        );
      };
      expectRateLimitHeaders(paths["/api/v1/search"].get.responses);
      expectRateLimitHeaders(paths["/api/v1/search/suggest"].get.responses);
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
