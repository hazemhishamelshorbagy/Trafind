/**
 * What: Converts unexpected server errors into a consistent HTTP 500 response.
 * Why: Prevents raw errors from reaching API consumers and centralizes error logging.
 */
import type { ErrorRequestHandler } from "express";

export const errorHandler: ErrorRequestHandler = (
  err,
  req,
  res,
  next
) => {
  // Log the error as structured JSON, including the request ID for
  // correlation. Never log err.message or String(err) — they may
  // contain database connection strings, secrets, or other sensitive
  // data. Log only safe, non-sensitive fields.
  console.error(
    JSON.stringify({
      level: "error",
      requestId: req.requestId ?? undefined,
      errorName: err instanceof Error ? err.name : undefined,
      httpStatus: 500,
    })
  );

  res.status(500).json({
    success: false,
    error: {
      message: "Internal server error"
    }
  });
};