/**
 * What: Configures the Express application, middleware, routes, and HTTP port.
 * Why: Keeps API startup wiring separate from the server process entry point.
 */
import express from "express";

import healthRouter from "./routes/health.routes.js";
import marketRouter from "./routes/market.routes.js";
import newsRouter from "./routes/news.routes.js";
import backtestRouter from "./routes/backtest.routes.js";
import paperTradingRouter from "./routes/paper-trading.routes.js";
import researchRouter from "./routes/research.routes.js";

import { requestIdMiddleware } from "./middleware/request-id.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { env } from "./config/env.js";
import { configureApiSecurity } from "./middleware/api-security.js";
import { readLog } from "./services/exposure-records.js";

const app = express();

app.use(requestIdMiddleware);

configureApiSecurity(app, {
  apiAuthToken: env.API_AUTH_TOKEN,
  corsOrigin: env.CORS_ORIGIN,
  rateLimitMax: env.RATE_LIMIT_MAX,
  rateLimitWindowMs: env.RATE_LIMIT_WINDOW_MS,
});

app.use(express.json());

app.use("/api", healthRouter);
// Market-data reads are logged for Lina's exposure audit; health checks and news are not.
const logReads = readLog();
app.use(["/api/market", "/api/backtests", "/api/paper-trading", "/api/research"], logReads);
app.use("/api/market", marketRouter);
app.use("/api/news", newsRouter);
app.use("/api/backtests", backtestRouter);
app.use("/api/paper-trading", paperTradingRouter);
app.use("/api/research", researchRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;