import type { RequestHandler } from "express";
import { currentUser } from "../middleware/authenticate.js";
import { loginSchema, refreshTokenBodySchema, registerSchema } from "../models/user.js";
import * as authService from "../services/auth.service.js";

// Token responses must not be stored by browsers or proxies (RFC 6749 §5.1).
const noStore = { "Cache-Control": "no-store", Pragma: "no-cache" };

export const register: RequestHandler = async (request, response) => {
  const input = registerSchema.parse(request.body);
  const user = await authService.register(input);
  response.status(201).json({ user });
};

export const login: RequestHandler = async (request, response) => {
  const input = loginSchema.parse(request.body);
  response.set(noStore).json(await authService.login(input));
};

export const refresh: RequestHandler = async (request, response) => {
  const { refreshToken } = refreshTokenBodySchema.parse(request.body);
  response.set(noStore).json(await authService.refresh(refreshToken));
};

export const logout: RequestHandler = async (request, response) => {
  const { refreshToken } = refreshTokenBodySchema.parse(request.body);
  await authService.logout(currentUser(request).id, refreshToken);
  response.status(204).end();
};
