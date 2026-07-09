import { Router } from "express";
import { healthRouter } from "./health.routes";

/**
 * Single point where every feature module's router gets mounted.
 * When business modules are built (e.g. src/modules/auth, src/modules/orders),
 * their routers are imported and registered here — nothing else needs to change.
 *
 * Example (future, not implemented now):
 *   import { authRouter } from "../modules/auth/auth.routes";
 *   router.use("/auth", authRouter);
 */
export const router = Router();

router.use("/health", healthRouter);
