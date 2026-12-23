import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp } from "./app.setup";
import * as dotenv from "dotenv";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { isProduction, jwtSecret } from "./common/config/secrets";
import { logCheckEtSetup } from "./modules/payment/transfer/checket";

async function bootstrap() {
  // The database keeps times as UTC without a zone, and the pg driver writes
  // Date values in the process's own zone. On a server in UTC+3 (e.g. a
  // Windows PC) a "today" window was then shifted 3 hours and missed early
  // payments. Run in UTC everywhere, like the Docker image; branch time
  // zones are handled explicitly (common/time/branch-timezone.ts).
  process.env.TZ = "UTC";
  dotenv.config();
  // Stop here, with a clear message, if the signing key is missing or weak.
  jwtSecret();
  // rawBody: payment provider webhooks verify signatures over the exact bytes.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApp(app);

  // The API docs list every route and field: handy while building, a map for
  // an attacker on a live server. Off in production unless asked for.
  if (!isProduction() || process.env.ENABLE_API_DOCS === "true") {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("Cafe API")
      .setDescription("API documentation for the Café Management System")
      .setVersion("1.0")
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("api/docs", app, document);
  }

  const port = process.env.PORT ? Number(process.env.PORT) : 3000;
  await app.listen(port);
  console.log(`🚀 Server listening on http://localhost:${port}`);
  logCheckEtSetup();
}

bootstrap();
