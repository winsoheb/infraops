import { Router } from "express";
import rateLimit from "express-rate-limit";
import { requireAuth, requireCsrf } from "../../middleware/auth.middleware.js";
import {
  demoLoginHandler,
  loginHandler,
  logoutHandler,
  meHandler,
} from "./auth.controller.js";

const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    status: "error",
    message: "Too many login attempts, please try again later.",
  },
});

export const authRouter = Router();

authRouter.post("/login", loginRateLimiter, loginHandler);
authRouter.post("/demo-login", loginRateLimiter, demoLoginHandler);
authRouter.post("/demo-exit", requireAuth, requireCsrf, logoutHandler);
authRouter.post("/logout", requireAuth, requireCsrf, logoutHandler);
authRouter.get("/me", requireAuth, meHandler);
