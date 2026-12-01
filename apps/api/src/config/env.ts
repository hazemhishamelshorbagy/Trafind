/**
 * What: Defines and validates environment variables used by the API.
 * Why: Ensures invalid ports or environments fail early with safe defaults.
 */
import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(4000),

  API_AUTH_TOKEN: z.string().min(1).optional(),
  CORS_ORIGIN: z.string().min(1).default("http://localhost:3000"),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(100),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1).default(60000),
}).superRefine((config, context) => {
  if (config.NODE_ENV === "production" && !config.API_AUTH_TOKEN) {
    context.addIssue({
      code: "custom",
      path: ["API_AUTH_TOKEN"],
      message: "API_AUTH_TOKEN is required in production",
    });
  }
});

export { envSchema };
export const env = envSchema.parse(process.env);