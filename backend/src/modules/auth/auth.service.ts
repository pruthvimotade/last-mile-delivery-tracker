import bcrypt from "bcrypt";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../../config/env.config";
import { logger } from "../../config/logger.config";
import { ApiError } from "../../utils/ApiError";
import { authRepository } from "./auth.repository";
import type { AuthResponse, JwtPayload, UserProfile } from "./auth.types";
import type { LoginInput, RegisterInput } from "./auth.validation";

const SALT_ROUNDS = 12;

// ─── Token helpers ──────────────────────────────────────────────────────────

function signAccessToken(payload: JwtPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

export function verifyAccessToken(token: string): JwtPayload {
  try {
    return jwt.verify(token, env.JWT_SECRET) as JwtPayload;
  } catch {
    throw ApiError.unauthorized("Invalid or expired token");
  }
}

// ─── Service ────────────────────────────────────────────────────────────────

export const authService = {
  /**
   * Internal helper to create a user (hashes password, checks duplicates).
   * Used by both public registration and admin provisioning.
   */
  async createUser(input: RegisterInput) {
    // Check for duplicate email
    const existingEmail = await authRepository.findByEmail(input.email);
    if (existingEmail) {
      throw ApiError.badRequest("Email is already registered");
    }

    // Check for duplicate phone (if provided)
    if (input.phone) {
      const existingPhone = await authRepository.findByPhone(input.phone);
      if (existingPhone) {
        throw ApiError.badRequest("Phone number is already registered");
      }
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(input.password, SALT_ROUNDS);

    // Create user
    const user = await authRepository.createUser({
      email: input.email,
      name: input.name,
      phone: input.phone,
      password: hashedPassword,
      role: input.role,
    });

    logger.info({ userId: user.id, email: user.email, role: user.role }, "New user registered/provisioned");
    return user;
  },

  /**
   * Register a new account. Privileged roles must be provisioned in production.
   */
  async register(input: RegisterInput): Promise<AuthResponse> {
    if (input.role !== "CUSTOMER" && !env.ALLOW_PRIVILEGED_SELF_REGISTRATION) {
      throw ApiError.forbidden(
        "Admin and Delivery Agent accounts must be provisioned by an administrator",
      );
    }

    const user = await this.createUser(input);

    // Generate token
    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
    });

    return {
      user,
      tokens: { accessToken },
    };
  },

  /**
   * Authenticate a user with email and password.
   */
  async login(input: LoginInput): Promise<AuthResponse> {
    // Find user with password
    const user = await authRepository.findByEmailWithPassword(input.email);
    if (!user) {
      throw ApiError.unauthorized("Invalid email or password");
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(input.password, user.password);
    if (!isPasswordValid) {
      throw ApiError.unauthorized("Invalid email or password");
    }

    // Check account status
    if (user.status !== "ACTIVE") {
      throw ApiError.forbidden("Account is not active. Please contact support.");
    }
    if (!user.isVerified) {
      throw ApiError.forbidden("Please verify your email first.");
    }
    if (user.role !== input.role) {
      throw ApiError.unauthorized("Unauthorized account");
    }

    logger.info({ userId: user.id, email: user.email }, "User logged in");

    // Generate token
    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
    });

    // Return user without password
    const { password: _, ...userProfile } = user;

    return {
      user: userProfile,
      tokens: { accessToken },
    };
  },

  /**
   * Get current user profile by ID.
   */
  async getProfile(userId: string): Promise<UserProfile> {
    const user = await authRepository.findById(userId);
    if (!user) {
      throw ApiError.notFound("User not found");
    }

    return user;
  },
};
