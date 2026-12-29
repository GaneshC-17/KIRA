import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, "NOT_FOUND", `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, _req, res, _next) {
  let statusCode = 500;
  let code = "INTERNAL_ERROR";
  let message = "An unexpected error occurred";
  let details;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err?.name === "CastError") {
    statusCode = 400;
    code = "INVALID_ID";
    message = `Invalid identifier for field "${err.path}"`;
  } else if (err?.code === 11000) {
    statusCode = 409;
    code = "DUPLICATE_RESOURCE";
    const field = Object.keys(err.keyPattern || {})[0];
    message = field ? `A record with this ${field} already exists` : "Duplicate resource conflict";
  } else if (err?.name === "ValidationError") {
    statusCode = 400;
    code = "MONGOOSE_VALIDATION_ERROR";
    message = "Database validation failed";
    details = Object.values(err.errors || {}).map((e) => ({
      path: e.path,
      message: e.message,
    }));
  } else if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
    statusCode = 401;
    code = "INVALID_TOKEN";
    message = "Invalid or expired authentication token";
  }

  if (statusCode >= 500 && env.NODE_ENV !== "test") {
    console.error("[ERROR]", err);
  }

  const errorBody = { code, message };
  if (details !== undefined) {
    errorBody.details = details;
  }

  res.status(statusCode).json({
    success: false,
    error: errorBody,
  });
}
