import type { NextFunction, Request, Response } from "express";
import type { JwtPayload } from "jsonwebtoken";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import { isAuthSessionActive } from "./accounts.js";
import { config } from "./config.js";

export class HttpError extends Error {
  constructor(public status: number, message: string, public code = "REQUEST_FAILED") {
    super(message);
  }
}

export function asyncHandler(
  handler: (request: Request, response: Response, next: NextFunction) => Promise<unknown>,
) {
  return (request: Request, response: Response, next: NextFunction) => {
    void handler(request, response, next).catch(next);
  };
}

export const authenticate = asyncHandler(async (request: Request, _response: Response, next: NextFunction) => {
  const token = request.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) throw new HttpError(401, "Authentication is required", "UNAUTHENTICATED");

  let payload: string | JwtPayload;
  try {
    payload = jwt.verify(token, config.JWT_SECRET);
  } catch (error) {
    throw new HttpError(401, "Invalid or expired access token", "INVALID_TOKEN");
  }
  if (
    typeof payload === "string"
    || typeof payload.sub !== "string"
    || typeof payload.sid !== "string"
    || (payload.role !== "student" && payload.role !== "admin")
  ) {
    throw new HttpError(401, "Invalid access token", "INVALID_TOKEN");
  }
  if (!(await isAuthSessionActive(payload.sid, payload.sub, payload.role))) {
    throw new HttpError(401, "This session is no longer active.", "SESSION_REVOKED");
  }
  request.user = payload as Express.Request["user"];
  next();
});

export function requireAdmin(request: Request, _response: Response, next: NextFunction) {
  if (request.user?.role !== "admin") return next(new HttpError(403, "Administrator access is required", "FORBIDDEN"));
  next();
}

export function parseObjectId(value: string) {
  if (!Types.ObjectId.isValid(value)) throw new HttpError(400, "Invalid record id", "INVALID_ID");
  return new Types.ObjectId(value);
}

export function routeParam(value: string | string[] | undefined) {
  if (typeof value !== "string") throw new HttpError(400, "Invalid route parameter", "INVALID_PARAM");
  return value;
}

export function errorHandler(error: unknown, _request: Request, response: Response, _next: NextFunction) {
  if (error instanceof HttpError) {
    return response.status(error.status).json({ error: { code: error.code, message: error.message } });
  }
  if (error instanceof Error && error.name === "ZodError") {
    return response.status(400).json({ error: { code: "VALIDATION_FAILED", message: error.message } });
  }
  if (error instanceof Error && error.name === "ValidationError") {
    return response.status(400).json({ error: { code: "VALIDATION_FAILED", message: error.message } });
  }
  if (error instanceof Error && error.name === "CastError") {
    return response.status(400).json({ error: { code: "INVALID_ID", message: "Invalid record id" } });
  }
  if (error instanceof Error && "code" in error && error.code === 11000) {
    return response.status(409).json({ error: { code: "DUPLICATE_RECORD", message: "A record with that value already exists" } });
  }
  if (error instanceof Error && error.name === "MulterError") {
    return response.status(400).json({ error: { code: "UPLOAD_FAILED", message: error.message } });
  }
  console.error("Unhandled API error", error);
  return response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" } });
}
