import { Router } from "express";
import * as authController from "../controllers/auth.controller.js";
import { authenticate } from "../middleware/authenticate.js";

const authRouter = Router();

// Public
authRouter.post("/register", authController.register);
authRouter.post("/login", authController.login);
authRouter.post("/refresh", authController.refresh);

// Any signed-in user (USER or ADMIN); the refresh token must be their own.
authRouter.post("/logout", authenticate, authController.logout);

export default authRouter;
