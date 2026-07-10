import express, { type Express } from "express";
import { env } from "./config/env.config";
import { httpLogger } from "./config/httpLogger.config";
import { mountSwagger } from "./config/swagger.config";
import { router } from "./routes";
import { notFoundHandler } from "./middlewares/notFound.middleware";
import { errorHandler } from "./middlewares/error.middleware";

import cors from "cors";

/**
 * Builds and configures the Express application.
 * Kept separate from server.ts so the app can be imported directly
 * in tests (e.g. with supertest) without binding a real port.
 */
export function createApp(): Express {
  const app = express();

  // Trust proxy (needed for correct req.ip / secure cookies behind a load balancer)
  app.set("trust proxy", true);

  // ---- Core middleware ----
  app.use(
    cors({
      origin: "http://localhost:5173",
      credentials: true,
    })
  );

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(httpLogger);

  // ---- API docs ----
  mountSwagger(app);

  // ---- Routes ----
  app.use(env.API_PREFIX, router);

  // ---- 404 + Global error handler (must be last, in this order) ----
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
