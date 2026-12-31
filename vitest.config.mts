import path from "node:path";
import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: { env: { WHATSAPP_ENABLED: "true" }, include: ["tests/unit/**/*.test.ts", "tests/db/**/*.test.ts"], fileParallelism: false, testTimeout: 30000, hookTimeout: 30000 },
});
