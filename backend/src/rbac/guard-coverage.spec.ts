// Guard-coverage metadata scan (M06-05 Step 1, AC-05 — FIX-01/FIX-02,
// Rev 02: FIX-04 public allowlist + FIX-05 controller discovery,
// Rev 03: FIX-06 (file, name) controller identity + FIX-07 AST discovery,
// Rev 04: FIX-08 single structure binding discovery to the scan set,
// M03-03 Step 2: FIX-M03-03-02 OpenAPI→handler parity).
//
// Unit spec, no HTTP/DB/Redis. It enumerates every route handler of the
// sixteen production controllers, mirrors exactly how PermissionsGuard reads
// metadata (Reflector.getAllAndOverride on [handler, class], guards merged
// class + handler), and classifies each handler into exactly one approved
// group against docs/api/openapi.yaml (parsed at runtime, never hard-coded):
//   (a) approved public — in the §3.1 allowlist AND x-required-permission
//       null in OpenAPI; no guards except exactly one PublicRateLimitGuard,
//       no @RequirePermission (FIX-04: null in OpenAPI is necessary but
//       NOT sufficient; Step 3 Option 1 (ChatGPT 30/11/2026): the single
//       allowed guard is the rate limiter, which neither authenticates
//       nor authorizes — any other guard, or the rate limiter plus
//       another guard, still FAILs)
//   (b) specific permission — exactly {JwtAuthGuard, PermissionsGuard}
//       + @RequirePermission equal to the OpenAPI code
//   (c) JWT-only `*` (GET /me, POST /logout) — exactly {JwtAuthGuard},
//       no PermissionsGuard, no @RequirePermission
//   (d) PermissionsGuard without @RequirePermission — FAIL (fail-closed)
//   (e) handler not declared in OpenAPI and not a system route — FAIL
// System routes GET /api/v1 and GET /api/v1/health are the only
// allowlisted exceptions (brief §3/F-10). Anything unclassified FAILs.
// A glob completeness check + a @Controller discovery scan (FIX-05,
// refined by FIX-06 (file, name) identity and FIX-07 AST discovery,
// bound to the scan set by FIX-08) +
// a 50-handler tripwire catch controllers or handlers added without
// updating this scan on purpose. FIX-M03-03-02 adds the REVERSE
// direction: every M03-03 OpenAPI operation must have a scanned
// handler — a documented-but-unbuilt endpoint used to pass silently
// because the scan only looked at handlers, never at the spec.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as ts from "typescript";
import * as yaml from "js-yaml";
import { Controller, Get, RequestMethod, UseGuards } from "@nestjs/common";
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { AppController } from "../app.controller";
import { AuthController } from "../auth/auth.controller";
import {
  AdminBrandsController,
  BrandsController,
} from "../brands/brands.controller";
import {
  AdminCategoriesController,
  CategoriesController,
} from "../categories/categories.controller";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsCatalogController } from "../permissions-catalog/permissions-catalog.controller";
import {
  AdminProductsController,
  IdentifiersController,
  ProductsController,
  VehicleApplicationProductsController,
} from "../products/products.controller";
import { PublicRateLimitGuard } from "../products/public-rate-limit.guard";
import { AuditLogsController } from "./audit-logs.controller";
import { PermissionsGuard } from "./permissions.guard";
import { RequirePermission } from "./require-permission.decorator";
import { RBAC_REQUIRED_PERMISSION_KEY } from "./require-permission.decorator";
import { RolesController } from "../roles/roles.controller";
import { SearchController } from "../search/search.controller";
import { UsersController } from "../users/users.controller";
import {
  AdminGenerationsController,
  GenerationsController,
} from "../vehicles/generations.controller";
import {
  AdminMakesController,
  MakesController,
} from "../vehicles/makes.controller";
import {
  AdminModelsController,
  ModelsController,
  VehiclePageController,
} from "../vehicles/models.controller";
import {
  AdminVariantsController,
  VariantsController,
} from "../vehicles/variants.controller";
import {
  AdminApplicationsController,
  ApplicationsController,
} from "../vehicles/applications.controller";
import {
  AdminApplicationFitmentsController,
  FitmentsController,
} from "../fitments/fitments.controller";

// The catalog is read from the seed file as TEXT, not imported:
// importing backend/prisma/seed-permissions.ts from a spec under src/
// breaks `tsc --noEmit` (TS6059 — the file is outside rootDir ./src),
// while the e2e specs under backend/test/ are not typechecked by the
// backend tsconfig at all. The regex below matches only the
// `{ module: "x", action: "y" }` object literals of PERMISSION_CATALOG
// (quoted string values — `{ module: true, ... }` selects and
// `{ module, action }` shorthand in the seed function do not match).
// The 39-entry count assertion fails loudly if the format drifts.
function loadCatalogCodes(): Set<string> {
  const file = path.resolve(__dirname, "../../prisma/seed-permissions.ts");
  if (!fs.existsSync(file)) {
    throw new Error(`seed-permissions file missing: ${file}`);
  }
  const text = fs.readFileSync(file, "utf8");
  const codes = new Set<string>();
  const entryRe = /\{\s*module:\s*"([^"]+)",\s*action:\s*"([^"]+)"\s*\}/g;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(text)) !== null) {
    codes.add(`${match[1]}.${match[2]}`);
  }
  return codes;
}

const reflector = new Reflector();

// FIX-06/FIX-08: a controller is identified by its (file, name) pair,
// not by class name alone — a new controller in a different file with
// the SAME name as a scanned controller must not be merged away. `file`
// is the path relative to backend/src (forward slashes). There is ONE
// single structure binding each controller class to its identity: the
// class list fed to scanController() AND the identity list compared
// with AST discovery are both derived from it (FIX-08), so the two
// cannot drift apart — there is no second hand-maintained list to keep
// in sync. Entries are ordered by (file, name), the same order
// findControllerClasses() returns. The glob test below FAILs if a
// controller file exists whose class is not in this list, so a new
// controller cannot slip past.
interface ControllerIdentity {
  file: string;
  name: string;
}

interface ScannedController {
  // The controller class. Typed as unknown because Nest controller
  // constructors take injected services; the single consumption point
  // (the handlers scan below) casts to ControllerClass, as before.
  controller: unknown;
  file: string;
  name: string;
}

const SCANNED_CONTROLLERS: readonly ScannedController[] = [
  {
    controller: AppController,
    file: "app.controller.ts",
    name: "AppController",
  },
  {
    controller: AuthController,
    file: "auth/auth.controller.ts",
    name: "AuthController",
  },
  {
    // M03-02 Step 2: two controllers in ONE file — the glob test
    // counts distinct files (9), not entries (12); see the test below.
    controller: AdminBrandsController,
    file: "brands/brands.controller.ts",
    name: "AdminBrandsController",
  },
  {
    controller: BrandsController,
    file: "brands/brands.controller.ts",
    name: "BrandsController",
  },
  {
    // M03-02 Step 2: two controllers in ONE file, same as brands.
    controller: AdminCategoriesController,
    file: "categories/categories.controller.ts",
    name: "AdminCategoriesController",
  },
  {
    controller: CategoriesController,
    file: "categories/categories.controller.ts",
    name: "CategoriesController",
  },
  {
    controller: PermissionsCatalogController,
    file: "permissions-catalog/permissions-catalog.controller.ts",
    name: "PermissionsCatalogController",
  },
  {
    // M06-05 Step 3 (D-1): two controllers in ONE file — the glob test
    // counts distinct files (6), not entries (7); see the test below.
    controller: AdminProductsController,
    file: "products/products.controller.ts",
    name: "AdminProductsController",
  },
  {
    controller: ProductsController,
    file: "products/products.controller.ts",
    name: "ProductsController",
  },
  {
    // M04-07 Step 3: public products-by-application, same file.
    controller: VehicleApplicationProductsController,
    file: "products/products.controller.ts",
    name: "VehicleApplicationProductsController",
  },
  {
    // M03-03 Step 2: the public identifier lookup lives in the same
    // file as the products controllers — 9 controller files, 13
    // entries. The 2 identifier admin endpoints are handlers of
    // ProductsController (same file, same entry).
    controller: IdentifiersController,
    file: "products/products.controller.ts",
    name: "IdentifiersController",
  },
  {
    // M06-07 Step 2: the audit-log read endpoint (12th RBAC endpoint,
    // RB-15) — 1 handler, GET /audit-logs, permission audit.view.
    controller: AuditLogsController,
    file: "rbac/audit-logs.controller.ts",
    name: "AuditLogsController",
  },
  {
    controller: RolesController,
    file: "roles/roles.controller.ts",
    name: "RolesController",
  },
  {
    // M03-08 Step 2: the public search endpoints — 2 handlers,
    // GET /search + GET /search/suggest (a-public, kind "search").
    controller: SearchController,
    file: "search/search.controller.ts",
    name: "SearchController",
  },
  {
    controller: UsersController,
    file: "users/users.controller.ts",
    name: "UsersController",
  },
  {
    // M04-04 Step 3: two controllers in ONE file (applications);
    // endpoints declared in OpenAPI at Step 5.
    controller: AdminApplicationsController,
    file: "vehicles/applications.controller.ts",
    name: "AdminApplicationsController",
  },
  {
    controller: ApplicationsController,
    file: "vehicles/applications.controller.ts",
    name: "ApplicationsController",
  },
  {
    // M04-02 Step 1c: two controllers in ONE file, same as makes —
    // the glob test counts distinct files (14), not entries (23).
    controller: AdminGenerationsController,
    file: "vehicles/generations.controller.ts",
    name: "AdminGenerationsController",
  },
  {
    controller: GenerationsController,
    file: "vehicles/generations.controller.ts",
    name: "GenerationsController",
  },
  {
    // M04-01 Step 1c: two controllers in ONE file, same as brands —
    // the glob test counts distinct files (14), not entries (23).
    controller: AdminMakesController,
    file: "vehicles/makes.controller.ts",
    name: "AdminMakesController",
  },
  {
    controller: MakesController,
    file: "vehicles/makes.controller.ts",
    name: "MakesController",
  },
  {
    // M04-02 Step 1c: THREE controllers in ONE file — the admin
    // list, the resource controller, and the vehicle page
    // controller (GET /vehicles/{makeSlug}/{modelSlug} lives in
    // its own class so it registers after the resource routes).
    controller: AdminModelsController,
    file: "vehicles/models.controller.ts",
    name: "AdminModelsController",
  },
  {
    controller: ModelsController,
    file: "vehicles/models.controller.ts",
    name: "ModelsController",
  },
  {
    controller: VehiclePageController,
    file: "vehicles/models.controller.ts",
    name: "VehiclePageController",
  },
  {
    // M04-02 Step 1c: two controllers in ONE file, same as makes.
    controller: AdminVariantsController,
    file: "vehicles/variants.controller.ts",
    name: "AdminVariantsController",
  },
  {
    controller: VariantsController,
    file: "vehicles/variants.controller.ts",
    name: "VariantsController",
  },
  {
    // M04-05 Step 3: two controllers in ONE file.
    controller: FitmentsController,
    file: "fitments/fitments.controller.ts",
    name: "FitmentsController",
  },
  {
    controller: AdminApplicationFitmentsController,
    file: "fitments/fitments.controller.ts",
    name: "AdminApplicationFitmentsController",
  },
];

// Identities compared with AST discovery — derived from the single
// SCANNED_CONTROLLERS structure above (FIX-08), never hand-maintained.
const SCANNED_IDENTITIES: readonly ControllerIdentity[] =
  SCANNED_CONTROLLERS.map(({ file, name }) => ({ file, name }));

function controllerIdentityKey(identity: ControllerIdentity): string {
  return `${identity.file}\0${identity.name}`;
}

function compareIdentities(
  a: ControllerIdentity,
  b: ControllerIdentity,
): number {
  if (a.file !== b.file) {
    return a.file < b.file ? -1 : 1;
  }
  if (a.name !== b.name) {
    return a.name < b.name ? -1 : 1;
  }
  return 0;
}

type ControllerClass = (new (...args: never[]) => unknown) & {
  prototype: Record<string, unknown>;
};

type HttpMethod = "get" | "post" | "put" | "patch" | "delete";

interface OpenApiOperation {
  "x-required-permission"?: string | null;
}

interface OpenApiDoc {
  paths: Record<string, Partial<Record<HttpMethod, OpenApiOperation>>>;
  // Base path from servers[0].url (e.g. "/api/v1"): OpenAPI path keys are
  // server-relative ("/roles"), while runtime routes carry the full
  // prefix ("/api/v1/roles"). The lookup strips this prefix.
  basePath: string;
}

interface ScannedHandler {
  controller: string;
  methodName: string;
  httpMethod: HttpMethod;
  fullPath: string;
  guards: unknown[];
  permission: string | undefined;
}

type ClassificationGroup =
  | "a-public"
  | "b-permission"
  | "c-jwt-only"
  | "d-missing-metadata"
  | "e-undeclared"
  | "system";

interface Classification {
  group: ClassificationGroup;
  ok: boolean;
  reason: string;
}

// System routes allowed to stand outside OpenAPI (brief §3/F-10):
// the API root greeting and the Docker/LB health check.
const SYSTEM_ALLOWLIST = new Set(["GET /api/v1", "GET /api/v1/health"]);

// Approved public operations (brief §3.1, 37 entries, keys are
// "METHOD <OpenAPI-relative path>"). OpenAPI x-required-permission: null
// is necessary but NOT sufficient (FIX-04): a public handler must ALSO
// be in this list, or the scan FAILs. A new public endpoint added to
// OpenAPI with null but not reviewed into this list stays FAIL.
const APPROVED_PUBLIC_ALLOWLIST = new Set([
  // Storefront GET (26)
  "GET /products",
  "GET /products/{productId}",
  "GET /products/{productId}/fitments",
  "GET /products/{productId}/related",
  "GET /categories",
  "GET /categories/{slug}",
  "GET /categories/{slug}/products",
  "GET /brands",
  "GET /brands/{slug}",
  "GET /brands/{slug}/products",
  "GET /vehicles/makes",
  "GET /vehicles/makes/{slug}",
  "GET /vehicles/makes/{slug}/models",
  "GET /vehicles/models/{slug}",
  "GET /vehicles/models/{slug}/generations",
  "GET /vehicles/generations/{generationId}/variants",
  "GET /vehicles/{makeSlug}/{modelSlug}",
  "GET /vehicles/applications",
  "GET /vehicles/applications/{id}",
  "GET /articles",
  "GET /articles/{slug}",
  "GET /fitments",
  "GET /fitment/check",
  "GET /vehicle-applications/{applicationId}/products",
  "GET /search",
  "GET /search/suggest",
  "GET /identifiers/lookup",
  "GET /orders/lookup",
  // Cart + orders (6)
  "GET /cart",
  "POST /cart/items",
  "PATCH /cart/items/{itemId}",
  "DELETE /cart/items/{itemId}",
  "DELETE /cart",
  "POST /orders",
  // Contact (1)
  "POST /contact",
  // Auth public (2)
  "POST /auth/admin/login",
  "POST /auth/admin/refresh",
]);
const EXPECTED_PUBLIC_ALLOWLIST_SIZE = 37;
// M04-01 Step 1c: the size STAYS 35 — the two public makes routes
// ("GET /vehicles/makes", "GET /vehicles/makes/{slug}") were already
// in the allowlist above (pre-listed with the other /vehicles routes
// when the OpenAPI contract was written); a Set cannot count them
// twice. M04-02 Step 1c: the size STAYS 35 for the same reason —
// the five new public routes (models of a make, model detail,
// generations of a model, variants of a generation, vehicle page)
// were already in the allowlist above; a Set cannot count them
// twice, and the five handlers are classified against the
// pre-existing entries (a-public 15 -> 20). M04-04 Step 5: the two
// public applications routes were NOT pre-listed (Step 3 shipped
// them under a Step 3 pending allowlist, removed at Step 5 when
// OpenAPI declared all 7 operations), so the size grows 35 -> 37.

// Expected handler count (brief §2.2, counted from code):
// App 2 + Auth 4 + Roles 6 + Catalog 1 + Users 4 + Products 7 +
// AuditLogs 1 (M06-07 Step 2) + Categories 7 + Brands 7 (M03-02 Step 2)
// + Identifiers 3 (M03-03 Step 2: POST/DELETE identifiers on
// ProductsController + GET lookup on IdentifiersController)
// + Search 2 (M03-08 Step 2: GET /search + GET /search/suggest on
// SearchController) + Vehicles 23 (M04-01 Step 1c: 3 admin mutations +
// 1 admin list + 2 public on MakesController/AdminMakesController;
// M04-02 Step 1c: 9 admin mutations + 3 admin lists + 5 public on
// ModelsController/AdminModelsController/VehiclePageController +
// GenerationsController/AdminGenerationsController +
// VariantsController/AdminVariantsController).
const EXPECTED_HANDLER_COUNT = 81; // M04-07: +1 public products-by-application
const EXPECTED_CATALOG_SIZE = 39;

const METHOD_NAMES: Record<number, HttpMethod | undefined> = {
  [RequestMethod.GET]: "get",
  [RequestMethod.POST]: "post",
  [RequestMethod.PUT]: "put",
  [RequestMethod.PATCH]: "patch",
  [RequestMethod.DELETE]: "delete",
};

function normalizePath(base: string, route: string): string {
  const joined = `/api/v1/${base}/${route}`
    .replace(/\/+/g, "/")
    .replace(/:([A-Za-z0-9_]+)/g, "{$1}");
  return joined.length > 1 ? joined.replace(/\/$/, "") : joined;
}

function scanHandler(
  controller: ControllerClass,
  methodName: string,
): ScannedHandler | null {
  const handler = controller.prototype[methodName];
  if (typeof handler !== "function") {
    return null;
  }
  const routePath = Reflect.getMetadata(PATH_METADATA, handler) as
    string | undefined;
  const routeMethod = Reflect.getMetadata(METHOD_METADATA, handler) as
    number | undefined;
  if (routePath === undefined || routeMethod === undefined) {
    // Not a route handler (internal helper, if any) — not scanned.
    return null;
  }
  const httpMethod = METHOD_NAMES[routeMethod];
  if (httpMethod === undefined) {
    throw new Error(
      `Unsupported RequestMethod ${routeMethod} on ${controller.name}.${methodName}`,
    );
  }
  const basePath =
    (Reflect.getMetadata(PATH_METADATA, controller) as string | undefined) ??
    "/";
  const classGuards =
    (Reflect.getMetadata(GUARDS_METADATA, controller) as
      unknown[] | undefined) ?? [];
  const handlerGuards =
    (Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ??
    [];
  // Nest merges class-level and handler-level guards at runtime.
  const guards = [...new Set([...classGuards, ...handlerGuards])];
  // Same read as PermissionsGuard (permissions.guard.ts:50-53).
  const permission = reflector.getAllAndOverride<string>(
    RBAC_REQUIRED_PERMISSION_KEY,
    [handler, controller],
  );
  return {
    controller: controller.name,
    methodName,
    httpMethod,
    fullPath: normalizePath(basePath, routePath),
    guards,
    permission,
  };
}

export function scanController(controller: ControllerClass): ScannedHandler[] {
  const handlers: ScannedHandler[] = [];
  for (const name of Object.getOwnPropertyNames(controller.prototype)) {
    if (name === "constructor") {
      continue;
    }
    const scanned = scanHandler(controller, name);
    if (scanned !== null) {
      handlers.push(scanned);
    }
  }
  return handlers;
}

export function loadOpenApiDoc(): OpenApiDoc {
  const file = path.resolve(__dirname, "../../../docs/api/openapi.yaml");
  if (!fs.existsSync(file)) {
    throw new Error(`OpenAPI file missing: ${file}`);
  }
  const raw: unknown = yaml.load(fs.readFileSync(file, "utf8"));
  if (typeof raw !== "object" || raw === null || !("paths" in raw)) {
    throw new Error("OpenAPI doc has no paths object");
  }
  const paths: unknown = (raw as { paths: unknown }).paths;
  if (typeof paths !== "object" || paths === null) {
    throw new Error("OpenAPI paths is not an object");
  }
  const servers: unknown = (raw as { servers?: unknown }).servers;
  if (!Array.isArray(servers) || servers.length === 0) {
    throw new Error("OpenAPI doc has no servers entry to derive basePath");
  }
  const firstUrl = (servers[0] as { url?: unknown }).url;
  if (typeof firstUrl !== "string") {
    throw new Error("OpenAPI servers[0].url is not a string");
  }
  const basePath = new URL(firstUrl).pathname.replace(/\/$/, "");
  return { paths: paths as OpenApiDoc["paths"], basePath };
}

export function classifyHandler(
  handler: ScannedHandler,
  openApi: OpenApiDoc,
): Classification {
  const key = `${handler.httpMethod.toUpperCase()} ${handler.fullPath}`;
  // OpenAPI path keys are server-relative; strip the base path first.
  const openApiPath = handler.fullPath.startsWith(openApi.basePath)
    ? handler.fullPath.slice(openApi.basePath.length) || "/"
    : handler.fullPath;
  const operation = openApi.paths[openApiPath]?.[handler.httpMethod];
  if (operation === undefined) {
    if (SYSTEM_ALLOWLIST.has(key)) {
      if (handler.guards.length === 0 && handler.permission === undefined) {
        return { group: "system", ok: true, reason: "system route, no guards" };
      }
      return {
        group: "system",
        ok: false,
        reason: `system route ${key} must have no guards and no @RequirePermission`,
      };
    }
    return {
      group: "e-undeclared",
      ok: false,
      reason: `handler ${key} is not declared in OpenAPI and is not a system route`,
    };
  }
  if (!("x-required-permission" in operation)) {
    return {
      group: "e-undeclared",
      ok: false,
      reason: `OpenAPI operation ${key} is missing x-required-permission`,
    };
  }
  const required = operation["x-required-permission"];
  if (required === null) {
    // (a) Approved public endpoint. Null in OpenAPI is necessary but
    // NOT sufficient (FIX-04): the method + path must also be in the
    // approved public allowlist (brief §3.1). Step 3 Option 1
    // (ChatGPT 30/11/2026): a public handler may carry no guards, or
    // exactly one guard that is PublicRateLimitGuard — the rate limiter
    // neither authenticates nor authorizes, so the public character of
    // the endpoint is unchanged. Any other guard, or PublicRateLimitGuard
    // plus another guard, still FAILs (see the two Option 1 negative
    // controls). Do NOT use `.includes(PublicRateLimitGuard)` here:
    // that would allow another guard alongside it.
    const publicGuardsOk =
      handler.guards.length === 0 ||
      (handler.guards.length === 1 &&
        handler.guards[0] === PublicRateLimitGuard);
    if (!publicGuardsOk) {
      return {
        group: "a-public",
        ok: false,
        reason: `public handler ${key} must carry no guards except exactly one PublicRateLimitGuard`,
      };
    }
    if (handler.permission !== undefined) {
      return {
        group: "a-public",
        ok: false,
        reason: `public handler ${key} must not carry @RequirePermission`,
      };
    }
    const allowlistKey = `${handler.httpMethod.toUpperCase()} ${openApiPath}`;
    if (!APPROVED_PUBLIC_ALLOWLIST.has(allowlistKey)) {
      return {
        group: "a-public",
        ok: false,
        reason: `public handler ${key} is not in the approved public allowlist (brief §3.1)`,
      };
    }
    return {
      group: "a-public",
      ok: true,
      reason: "public, in approved allowlist §3.1",
    };
  }
  if (required === "*") {
    // (c) JWT-only endpoint (GET /me, POST /logout).
    if (handler.guards.length !== 1 || handler.guards[0] !== JwtAuthGuard) {
      return {
        group: "c-jwt-only",
        ok: false,
        reason: `JWT-only handler ${key} must carry exactly JwtAuthGuard`,
      };
    }
    if (handler.permission !== undefined) {
      return {
        group: "c-jwt-only",
        ok: false,
        reason: `JWT-only handler ${key} must not carry @RequirePermission`,
      };
    }
    return {
      group: "c-jwt-only",
      ok: true,
      reason: "JWT-only, JwtAuthGuard only",
    };
  }
  // Specific permission code.
  if (handler.permission === undefined) {
    if (handler.guards.includes(PermissionsGuard)) {
      // (d) Guarded handler without declared permission.
      return {
        group: "d-missing-metadata",
        ok: false,
        reason: `handler ${key} carries PermissionsGuard but no @RequirePermission`,
      };
    }
    return {
      group: "b-permission",
      ok: false,
      reason: `handler ${key} is missing @RequirePermission (OpenAPI declares ${required})`,
    };
  }
  const guardsOk =
    handler.guards.length === 2 &&
    handler.guards.includes(JwtAuthGuard) &&
    handler.guards.includes(PermissionsGuard);
  if (!guardsOk) {
    return {
      group: "b-permission",
      ok: false,
      reason: `handler ${key} must carry exactly JwtAuthGuard + PermissionsGuard`,
    };
  }
  if (handler.permission !== required) {
    return {
      group: "b-permission",
      ok: false,
      reason: `handler ${key} requires ${handler.permission} but OpenAPI declares ${required}`,
    };
  }
  return {
    group: "b-permission",
    ok: true,
    reason: `permission ${required}`,
  };
}

// FIX-M03-03-02 (Step 0 parity hole): the scan above only looks at
// handlers — an OpenAPI operation with NO handler passes silently
// (the 3 M03-03 identifier endpoints were documented but unbuilt and
// the tripwire still passed). This helper walks the spec in the
// REVERSE direction and returns every declared operation
// ("METHOD /api/v1/...") with no scanned handler. A blanket check over
// all 100 operations is out of scope: 39 non-provisional operations
// (vehicles, articles, orders, search, fitments, redirects, dashboard)
// are declared in OpenAPI but belong to future tasks and are not built
// yet. The test below asserts only the 3 M03-03 operations, plus a
// negative control with a synthetic doc.
export function openApiOperationsWithoutHandler(
  openApi: OpenApiDoc,
  handlers: ScannedHandler[],
): string[] {
  const have = new Set(
    handlers.map(
      (handler) => `${handler.httpMethod.toUpperCase()} ${handler.fullPath}`,
    ),
  );
  const missing: string[] = [];
  for (const [pathTemplate, operations] of Object.entries(openApi.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      if (typeof operation !== "object" || operation === null) continue;
      const key = `${method.toUpperCase()} ${openApi.basePath}${pathTemplate}`;
      if (!have.has(key)) missing.push(key);
    }
  }
  return missing.sort();
}

function walkTsFiles(srcDir: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (
        entry.isFile() &&
        entry.name.endsWith(".ts") &&
        !entry.name.endsWith(".spec.ts")
      ) {
        found.push(full);
      }
    }
  };
  walk(srcDir);
  return found.sort();
}

function findControllerFiles(srcDir: string): string[] {
  return walkTsFiles(srcDir).filter((file) => file.endsWith(".controller.ts"));
}

// FIX-07: discover EVERY class decorated with @Controller in any
// production .ts file under srcDir, using the TypeScript compiler API
// (AST) instead of a regex heuristic. A regex can miss a class when the
// text between the decorator and the class declaration is long, or
// mis-attribute the next class when the source is shaped unexpectedly;
// the AST walk finds exactly the ClassDeclaration nodes that carry an
// @Controller decorator, however many there are per file. Spec files
// (*.spec.ts) are test code, not production, and are excluded — the
// fake controllers defined in this spec file itself must not be counted.
// `typescript` is already a backend devDependency (no new dependency).
function hasControllerDecorator(node: ts.ClassDeclaration): boolean {
  const decorators =
    ts.getDecorators(node) ??
    (node as unknown as { decorators?: readonly ts.Decorator[] }).decorators;
  if (decorators === undefined) {
    return false;
  }
  return decorators.some((decorator) => {
    const expr = decorator.expression;
    if (ts.isCallExpression(expr)) {
      return (
        ts.isIdentifier(expr.expression) &&
        expr.expression.text === "Controller"
      );
    }
    // Bare @Controller (no call) — accepted for robustness.
    return ts.isIdentifier(expr) && expr.text === "Controller";
  });
}

export function findControllerClasses(srcDir: string): ControllerIdentity[] {
  const found: ControllerIdentity[] = [];
  for (const file of walkTsFiles(srcDir)) {
    const text = fs.readFileSync(file, "utf8");
    const sourceFile = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    const relativeFile = path.relative(srcDir, file).split(path.sep).join("/");
    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node) && hasControllerDecorator(node)) {
        // An anonymous class with @Controller cannot be a Nest
        // controller in practice; record name "" so the completeness
        // test fails loudly instead of silently skipping it.
        found.push({ file: relativeFile, name: node.name?.text ?? "" });
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  return found.sort(compareIdentities);
}

// FIX-06: production @Controller (file, name) pairs that are NOT in the
// scanned list — empty when discovery is complete. Comparison is by
// BOTH file and name: a pair is unscanned unless both match an expected
// pair, so a same-named controller in another file is flagged.
export function findUnscannedControllers(
  srcDir: string,
  scanned: readonly ControllerIdentity[],
): ControllerIdentity[] {
  const scannedKeys = new Set(scanned.map(controllerIdentityKey));
  return findControllerClasses(srcDir).filter(
    (identity) => !scannedKeys.has(controllerIdentityKey(identity)),
  );
}

function expectedClassName(file: string): string {
  const base = path.basename(file, ".controller.ts");
  return (
    base
      .split(/[-_]/)
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join("") + "Controller"
  );
}

// Fake controllers for the negative meta-tests (§3.6) — defined only in
// this spec file, never in production, never picked up by the glob.
@Controller("roles")
class FakeGuardWithoutMetadataController {
  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  listRoles(): string {
    return "fake";
  }
}

@Controller("roles")
class FakePermissionWithoutJwtController {
  @Get()
  @UseGuards(PermissionsGuard)
  @RequirePermission("roles.view")
  listRoles(): string {
    return "fake";
  }
}

// Fake public controller for the FIX-04 negative meta-test: an
// operation that exists in OpenAPI with x-required-permission: null
// but is NOT in the approved public allowlist (brief §3.1).
@Controller("admin-export")
class FakePublicNotAllowlistedController {
  @Get()
  listExport(): string {
    return "fake";
  }
}

// Fake public controllers for the Step 3 Option 1 negative meta-tests
// (ChatGPT 30/11/2026): a public handler (in the §3.1 allowlist, null
// in OpenAPI) that carries a guard other than PublicRateLimitGuard —
// or PublicRateLimitGuard plus another guard — must FAIL
// classification. The only guard a public handler may carry is
// exactly one PublicRateLimitGuard.
@Controller("products")
class FakePublicWithJwtGuardController {
  @Get()
  @UseGuards(JwtAuthGuard)
  listProducts(): string {
    return "fake";
  }
}

@Controller("products")
class FakePublicWithRateLimitAndJwtGuardController {
  @Get()
  @UseGuards(PublicRateLimitGuard, JwtAuthGuard)
  listProducts(): string {
    return "fake";
  }
}

describe("guard coverage (M06-05, AC-05)", () => {
  const openApi = loadOpenApiDoc();
  const handlers = SCANNED_CONTROLLERS.flatMap((entry) =>
    scanController(entry.controller as unknown as ControllerClass),
  );

  it("finds exactly the 15 production controller files (glob completeness)", () => {
    const srcDir = path.resolve(__dirname, "..");
    const files = findControllerFiles(srcDir);
    // Step 3: 6 files but 7 entries — AdminProductsController and
    // ProductsController share products/products.controller.ts, so the
    // file count is the size of the DISTINCT file set, not the entry
    // count (the old assertion would FAIL here by design). M06-07 Step
    // 2 adds a 7th file (rbac/audit-logs.controller.ts) and an 8th
    // entry; M03-02 Step 2 adds 2 more files
    // (brands/brands.controller.ts, categories/categories.controller.ts)
    // and 4 more entries — 9 files, 12 entries. M03-08 Step 2 adds
    // 1 more file (search/search.controller.ts) and 1 more entry —
    // 10 files, 14 entries. M04-01 Step 1c adds 1 more file
    // (vehicles/makes.controller.ts) and 2 more entries —
    // 11 files, 16 entries. M04-02 Step 1c adds 3 more files
    // (vehicles/models.controller.ts,
    // vehicles/generations.controller.ts,
    // vehicles/variants.controller.ts) and 7 more entries —
    // 14 files, 23 entries. The assertions below
    // derive both numbers from SCANNED_CONTROLLERS, so they stay
    // correct as controllers are added.
    expect(files).toHaveLength(
      new Set(SCANNED_CONTROLLERS.map((entry) => entry.file)).size,
    );
    const scannedNames = new Set(
      SCANNED_CONTROLLERS.map((entry) => entry.name),
    );
    for (const file of files) {
      expect(scannedNames.has(expectedClassName(file))).toBe(true);
    }
  });

  it("scans exactly 81 handlers (80 before M04-07 + products-by-application 1)", () => {
    expect(handlers).toHaveLength(EXPECTED_HANDLER_COUNT);
  });

  it("every M04-05 OpenAPI operation has a scanned handler with the declared permission (Step 5 parity, pending allowlist removed)", () => {
    // M04-05 Step 5 (S5-FIX-05): the 6 fitment admin operations are
    // now declared in OpenAPI, so the Step 3 pending allowlist is
    // gone. Both directions must hold with no allowlist: each
    // operation is declared with its exact x-required-permission,
    // has a real scanned handler carrying that exact permission,
    // and is absent from the reverse-parity missing list.
    const expected: readonly {
      method: string;
      path: string;
      permission: string;
    }[] = [
      {
        method: "POST",
        path: "/admin/products/{productId}/fitments",
        permission: "products.update",
      },
      {
        method: "POST",
        path: "/admin/products/{productId}/fitments/bulk",
        permission: "products.update",
      },
      {
        method: "DELETE",
        path: "/admin/products/{productId}/fitments/{vehicleApplicationId}",
        permission: "products.update",
      },
      {
        method: "GET",
        path: "/admin/products/{productId}/fitments",
        permission: "products.view",
      },
      {
        method: "GET",
        path: "/admin/vehicles/applications/{applicationId}/fitments",
        permission: "products.view",
      },
      {
        method: "GET",
        path: "/admin/products/{productId}/fitment-change-logs",
        permission: "products.view",
      },
    ];
    expect(expected).toHaveLength(6);
    const handlerKeys = new Set(
      handlers.map(
        (h) =>
          `${h.httpMethod.toUpperCase()} ${h.fullPath.replace("/api/v1", "")} ${h.permission ?? ""}`,
      ),
    );
    const missing = openApiOperationsWithoutHandler(openApi, handlers);
    for (const entry of expected) {
      const operation =
        openApi.paths[entry.path]?.[entry.method.toLowerCase() as HttpMethod];
      expect(operation?.["x-required-permission"]).toBe(entry.permission);
      expect(
        handlerKeys.has(`${entry.method} ${entry.path} ${entry.permission}`),
      ).toBe(true);
      expect(missing).not.toContain(`${entry.method} /api/v1${entry.path}`);
    }
  });

  it("classifies every handler into exactly one approved group", () => {
    const results = handlers.map((handler) => ({
      handler: `${handler.httpMethod.toUpperCase()} ${handler.fullPath} (${handler.controller}.${handler.methodName})`,
      result: classifyHandler(handler, openApi),
    }));
    const violations = results.filter((entry) => !entry.result.ok);
    expect(violations).toEqual([]);
    const groups = results.map((entry) => entry.result.group);
    expect(groups.filter((group) => group === "b-permission")).toHaveLength(54);
    expect(groups.filter((group) => group === "a-public")).toHaveLength(23); // M04-07 +1
    expect(groups.filter((group) => group === "c-jwt-only")).toHaveLength(2);
    expect(groups.filter((group) => group === "system")).toHaveLength(2);
  });

  it("every M03-03 OpenAPI operation has a scanned handler (FIX-M03-03-02 parity)", () => {
    // The Step 0 hole: OpenAPI can declare an operation no handler
    // implements, and the handler-only scan passes silently. This test
    // checks the REVERSE direction for the M03-03 operations — each
    // one must have a real scanned handler. (A blanket check over all
    // 100 operations is out of scope: future-task operations such as
    // /search, /vehicles and /orders are declared in OpenAPI but not
    // built yet; they stay provisional or belong to later tasks.)
    const missing = openApiOperationsWithoutHandler(openApi, handlers);
    for (const op of [
      "POST /api/v1/products/{productId}/identifiers",
      "DELETE /api/v1/products/{productId}/identifiers/{identifierId}",
      "GET /api/v1/identifiers/lookup",
    ]) {
      expect(missing).not.toContain(op);
    }
  });

  it("every M03-08 OpenAPI operation has a scanned handler (parity)", () => {
    // Same reverse-direction check as the M03-03 parity test, for the
    // two M03-08 search operations — each one must have a real scanned
    // handler.
    const missing = openApiOperationsWithoutHandler(openApi, handlers);
    for (const op of ["GET /api/v1/search", "GET /api/v1/search/suggest"]) {
      expect(missing).not.toContain(op);
    }
  });

  it("negative control: an OpenAPI operation with no handler is flagged by the parity check (FIX-M03-03-02)", () => {
    // Proves the parity helper is not vacuous: a synthetic doc that
    // adds one declared-but-unbuilt operation must report it.
    const docWithRogueOp: OpenApiDoc = {
      ...openApi,
      paths: {
        ...openApi.paths,
        "/identifiers/fake": { get: { "x-required-permission": null } },
      },
    };
    expect(openApiOperationsWithoutHandler(docWithRogueOp, handlers)).toContain(
      "GET /api/v1/identifiers/fake",
    );
  });

  it("every admin code in OpenAPI is in the permission catalog (except '*')", () => {
    const catalogCodes = loadCatalogCodes();
    expect(catalogCodes.size).toBe(EXPECTED_CATALOG_SIZE);
    const missing: string[] = [];
    for (const [pathTemplate, operations] of Object.entries(openApi.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        const code = operation["x-required-permission"];
        if (code === undefined || code === null || code === "*") {
          continue;
        }
        if (!catalogCodes.has(code)) {
          missing.push(`${method.toUpperCase()} ${pathTemplate}: ${code}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("approved public allowlist has exactly 35 entries (brief §3.1, FIX-04)", () => {
    expect(APPROVED_PUBLIC_ALLOWLIST.size).toBe(EXPECTED_PUBLIC_ALLOWLIST_SIZE);
  });

  it("every allowlist entry is declared public (null) in OpenAPI (FIX-04)", () => {
    const missing: string[] = [];
    for (const entry of APPROVED_PUBLIC_ALLOWLIST) {
      const [method, ...rest] = entry.split(" ");
      const allowlistPath = rest.join(" ");
      const operation =
        openApi.paths[allowlistPath]?.[method.toLowerCase() as HttpMethod];
      if (
        operation === undefined ||
        operation["x-required-permission"] !== null
      ) {
        missing.push(entry);
      }
    }
    expect(missing).toEqual([]);
  });

  it("discovers exactly the 26 production @Controller classes (FIX-05/FIX-06/FIX-07/FIX-08)", () => {
    const srcDir = path.resolve(__dirname, "..");
    // FIX-08: the identities compared here are derived from the SAME
    // single SCANNED_CONTROLLERS structure that feeds scanController(),
    // so discovery and handler scanning cannot drift apart. The sorted
    // toEqual is a BIDIRECTIONAL check: equal sorted arrays prove both
    // that every AST-discovered controller is in the scan set AND that
    // no scanned controller is missing from AST discovery.
    expect(findControllerClasses(srcDir)).toEqual(
      [...SCANNED_IDENTITIES].sort(compareIdentities),
    );
    expect(findUnscannedControllers(srcDir, SCANNED_IDENTITIES)).toEqual([]);
    // Every identity is unique: a duplicate (file, name) pair would
    // silently collapse in the Set comparison inside
    // findUnscannedControllers.
    expect(new Set(SCANNED_IDENTITIES.map(controllerIdentityKey)).size).toBe(
      SCANNED_CONTROLLERS.length,
    );
  });

  it("negative control: dropping a controller from the scan list is caught (FIX-08)", () => {
    const srcDir = path.resolve(__dirname, "..");
    // Derive a reduced scan list that omits UsersController: the
    // completeness check must flag exactly that controller as
    // unscanned, proving a dropped controller cannot slip past.
    const reduced = SCANNED_IDENTITIES.filter(
      (identity) => identity.name !== "UsersController",
    );
    expect(findUnscannedControllers(srcDir, reduced)).toEqual([
      { file: "users/users.controller.ts", name: "UsersController" },
    ]);
  });

  it("negative control: @Controller class outside the scanned list is flagged (FIX-05)", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "m0605-r02-"));
    try {
      // A controller in a file NOT named *.controller.ts — the old
      // filename glob would miss it entirely.
      fs.writeFileSync(
        path.join(tmpDir, "hidden-routes.ts"),
        `@Controller("hidden")\nexport class HiddenController {}\n`,
      );
      expect(findControllerFiles(tmpDir)).toEqual([]);
      expect(findUnscannedControllers(tmpDir, SCANNED_IDENTITIES)).toEqual([
        { file: "hidden-routes.ts", name: "HiddenController" },
      ]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("negative control: same-named controller in another file is flagged (FIX-06)", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "m0605-r03-"));
    try {
      // Same class name as a scanned controller, but in a DIFFERENT
      // file: identity is (file, name), so this pair must be flagged
      // even though "RolesController" alone is a scanned name — the
      // old name-only comparison would have returned [] here.
      fs.mkdirSync(path.join(tmpDir, "other"), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, "other", "roles.controller.ts"),
        `@Controller("other-roles")\nexport class RolesController {}\n`,
      );
      expect(SCANNED_IDENTITIES.map((identity) => identity.name)).toContain(
        "RolesController",
      );
      expect(findControllerClasses(tmpDir)).toEqual([
        { file: "other/roles.controller.ts", name: "RolesController" },
      ]);
      expect(findUnscannedControllers(tmpDir, SCANNED_IDENTITIES)).toEqual([
        { file: "other/roles.controller.ts", name: "RolesController" },
      ]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("negative control: a second @Controller class in the same file is found (FIX-07)", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "m0605-r03-"));
    try {
      // Two decorated classes in ONE file: the AST walk must find
      // both, not just the first. The second one is flagged even when
      // the first is treated as scanned.
      fs.writeFileSync(
        path.join(tmpDir, "two-controllers.ts"),
        `@Controller("first")\nexport class FirstController {}\n\n@Controller("second")\nexport class SecondController {}\n`,
      );
      expect(findControllerClasses(tmpDir)).toEqual([
        { file: "two-controllers.ts", name: "FirstController" },
        { file: "two-controllers.ts", name: "SecondController" },
      ]);
      expect(findUnscannedControllers(tmpDir, SCANNED_IDENTITIES)).toEqual([
        { file: "two-controllers.ts", name: "FirstController" },
        { file: "two-controllers.ts", name: "SecondController" },
      ]);
      expect(
        findUnscannedControllers(tmpDir, [
          ...SCANNED_IDENTITIES,
          { file: "two-controllers.ts", name: "FirstController" },
        ]),
      ).toEqual([{ file: "two-controllers.ts", name: "SecondController" }]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("negative control: public handler not in the approved allowlist is group (a) FAIL (FIX-04)", () => {
    const scanned = scanController(
      FakePublicNotAllowlistedController as unknown as ControllerClass,
    );
    expect(scanned).toHaveLength(1);
    const docWithRoguePublic: OpenApiDoc = {
      ...openApi,
      paths: {
        ...openApi.paths,
        "/admin-export": { get: { "x-required-permission": null } },
      },
    };
    const result = classifyHandler(scanned[0], docWithRoguePublic);
    expect(result.group).toBe("a-public");
    expect(result.ok).toBe(false);
  });

  it("negative control: public handler carrying only JwtAuthGuard is group (a) FAIL (Step 3 Option 1)", () => {
    const scanned = scanController(
      FakePublicWithJwtGuardController as unknown as ControllerClass,
    );
    expect(scanned).toHaveLength(1);
    const result = classifyHandler(scanned[0], openApi);
    expect(result.group).toBe("a-public");
    expect(result.ok).toBe(false);
  });

  it("negative control: public handler carrying PublicRateLimitGuard plus JwtAuthGuard is group (a) FAIL (Step 3 Option 1)", () => {
    const scanned = scanController(
      FakePublicWithRateLimitAndJwtGuardController as unknown as ControllerClass,
    );
    expect(scanned).toHaveLength(1);
    const result = classifyHandler(scanned[0], openApi);
    expect(result.group).toBe("a-public");
    expect(result.ok).toBe(false);
  });

  it("negative control: PermissionsGuard without @RequirePermission is group (d) FAIL", () => {
    const scanned = scanController(
      FakeGuardWithoutMetadataController as unknown as ControllerClass,
    );
    expect(scanned).toHaveLength(1);
    const result = classifyHandler(scanned[0], openApi);
    expect(result.group).toBe("d-missing-metadata");
    expect(result.ok).toBe(false);
  });

  it("negative control: @RequirePermission without JwtAuthGuard is group (b) FAIL", () => {
    const scanned = scanController(
      FakePermissionWithoutJwtController as unknown as ControllerClass,
    );
    expect(scanned).toHaveLength(1);
    const result = classifyHandler(scanned[0], openApi);
    expect(result.group).toBe("b-permission");
    expect(result.ok).toBe(false);
  });
});
