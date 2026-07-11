import "dotenv/config";
import { z } from "zod";

/**
 * Defines and validates every environment variable the application needs.
 * The process exits immediately if a required variable is missing or malformed,
 * so misconfiguration is caught at boot time, not at runtime deep in a request.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  API_PREFIX: z.string().default("/api/v1"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  JWT_SECRET: z.string().min(1, "JWT_SECRET is required"),
  JWT_EXPIRES_IN: z.string().default("1d"),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  SMTP_HOST: z.string().min(1, "SMTP_HOST is required"),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().min(1, "SMTP_USER is required"),
  SMTP_PASS: z.string().min(1, "SMTP_PASS is required"),
  SMTP_FROM: z.string().email("SMTP_FROM must be a valid email address"),

  /** Comma-separated list of allowed browser origins. */
  CORS_ORIGIN: z.string().trim().optional(),

  /** Maximum straight-line distance for auto-assignment candidates. */
  AGENT_ASSIGNMENT_RADIUS_KM: z.coerce.number().positive().max(200).default(50),

  /** Enables privileged account creation only for explicitly configured local demos. */
  ALLOW_PRIVILEGED_SELF_REGISTRATION: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
}).superRefine((value, context) => {
  if (value.NODE_ENV !== "development" && !value.CORS_ORIGIN) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["CORS_ORIGIN"],
      message: "CORS_ORIGIN is required outside development",
    });
  }
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error("❌ Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  // Local Vite is the only implicit browser origin. Deployed environments
  // must opt in to every allowed frontend origin through CORS_ORIGIN.
  CORS_ORIGIN: parsed.data.CORS_ORIGIN ?? "http://localhost:5173",
};
export type Env = typeof env;
