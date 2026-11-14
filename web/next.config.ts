import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit a minimal standalone server bundle for Docker deployment.
  output: "standalone",
  // This app has its own lockfile; don't let Next guess a parent folder as the
  // workspace root when another lockfile sits higher up (e.g. a home/OneDrive
  // folder) — that breaks routing and Tailwind's source scanning in dev.
  turbopack: { root: path.join(__dirname) },
  // Don't tell the world which framework runs here.
  poweredByHeader: false,
  // Protective headers on every page: no framing by other sites (stops
  // click-tricking the dashboard), no content-type guessing, less leaked in
  // the Referer, HTTPS only once seen over HTTPS, and only the camera (QR
  // scanner) of the device features.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
