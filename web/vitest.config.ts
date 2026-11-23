import path from "node:path";
import { defineConfig } from "vitest/config";

// Unit tests for the pure logic in lib/ (money, cart, menu, reports).
// Whole-screen checks live in e2e/ (Playwright).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
