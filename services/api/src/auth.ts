import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  AUTH_SESSION_MAX_AGE_MS,
  createAuthSession,
  createAccount,
  getAccountByEmail,
  getAccountById,
  getAuthSession,
  revokeAuthSession,
  rotateAuthSession,
  type Account,
} from "./accounts.js";
import { z } from "zod";
import { config } from "./config.js";
import { asyncHandler, authenticate, HttpError } from "./middleware.js";

export const authRouter = Router();
authRouter.use((_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});

const isProduction = config.NODE_ENV === "production" || process.env.VERCEL === "1";
const REFRESH_COOKIE = "studysync_refresh";
const REFRESH_COOKIE_PATH = "/api/v1/auth";
const REFRESH_COOKIE_SAME_SITE = isProduction ? "none" : "lax";
const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().max(254),
  password: z.string().min(10).max(128),
});
const loginSchema = z.object({ email: z.email(), password: z.string().min(1).max(128) });

type RefreshTokenParts = { sessionId: string; secret: string };

function issueAccessToken(user: Pick<Account, "id" | "role">, sessionId: string) {
  return jwt.sign({ role: user.role, sid: sessionId }, config.JWT_SECRET, {
    subject: user.id,
    expiresIn: config.JWT_EXPIRES_IN,
  });
}

function publicUser(user: Account) {
  return { id: user.id, name: user.name, email: user.email, role: user.role, timezone: user.timezone };
}

function setRefreshCookie(response: Response, value: string) {
  response.cookie(REFRESH_COOKIE, value, {
    httpOnly: true,
    secure: isProduction,
    sameSite: REFRESH_COOKIE_SAME_SITE,
    path: REFRESH_COOKIE_PATH,
    maxAge: AUTH_SESSION_MAX_AGE_MS,
  });
}

function clearRefreshCookie(response: Response) {
  response.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: isProduction,
    sameSite: REFRESH_COOKIE_SAME_SITE,
    path: REFRESH_COOKIE_PATH,
  });
}

function readCookie(request: Request, name: string) {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    return part.slice(separator + 1).trim();
  }
  return undefined;
}

function parseRefreshToken(value: string | undefined): RefreshTokenParts | null {
  if (!value) return null;
  const separator = value.indexOf(".");
  if (separator < 0) return null;
  const sessionId = value.slice(0, separator);
  const secret = value.slice(separator + 1);
  if (!/^[\da-f-]{36}$/i.test(sessionId) || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
  return { sessionId, secret };
}

function hashRefreshSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

function hashesMatch(storedHash: string, candidateHash: string) {
  if (typeof storedHash !== "string" || typeof candidateHash !== "string") return false;
  if (!/^[0-9a-f]+$/i.test(storedHash) || !/^[0-9a-f]+$/i.test(candidateHash)) return false;
  const stored = Buffer.from(storedHash, "hex");
  const candidate = Buffer.from(candidateHash, "hex");
  return stored.length > 0 && stored.length === candidate.length && timingSafeEqual(stored, candidate);
}

function assertSameOrigin(request: Request) {
  const origin = request.get("origin");
  const allowedOrigin = new URL(config.WEB_ORIGIN).origin;
  if (origin !== allowedOrigin) {
    console.warn("Auth origin rejected", { receivedOrigin: origin ?? null, allowedOrigin });
    throw new HttpError(403, "This authentication request came from an untrusted origin.", "INVALID_ORIGIN");
  }
}

async function createLoginSession(user: Account, response: Response) {
  const sessionId = randomUUID();
  const secret = randomBytes(32).toString("base64url");
  await createAuthSession({ id: sessionId, userId: user.id, tokenHash: hashRefreshSecret(secret) });
  setRefreshCookie(response, `${sessionId}.${secret}`);
  return issueAccessToken(user, sessionId);
}

function rejectRefresh(response: Response, clearCookie = true): never {
  if (clearCookie) clearRefreshCookie(response);
  throw new HttpError(401, "Your session has expired. Please sign in again.", "INVALID_REFRESH_SESSION");
}

authRouter.post("/register", asyncHandler(async (request, response) => {
  assertSameOrigin(request);
  const input = registerSchema.parse(request.body);
  const email = input.email.trim().toLowerCase();
  if (await getAccountByEmail(email)) throw new HttpError(409, "An account with that email already exists", "EMAIL_IN_USE");

  const passwordHash = await bcrypt.hash(input.password, 12);
  let user: Account;
  try {
    user = await createAccount({ name: input.name, email, passwordHash });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === 11000) {
      throw new HttpError(409, "An account with that email already exists", "EMAIL_IN_USE");
    }
    throw error;
  }
  const token = await createLoginSession(user, response);
  response.status(201).json({ token, user: publicUser(user) });
}));

authRouter.post("/login", asyncHandler(async (request, response) => {
  assertSameOrigin(request);
  const input = loginSchema.parse(request.body);
  const user = await getAccountByEmail(input.email.trim().toLowerCase());
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new HttpError(401, "Email or password is incorrect", "INVALID_CREDENTIALS");
  }
  const token = await createLoginSession(user, response);
  response.json({ token, user: publicUser(user) });
}));

authRouter.post("/refresh", asyncHandler(async (request, response) => {
  assertSameOrigin(request);
  const rawCookie = readCookie(request, REFRESH_COOKIE);
  const parts = parseRefreshToken(rawCookie);
  if (!parts) {
    console.info("Auth refresh rejected: missing or malformed cookie", { hasCookie: Boolean(rawCookie) });
    rejectRefresh(response);
  }

  const session = await getAuthSession(parts.sessionId);
  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    console.info("Auth refresh rejected: inactive or expired session", {
      sessionFound: Boolean(session),
      revoked: Boolean(session?.revokedAt),
      expired: Boolean(session && session.expiresAt <= new Date()),
    });
    rejectRefresh(response);
  }
  const currentHash = hashRefreshSecret(parts.secret);
  if (!hashesMatch(session.tokenHash, currentHash)) {
    console.info("Auth refresh rejected: token hash mismatch");
    rejectRefresh(response, false);
  }

  const user = await getAccountById(session.userId);
  if (!user) {
    console.info("Auth refresh rejected: user account missing");
    await revokeAuthSession(session.id, session.tokenHash);
    rejectRefresh(response);
  }

  const nextSecret = randomBytes(32).toString("base64url");
  const nextHash = hashRefreshSecret(nextSecret);
  if (!(await rotateAuthSession(session.id, session.tokenHash, nextHash))) {
    console.info("Auth refresh rejected: rotation conflict");
    rejectRefresh(response, false);
  }

  setRefreshCookie(response, `${session.id}.${nextSecret}`);
  response.json({ token: issueAccessToken(user, session.id), user: publicUser(user) });
}));

authRouter.post("/logout", asyncHandler(async (request, response) => {
  assertSameOrigin(request);
  const parts = parseRefreshToken(readCookie(request, REFRESH_COOKIE));
  if (parts) {
    const session = await getAuthSession(parts.sessionId);
    if (session && !session.revokedAt && hashesMatch(session.tokenHash, hashRefreshSecret(parts.secret))) {
      await revokeAuthSession(session.id, session.tokenHash);
    }
  }
  clearRefreshCookie(response);
  response.status(204).end();
}));

authRouter.get("/me", authenticate, asyncHandler(async (request, response) => {
  const user = await getAccountById(request.user!.sub);
  if (!user) throw new HttpError(401, "Account no longer exists", "ACCOUNT_NOT_FOUND");
  response.json(publicUser(user));
}));
