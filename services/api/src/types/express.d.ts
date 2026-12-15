import type { JwtPayload } from "jsonwebtoken";

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload & { sub: string; sid: string; role: "student" | "admin" };
    }
  }
}

export {};
