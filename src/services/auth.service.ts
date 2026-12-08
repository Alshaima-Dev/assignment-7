import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../db/prisma.js";
import { authConfig } from "../config/auth.js";
import { ApiError } from "../middleware/error-handler.js";
import { publicUserSelect, type LoginInput, type PublicUser, type RegisterInput } from "../models/user.js";
import { hashPassword, simulatePasswordCheck, verifyPassword } from "../utils/password.js";
import {
  hashToken,
  InvalidTokenError,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type RefreshTokenClaims,
} from "../utils/jwt.js";
import type { Role } from "../generated/prisma/enums.js";

export interface TokenPair {
  tokenType: "Bearer";
  accessToken: string;
  /** Access token lifetime in seconds. */
  expiresIn: number;
  refreshToken: string;
}

const INVALID_CREDENTIALS = "Invalid email or password";
const INVALID_REFRESH_TOKEN = "Invalid or expired refresh token";

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

type Db = Prisma.TransactionClient | typeof prisma;

/** Signs a new access token and a new refresh token, and stores the refresh token's hash. */
async function issueTokens(db: Db, userId: number, role: Role): Promise<TokenPair & { tokenId: string }> {
  const refresh = signRefreshToken(userId);
  await db.refreshToken.create({
    data: {
      id: refresh.tokenId,
      tokenHash: hashToken(refresh.token),
      userId,
      expiresAt: refresh.expiresAt,
    },
  });
  return {
    tokenType: "Bearer",
    accessToken: signAccessToken(userId, role),
    expiresIn: authConfig.accessTtlSeconds,
    refreshToken: refresh.token,
    tokenId: refresh.tokenId,
  };
}

function readRefreshToken(token: string): RefreshTokenClaims {
  try {
    return verifyRefreshToken(token);
  } catch (error) {
    if (error instanceof InvalidTokenError) throw new ApiError(401, INVALID_REFRESH_TOKEN);
    throw error;
  }
}

/** Creates a USER account. The role is never taken from the request. */
export async function register(input: RegisterInput): Promise<PublicUser> {
  const passwordHash = await hashPassword(input.password);
  try {
    return await prisma.user.create({
      data: { email: input.email, passwordHash, role: "USER" },
      select: publicUserSelect,
    });
  } catch (error) {
    // The unique index on users.email decides, so two parallel requests with
    // the same email cannot both succeed.
    if (isUniqueViolation(error)) throw new ApiError(409, "Email is already registered");
    throw error;
  }
}

/** Checks the credentials and returns a new token pair. Every failure gets the same message. */
export async function login(input: LoginInput): Promise<TokenPair & { user: PublicUser }> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    select: { ...publicUserSelect, passwordHash: true },
  });

  const valid = user
    ? await verifyPassword(input.password, user.passwordHash)
    : await simulatePasswordCheck(input.password);
  if (!user || !valid) throw new ApiError(401, INVALID_CREDENTIALS);

  const { passwordHash: _omitted, ...publicUser } = user;
  const { tokenId: _tokenId, ...tokens } = await issueTokens(prisma, user.id, user.role);
  return { ...tokens, user: publicUser };
}

/**
 * Refresh-token rotation. The presented token is revoked and a new pair is
 * issued in one database transaction. The revoke is a conditional UPDATE
 * (only if the row is still active), so if the same token is sent twice at
 * the same time, only one request can win.
 *
 * Reuse detection: a token that is valid (correct signature, not expired) but
 * already revoked has been used before, so it may have been stolen. All of
 * that user's active refresh tokens are then revoked, which logs out every
 * session and forces a new login.
 */
export async function refresh(refreshToken: string): Promise<TokenPair> {
  const claims = readRefreshToken(refreshToken);
  const tokenHash = hashToken(refreshToken);

  const outcome = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const { count } = await tx.refreshToken.updateMany({
      where: { id: claims.tokenId, tokenHash, userId: claims.userId, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });

    if (count !== 1) {
      const known = await tx.refreshToken.findUnique({
        where: { id: claims.tokenId },
        select: { tokenHash: true, userId: true, revokedAt: true },
      });
      if (known && known.tokenHash === tokenHash && known.revokedAt !== null) {
        await tx.refreshToken.updateMany({
          where: { userId: known.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        return { kind: "reused" } as const;
      }
      return { kind: "invalid" } as const;
    }

    const user = await tx.user.findUnique({ where: { id: claims.userId }, select: { id: true, role: true } });
    if (!user) return { kind: "invalid" } as const;

    // The role is read from the database, so a role change applies at the next refresh.
    const { tokenId, ...tokens } = await issueTokens(tx, user.id, user.role);
    await tx.refreshToken.update({ where: { id: claims.tokenId }, data: { replacedById: tokenId } });
    return { kind: "rotated", tokens } as const;
  });

  if (outcome.kind !== "rotated") throw new ApiError(401, INVALID_REFRESH_TOKEN);
  return outcome.tokens;
}

/**
 * Revokes one refresh token of the signed-in user. The token must be valid
 * and must belong to that user; otherwise the request fails with 401 and
 * nothing is changed. Logging out twice with the same token is not an error.
 */
export async function logout(userId: number, refreshToken: string): Promise<void> {
  const claims = readRefreshToken(refreshToken);
  if (claims.userId !== userId) throw new ApiError(401, INVALID_REFRESH_TOKEN);

  const token = await prisma.refreshToken.findUnique({
    where: { id: claims.tokenId },
    select: { userId: true, tokenHash: true },
  });
  if (!token || token.userId !== userId || token.tokenHash !== hashToken(refreshToken)) {
    throw new ApiError(401, INVALID_REFRESH_TOKEN);
  }

  await prisma.refreshToken.updateMany({
    where: { id: claims.tokenId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
