import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    env: {
      DATABASE_URL: "postgresql://localhost:1/delivery_unit_tests",
      JWT_SECRET: "unit-tests-only",
      CORS_ORIGIN: "http://localhost:5173",
    },
    include: ["src/**/*.test.ts", "src/**/*.spec.ts"],
    coverage: {
      provider: "v8",
      include: [
        "src/modules/pricing/**",
        "src/modules/assignment/**",
      ],
    },
  },
});
