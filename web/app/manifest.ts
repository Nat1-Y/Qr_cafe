import type { MetadataRoute } from "next";
import { BRAND, PLATFORM } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: PLATFORM.full,
    short_name: PLATFORM.product,
    description: PLATFORM.description,
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: BRAND.canvas,
    theme_color: BRAND.canvas,
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
