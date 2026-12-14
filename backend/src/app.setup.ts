import type { INestApplication } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";
import { isAllowedPublicOrigin, isPublicUrl } from "./common/tenant/public-path";

const STAFF_ALLOWED_HEADERS = [
  "Content-Type",
  "Authorization",
  "X-App-Client",
  "Accept",
  "X-User-Id",
  "X-Branch-Id",
  "X-Business-Id",
  "X-Device-Token",
  "X-App-Version",
];

/**
 * HTTP setup shared by main.ts and the e2e tests, so tests exercise the same
 * prefix + CORS rules as production.
 *
 * CORS: staff routes keep the existing permissive policy (the desktop POS and
 * the web apps call from several origins). The guest QR API (/api/public/*) is
 * only callable from the customer web app's origin(s) in WEB_ORIGIN, never
 * with credentials, and accepts no staff/tenant headers.
 */
export function configureApp(app: INestApplication) {
  const express = app as NestExpressApplication;
  express.disable("x-powered-by");
  // Express 5 parses query strings "simple" by default; keep the nested
  // (?a[b]=1) parsing the API has always had.
  express.set("query parser", "extended");
  // Standard protective headers (no sniffing, no framing, HTTPS only, …).
  // This is a JSON API: it serves no pages, so the page-content policy is left
  // to the web app, and pictures (logos, menu photos) stay loadable from it.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );
  // Behind a reverse proxy, set TRUST_PROXY (e.g. "1") so req.ip — which the
  // public rate limiter keys on — is the guest's address, not the proxy's.
  if (process.env.TRUST_PROXY) {
    const v = process.env.TRUST_PROXY;
    express.set("trust proxy", /^\d+$/.test(v) ? Number(v) : v);
  }

  app.enableCors((req: any, cb: (err: Error | null, options: any) => void) => {
    if (isPublicUrl(req.originalUrl ?? req.url)) {
      const origin = req.headers?.origin as string | undefined;
      cb(null, {
        origin: isAllowedPublicOrigin(origin),
        credentials: false,
        // PUT: the guest's receipt photo (/public/payments/transfer/:ref/photo)
        methods: ["GET", "POST", "PUT", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Accept", "If-None-Match", "X-Customer-Session"],
        exposedHeaders: ["ETag", "Retry-After"],
      });
      return;
    }
    // Staff clients (till app, web apps) call from several origins and prove
    // who they are with headers (device token, sign-in token) — never cookies,
    // so the browser is told not to send any.
    cb(null, {
      origin: "*",
      credentials: false,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: STAFF_ALLOWED_HEADERS,
    });
  });
  // Logo and menu photo uploads arrive as the image bytes themselves (already
  // resized on the owner's device), not as JSON — see BranchImagesService.
  express.useBodyParser("raw", { type: ["image/jpeg", "image/png", "image/webp"], limit: "3mb" });
  app.setGlobalPrefix("api");
}
