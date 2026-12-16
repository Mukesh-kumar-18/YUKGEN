import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import mongoose, { Types } from "mongoose";
import { AUTH_SESSION_MAX_AGE_MS } from "../accounts.js";
import { connectToDatabase } from "../database.js";
import { AuthSessionModel, UserModel } from "../models.js";

type SqliteAccount = {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: "student" | "admin";
  timezone: string;
  created_at: string;
};

type SqliteSession = {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: string;
  last_used_at: string;
  revoked_at: string | null;
};

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function main() {
  const apply = process.argv.includes("--apply");
  const databasePath = resolve(
    process.cwd(),
    process.env.AUTH_DATABASE_PATH?.trim() || "data/yukgen-auth.sqlite",
  );
  const sqlite = new DatabaseSync(databasePath, { readOnly: true });

  try {
    const accounts = sqlite.prepare(`
      SELECT id, name, email, password_hash, role, timezone, created_at
      FROM accounts ORDER BY created_at ASC
    `).all() as SqliteAccount[];
    const sessions = sqlite.prepare(`
      SELECT id, user_id, token_hash, created_at, last_used_at, revoked_at
      FROM auth_sessions ORDER BY created_at ASC
    `).all() as SqliteSession[];

    await connectToDatabase();
    let verified = 0;
    let conflicts = 0;
    let sessionsVerified = 0;
    let sessionConflicts = 0;
    const migratedAccountIds = new Set<string>();

    for (const account of accounts) {
      if (!Types.ObjectId.isValid(account.id) || !account.password_hash) {
        conflicts += 1;
        continue;
      }

      const id = new Types.ObjectId(account.id);
      const email = account.email.trim().toLowerCase();
      const existingById = await UserModel.findById(id).select("+passwordHash");
      const existingByEmail = await UserModel.findOne({
        email: { $regex: `^${escapeRegex(email)}$`, $options: "i" },
      }).select("+passwordHash");

      if (existingByEmail && String(existingByEmail._id) !== String(id)) {
        conflicts += 1;
        continue;
      }
      if (existingById && (
        existingById.email.trim().toLowerCase() !== email
        || (existingById.passwordHash && existingById.passwordHash !== account.password_hash)
      )) {
        conflicts += 1;
        continue;
      }

      if (!apply) {
        verified += 1;
        migratedAccountIds.add(String(id));
        continue;
      }

      const sourceCreatedAt = new Date(account.created_at);
      await UserModel.updateOne(
        { _id: id },
        {
          $set: {
            name: account.name,
            email,
            passwordHash: account.password_hash,
            role: account.role,
            timezone: account.timezone || "UTC",
            ...(Number.isNaN(sourceCreatedAt.getTime()) ? {} : { createdAt: sourceCreatedAt }),
          },
        },
        { upsert: true, runValidators: true },
      );

      const migrated = await UserModel.findById(id).select("+passwordHash");
      if (
        migrated
        && migrated.name === account.name
        && migrated.email === email
        && migrated.passwordHash === account.password_hash
        && migrated.role === account.role
        && migrated.timezone === (account.timezone || "UTC")
      ) {
        verified += 1;
        migratedAccountIds.add(String(id));
      } else {
        conflicts += 1;
      }
    }

    for (const session of sessions) {
      if (!Types.ObjectId.isValid(session.user_id) || !session.token_hash) {
        sessionConflicts += 1;
        continue;
      }
      const userId = new Types.ObjectId(session.user_id);
      if (!migratedAccountIds.has(String(userId))) {
        sessionConflicts += 1;
        continue;
      }
      const existing = await AuthSessionModel.findOne({ sessionId: session.id });
      if (existing) {
        const existingRevokedAt = existing.get("revokedAt") as Date | null;
        const sourceRevokedAt = session.revoked_at ? new Date(session.revoked_at) : null;
        const matches = String(existing.get("userId")) === String(userId)
          && existing.get("tokenHash") === session.token_hash
          && (existingRevokedAt?.getTime() ?? null) === (sourceRevokedAt?.getTime() ?? null);
        if (matches) sessionsVerified += 1;
        else sessionConflicts += 1;
        continue;
      }

      const createdAt = new Date(session.created_at);
      const lastUsedAt = new Date(session.last_used_at);
      const expiresAt = new Date(
        (Number.isNaN(createdAt.getTime()) ? Date.now() : createdAt.getTime()) + AUTH_SESSION_MAX_AGE_MS,
      );
      if (apply) {
        await AuthSessionModel.create({
          sessionId: session.id,
          userId,
          tokenHash: session.token_hash,
          createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
          lastUsedAt: Number.isNaN(lastUsedAt.getTime()) ? new Date() : lastUsedAt,
          expiresAt,
          revokedAt: session.revoked_at ? new Date(session.revoked_at) : null,
        });
        const migrated = await AuthSessionModel.findOne({ sessionId: session.id });
        if (
          migrated
          && String(migrated.get("userId")) === String(userId)
          && migrated.get("tokenHash") === session.token_hash
        ) {
          sessionsVerified += 1;
        } else {
          sessionConflicts += 1;
        }
      } else {
        sessionsVerified += 1;
      }
    }

    console.log(JSON.stringify({
      mode: apply ? "apply" : "dry-run",
      sourceAccounts: accounts.length,
      ...(apply ? { verified } : { eligible: verified }),
      conflicts,
      sourceSessions: sessions.length,
      ...(apply ? { sessionsVerified } : { sessionsEligible: sessionsVerified }),
      sessionConflicts,
      sourceDatabaseModified: false,
    }, null, 2));
    if (conflicts > 0 || sessionConflicts > 0) process.exitCode = 1;
  } finally {
    sqlite.close();
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("SQLite account migration failed", error);
  process.exitCode = 1;
});
