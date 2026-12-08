import { z } from "zod";

// Authentication settings come from environment variables (see .env.example).
// They are checked once, when this module is first imported, so a missing or
// weak secret stops the server at startup instead of failing on a request.
// Error messages name the variable, never its value.

const secret = (name: string) =>
  z.string({ error: `${name} is not set. Copy .env.example to .env and fill it in.` })
    .min(32, `${name} must be at least 32 characters long. Generate one with: node -e "console.log(require('crypto').randomBytes(64).toString('base64url'))"`);

const seconds = z.coerce.number().int().positive();

const authEnvSchema = z.object({
  JWT_ACCESS_SECRET: secret("JWT_ACCESS_SECRET"),
  JWT_REFRESH_SECRET: secret("JWT_REFRESH_SECRET"),
  JWT_ISSUER: z.string().min(1).default("library-api"),
  JWT_AUDIENCE: z.string().min(1).default("library-api-clients"),
  /** Access token lifetime in seconds. Default 900 (15 minutes). */
  JWT_ACCESS_TTL_SECONDS: seconds.default(900),
  /** Refresh token lifetime in seconds. Default 604800 (7 days). */
  JWT_REFRESH_TTL_SECONDS: seconds.default(604_800),
}).refine((env) => env.JWT_ACCESS_SECRET !== env.JWT_REFRESH_SECRET, {
  message: "JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different",
});

function loadAuthConfig() {
  const result = authEnvSchema.safeParse(process.env);
  if (!result.success) {
    // Only the messages are shown; they never contain the secret values.
    const messages = result.error.issues.map((issue) => `- ${issue.message}`).join("\n");
    throw new Error(`Invalid authentication configuration:\n${messages}`);
  }
  const env = result.data;
  return {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
    refreshTtlSeconds: env.JWT_REFRESH_TTL_SECONDS,
  } as const;
}

export const authConfig = loadAuthConfig();
