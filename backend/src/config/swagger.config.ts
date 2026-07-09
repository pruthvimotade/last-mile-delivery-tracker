import type { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { env } from "./env.config";

/**
 * Minimal OpenAPI document. Business modules will extend `paths`/`components`
 * as they are implemented — nothing beyond infrastructure is defined here.
 */
const swaggerDocument = {
  openapi: "3.0.0",
  info: {
    title: "Logistics Platform API",
    version: "1.0.0",
    description: "Backend infrastructure for the logistics platform.",
  },
  servers: [{ url: env.API_PREFIX }],
  paths: {},
};

export function mountSwagger(app: Express): void {
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}
