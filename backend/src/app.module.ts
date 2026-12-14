import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { AuthModule } from "./auth/auth.module";
import { BrandsModule } from "./brands/brands.module";
import { CategoriesModule } from "./categories/categories.module";
import { PermissionsCatalogModule } from "./permissions-catalog/permissions-catalog.module";
import { validateAuthEnv } from "./auth/auth.config";
import { PrismaModule } from "./prisma/prisma.module";
import { ProductsModule } from "./products/products.module";
import { QueueModule } from "./queue/queue.module";
import { RbacModule } from "./rbac/rbac.module";
import { RedisModule } from "./redis/redis.module";
import { validateRedisEnv } from "./redis/redis.config";
import { RolesModule } from "./roles/roles.module";
import { SearchModule } from "./search/search.module";
import { UsersModule } from "./users/users.module";
import { validateMeilisearchEnv } from "./search/meilisearch.config";
import { validateSwaggerEnv } from "./swagger";
import { VehiclesModule } from "./vehicles/vehicles.module";
import { FitmentsModule } from "./fitments/fitments.module";

@Module({
  imports: [
    // Loads .env (local) — real secrets never enter git; see .env.example.
    // validateRedisEnv + validateMeilisearchEnv + validateAuthEnv fail fast
    // on malformed variables (M02-02, M02-03, M02-05 AC-13).
    // M06-05 Step 2A (D-2): validateSwaggerEnv fails fast on an invalid
    // SWAGGER_ENABLED value; unset / empty / "false" disables Swagger.
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (config) =>
        validateAuthEnv(
          validateMeilisearchEnv(validateRedisEnv(validateSwaggerEnv(config))),
        ),
    }),
    PrismaModule,
    RedisModule,
    QueueModule,
    SearchModule,
    AuthModule,
    // M02-06: RBAC foundation (guard + shared resolve). RbacModule is
    // imported but no controller is registered here — admin endpoints
    // attach PermissionsGuard explicitly in their own modules (M03+).
    RbacModule,
    // M06-02: Roles CRUD endpoints (6 operations, RB-15).
    RolesModule,
    // M06-03: Permission Catalog API (1 endpoint, RB-15).
    PermissionsCatalogModule,
    // M06-04: User Role Assignment & User Permission Exceptions
    // (4 endpoints, RB-15).
    UsersModule,
    // M03-01: Products endpoints (7 operations: 5 admin + 2 public).
    ProductsModule,
    // M03-02: Categories + Brands endpoints (7 + 7 operations: 3 admin
    // mutations + 1 admin list + 3 public each).
    CategoriesModule,
    BrandsModule,
    // M04-01: Vehicles endpoints — makes first (6 operations: 3 admin
    // mutations + 1 admin list + 2 public). Models/generations/
    // variants/applications join this module in M04-02/M04-04.
    VehiclesModule,
    // M04-05 Step 3: fitment attach/detach admin endpoints (6 ops).
    FitmentsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
