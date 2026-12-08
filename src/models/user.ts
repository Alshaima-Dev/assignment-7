import { z } from "zod";
import type { Role } from "../generated/prisma/enums.js";
import { MAX_PASSWORD_BYTES, passwordByteLength } from "../utils/password.js";

/** Emails are trimmed and lower-cased before validation and storage. */
export const emailSchema = z.string()
  .trim()
  .toLowerCase()
  .max(254, "Email must be at most 254 characters")
  .pipe(z.email("Invalid email address"));

/**
 * Password rules for new accounts: 8+ characters, at least one letter and one
 * digit, and at most 72 bytes (the bcrypt limit). Not trimmed: spaces count.
 */
export const newPasswordSchema = z.string()
  .min(8, "Password must be at least 8 characters")
  .refine((password) => passwordByteLength(password) <= MAX_PASSWORD_BYTES, {
    message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes`,
  })
  .refine((password) => /\p{L}/u.test(password) && /\p{N}/u.test(password), {
    message: "Password must contain at least one letter and one number",
  });

/**
 * POST /api/auth/register. strictObject rejects unknown keys, so a client
 * that sends "role": "ADMIN" (or any other extra field) gets 400 and no account.
 */
export const registerSchema = z.strictObject({
  email: emailSchema,
  password: newPasswordSchema,
});

/**
 * POST /api/auth/login. The password rules are not repeated here: a login
 * attempt only needs a non-empty string, and wrong passwords get the same
 * generic 401 whatever they look like.
 */
export const loginSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(1024),
});

/** POST /api/auth/refresh and POST /api/auth/logout. */
export const refreshTokenBodySchema = z.strictObject({
  refreshToken: z.string().min(1, "refreshToken is required").max(4096),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

/** The user fields the API may return. passwordHash is never part of it. */
export interface PublicUser {
  id: number;
  email: string;
  role: Role;
  createdAt: Date;
  updatedAt: Date;
}

/** Prisma `select` that reads only the public fields. */
export const publicUserSelect = {
  id: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** The identity that authenticate() attaches to request.user. */
export interface AuthenticatedUser {
  id: number;
  role: Role;
}
