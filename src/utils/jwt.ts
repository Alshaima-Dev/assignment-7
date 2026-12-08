import { createHash, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { authConfig } from "../config/auth.js";
import type { Role } from "../generated/prisma/enums.js";

// Tokens are signed with HMAC-SHA256. Access and refresh tokens use different
// secrets AND carry a "typ" claim, so one kind can never be accepted as the other.
// Verification pins the algorithm list to HS256: tokens with "alg": "none" or
// any other algorithm are rejected before the signature is even checked.

const ALGORITHM = "HS256" as const;

const roleSchema = z.enum(["USER", "ADMIN"]);
const subjectSchema = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().positive());

const accessPayloadSchema = z.object({
  sub: subjectSchema,
  role: roleSchema,
  typ: z.literal("access"),
});

const refreshPayloadSchema = z.object({
  sub: subjectSchema,
  jti: z.uuid(),
  typ: z.literal("refresh"),
  exp: z.number().int(),
});

export interface AccessTokenClaims {
  userId: number;
  role: Role;
}

export interface RefreshTokenClaims {
  userId: number;
  tokenId: string;
  expiresAt: Date;
}

/** Thrown for any token that is missing, malformed, expired, forged or of the wrong type. */
export class InvalidTokenError extends Error {
  constructor() {
    super("Invalid token");
  }
}

function verify(token: string, secret: string): unknown {
  try {
    return jwt.verify(token, secret, {
      algorithms: [ALGORITHM],
      issuer: authConfig.issuer,
      audience: authConfig.audience,
    });
  } catch {
    // Expired, bad signature, wrong issuer/audience, malformed: all treated the same.
    throw new InvalidTokenError();
  }
}

export function signAccessToken(userId: number, role: Role): string {
  return jwt.sign({ role, typ: "access" }, authConfig.accessSecret, {
    algorithm: ALGORITHM,
    subject: String(userId),
    issuer: authConfig.issuer,
    audience: authConfig.audience,
    expiresIn: authConfig.accessTtlSeconds,
  });
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  const payload = accessPayloadSchema.safeParse(verify(token, authConfig.accessSecret));
  if (!payload.success) throw new InvalidTokenError();
  return { userId: payload.data.sub, role: payload.data.role };
}

/** Creates a refresh token with a new random ID (the "jti" claim). */
export function signRefreshToken(userId: number): { token: string; tokenId: string; expiresAt: Date } {
  const tokenId = randomUUID();
  const token = jwt.sign({ typ: "refresh" }, authConfig.refreshSecret, {
    algorithm: ALGORITHM,
    subject: String(userId),
    issuer: authConfig.issuer,
    audience: authConfig.audience,
    expiresIn: authConfig.refreshTtlSeconds,
    jwtid: tokenId,
  });
  const { exp } = jwt.decode(token) as { exp: number };
  return { token, tokenId, expiresAt: new Date(exp * 1000) };
}

export function verifyRefreshToken(token: string): RefreshTokenClaims {
  const payload = refreshPayloadSchema.safeParse(verify(token, authConfig.refreshSecret));
  if (!payload.success) throw new InvalidTokenError();
  return {
    userId: payload.data.sub,
    tokenId: payload.data.jti,
    expiresAt: new Date(payload.data.exp * 1000),
  };
}

/**
 * SHA-256 of a refresh token, as stored in the database. A fast hash is enough
 * here (unlike passwords) because the token is long and random, so it cannot
 * be guessed from its hash.
 */
export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");
