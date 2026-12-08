import type { AuthenticatedUser } from "../models/user.js";

// Adds request.user to Express's Request type. authenticate() sets it after a
// valid access token; handlers behind authenticate() can rely on it.
declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export {};
