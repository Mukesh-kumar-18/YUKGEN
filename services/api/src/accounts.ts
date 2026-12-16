import { Types } from "mongoose";
import { AuthSessionModel, UserModel } from "./models.js";

export type Account = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: "student" | "admin";
  timezone: string;
  dailyStudyGoalHours: number;
  weekStartsOn: "Monday" | "Sunday";
  notificationPreferences: {
    taskReminders: boolean;
    studyPlanUpdates: boolean;
    weeklyProgress: boolean;
  };
  createdAt: string;
};

export type PublicAccount = Pick<Account, "id" | "name" | "email" | "role" | "timezone" | "createdAt">;

export type AuthSession = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
};

export const AUTH_SESSION_MAX_AGE_MS = 10 * 365 * 24 * 60 * 60 * 1000;

type UserRecord = {
  _id: Types.ObjectId | string;
  name: string;
  email: string;
  passwordHash?: string;
  role: "student" | "admin";
  timezone?: string;
  dailyStudyGoalHours?: number;
  weekStartsOn?: "Monday" | "Sunday";
  notificationPreferences?: {
    taskReminders?: boolean;
    studyPlanUpdates?: boolean;
    weeklyProgress?: boolean;
  };
  createdAt?: Date | string;
};

function toAccount(user: UserRecord): Account {
  if (!user.passwordHash) {
    throw new Error(`Account ${String(user._id)} is missing its password hash.`);
  }
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    passwordHash: user.passwordHash,
    role: user.role,
    timezone: user.timezone ?? "UTC",
    dailyStudyGoalHours: user.dailyStudyGoalHours ?? 1,
    weekStartsOn: user.weekStartsOn ?? "Monday",
    notificationPreferences: {
      taskReminders: user.notificationPreferences?.taskReminders ?? true,
      studyPlanUpdates: user.notificationPreferences?.studyPlanUpdates ?? true,
      weeklyProgress: user.notificationPreferences?.weeklyProgress ?? false,
    },
    createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : new Date(0).toISOString(),
  };
}

export async function getAccountByEmail(email: string): Promise<Account | null> {
  const user = await UserModel.findOne({ email: email.trim().toLowerCase() })
    .select("+passwordHash")
    .lean<UserRecord>();
  return user ? toAccount(user) : null;
}

export async function getAccountById(id: string): Promise<Account | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const user = await UserModel.findById(id).select("+passwordHash").lean<UserRecord>();
  return user ? toAccount(user) : null;
}

export async function createAuthSession(input: { id: string; userId: string; tokenHash: string }): Promise<void> {
  await AuthSessionModel.create({
    sessionId: input.id,
    userId: new Types.ObjectId(input.userId),
    tokenHash: input.tokenHash,
    expiresAt: new Date(Date.now() + AUTH_SESSION_MAX_AGE_MS),
  });
}

export async function getAuthSession(id: string): Promise<AuthSession | null> {
  const session = await AuthSessionModel.findOne({ sessionId: id });
  if (!session) return null;
  return {
    id: session.get("sessionId"),
    userId: String(session.get("userId")),
    tokenHash: session.get("tokenHash"),
    expiresAt: session.get("expiresAt"),
    revokedAt: session.get("revokedAt") ?? null,
  };
}

export async function rotateAuthSession(id: string, expectedHash: string, nextHash: string): Promise<boolean> {
  const now = new Date();
  const result = await AuthSessionModel.updateOne(
    { sessionId: id, tokenHash: expectedHash, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { tokenHash: nextHash, lastUsedAt: now } },
  );
  return result.modifiedCount === 1;
}

export async function revokeAuthSession(id: string, expectedHash: string): Promise<boolean> {
  const result = await AuthSessionModel.updateOne(
    { sessionId: id, tokenHash: expectedHash, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  return result.modifiedCount === 1;
}

export async function isAuthSessionActive(
  id: string,
  userId: string,
  role: Account["role"],
): Promise<boolean> {
  if (!Types.ObjectId.isValid(userId)) return false;
  const objectId = new Types.ObjectId(userId);
  const [session, user] = await Promise.all([
    AuthSessionModel.exists({
      sessionId: id,
      userId: objectId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }),
    UserModel.exists({ _id: objectId, role }),
  ]);
  return Boolean(session && user);
}

export async function createAccount(input: {
  name: string;
  email: string;
  passwordHash: string;
}): Promise<Account> {
  const user = await UserModel.create({
    _id: new Types.ObjectId(),
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    passwordHash: input.passwordHash,
    role: "student",
    timezone: "UTC",
  });
  return toAccount(user.toObject() as UserRecord);
}

export async function updateAccount(
  id: string,
  changes: {
    name?: string;
    timezone?: string;
    dailyStudyGoalHours?: number;
    weekStartsOn?: "Monday" | "Sunday";
    notificationPreferences?: {
      taskReminders?: boolean;
      studyPlanUpdates?: boolean;
      weeklyProgress?: boolean;
    };
  },
): Promise<Account | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const user = await UserModel.findByIdAndUpdate(
    id,
    { $set: changes },
    { new: true, runValidators: true },
  ).select("+passwordHash").lean<UserRecord>();
  return user ? toAccount(user) : null;
}

export async function listAccounts(): Promise<PublicAccount[]> {
  const users = await UserModel.find().sort({ createdAt: -1 }).limit(500).lean<UserRecord[]>();
  return users.map((user) => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    timezone: user.timezone ?? "UTC",
    createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : new Date(0).toISOString(),
  }));
}

export async function countAccounts(): Promise<number> {
  return UserModel.countDocuments();
}
