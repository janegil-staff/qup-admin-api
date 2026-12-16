// src/app.js
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { originCheck, proxyGate } from "./middleware/security.js";
import routes from "./routes/index.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", env.trustProxy);
  app.disable("x-powered-by");

  app.use(helmet());
  app.use("/api", (req, res, next) => (req.path === "/hit" ? next() : express.json({ limit: "20kb" })(req, res, next)));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  app.use("/api", proxyGate, originCheck, routes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
