import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { configureApp } from "./app-setup";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Global prefix + validation + auth exception filter (see app-setup.ts —
  // the same setup e2e specs use so the test app matches production).
  configureApp(app);

  // CORS: frontend + admin origins only. Tighten per environment in M02.
  const allowedOrigins = [
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
    process.env.NEXT_PUBLIC_ADMIN_URL ?? "http://localhost:3001",
  ];
  // M06-02 Pha 2 Rev 02 (P-07): expose ETag so the admin (another origin)
  // can read it for If-Match on PUT matrix (API_SPEC §15). No contract
  // change — ETag/If-Match already exist; this only makes the header
  // readable cross-origin.
  app.enableCors({
    origin: allowedOrigins,
    exposedHeaders: ["ETag"],
  });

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

  const port = Number(process.env.PORT ?? 3002);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`SEECARAUTO backend listening on port ${port}`);
}
bootstrap();
