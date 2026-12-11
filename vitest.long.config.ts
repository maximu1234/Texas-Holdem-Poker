import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/math/aa-vs-kk.long.test.ts"],
    testTimeout: 180_000,
  },
});
