import { Router } from "express";
import { asyncHandler } from "../../utils/asyncHandler";
import { validate } from "../../middlewares/validate.middleware";
import { register, login, getMe } from "./auth.controller";
import { authenticate } from "./auth.middleware";
import { registerSchema, loginSchema } from "./auth.validation";

export const authRouter = Router();

// POST /api/v1/auth/register
authRouter.post("/register", validate(registerSchema), asyncHandler(register));

// POST /api/v1/auth/login
authRouter.post("/login", validate(loginSchema), asyncHandler(login));

// GET /api/v1/auth/me  (protected)
authRouter.get("/me", authenticate, asyncHandler(getMe));
