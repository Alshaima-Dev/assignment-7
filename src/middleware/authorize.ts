import type { RequestHandler } from "express";
import type { Role } from "../generated/prisma/enums.js";
import { ApiError } from "./error-handler.js";

/**
 * Allows the request only if the authenticated user has one of the given roles.
 * Use it after authenticate(): no user gives 401, a user with another role gives 403.
 *
 *   router.post("/", authenticate, authorize("ADMIN"), handler)
 */
export function authorize(...allowedRoles: [Role, ...Role[]]): RequestHandler {
  return (request, _response, next) => {
    if (!request.user) throw new ApiError(401, "Authentication required");
    if (!allowedRoles.includes(request.user.role)) throw new ApiError(403, "Insufficient permissions");
    next();
  };
}
