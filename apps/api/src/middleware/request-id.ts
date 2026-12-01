/**
 * What: Generates a server-side request ID for every incoming HTTP request.
 * Why: Provides request correlation for structured logs without trusting
 * client-provided headers. The generated ID is returned in the
 * X-Request-Id response header so clients can reference it in support.
 */
import type { RequestHandler } from "express";
import { randomUUID } from "node:crypto";

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export const requestIdMiddleware: RequestHandler = (req, res, next) => {
  // Generate a trustworthy server-side ID. Never trust incoming
  // X-Request-Id headers as the authoritative correlation ID.
  const requestId = randomUUID();

  req.requestId = requestId;

  // Log the request start as structured JSON. Only the path is logged
  // to avoid leaking query parameters.
  console.log(
    JSON.stringify({
      level: "info",
      requestId,
      method: req.method,
      path: req.path,
    })
  );

  // Return the generated ID to the client.
  res.setHeader("X-Request-Id", requestId);

  next();
};
