import type { Request, RequestHandler } from "express";
import type { AuthenticatedUser } from "../models/user.js";
import { InvalidTokenError, verifyAccessToken } from "../utils/jwt.js";
import { ApiError } from "./error-handler.js";

// "Bearer <JWT>": the scheme is case-insensitive (RFC 7235); the token is three base64url parts.
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i;

/**
 * Requires a valid access token in the Authorization header and stores the
 * user it identifies in request.user. Missing, malformed, expired, forged and
 * refresh tokens all get 401. The WWW-Authenticate header tells the client
 * which scheme to use (RFC 6750).
 */
export const authenticate: RequestHandler = (request, response, next) => {
  const header = request.get("authorization");
  if (!header) {
    response.set("WWW-Authenticate", 'Bearer realm="library-api"');
    throw new ApiError(401, "Authentication required");
  }

  const match = BEARER.exec(header.trim());
  try {
    if (!match?.[1]) throw new InvalidTokenError();
    const claims = verifyAccessToken(match[1]);
    request.user = { id: claims.userId, role: claims.role };
  } catch (error) {
    if (!(error instanceof InvalidTokenError)) throw error;
    response.set("WWW-Authenticate", 'Bearer realm="library-api", error="invalid_token"');
    throw new ApiError(401, "Invalid or expired access token");
  }
  next();
};

/** request.user for handlers mounted behind authenticate(). */
export function currentUser(request: Request): AuthenticatedUser {
  if (!request.user) throw new ApiError(401, "Authentication required");
  return request.user;
}
