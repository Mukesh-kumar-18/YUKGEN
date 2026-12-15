import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { Types } from "mongoose";
import { config } from "./config.js";
import { UserModel } from "./models.js";

export type Account = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: "student" | "admin";
  timezone: string;
  createdAt: string;
};

export type PublicAccount = Omit<Account, "passwordHash">;

type AccountRow = {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: "student" | "admin";
  timezone: string;
  created_at: string;
};

const databasePath = config.AUTH_DATABASE_PATH
  ? resolve(process.cwd(), config.AUTH_DATABASE_PATH)
  : resolve(dirname(fileURLToPath(import.meta.url)), "../data/yukgen-auth.sqlite");
mkdirSync(dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('student', 'admin')),
    timezone TEXT NOT NULL DEFAULT 'UTC',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE IF NOT EXISTS auth_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_used_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    revoked_at TEXT
  );
  CREATE INDEX IF NOT EXISTS auth_sessions_user_id_idx ON auth_sessions(user_id, revoked_at);
`);

function toAccount(row: AccountRow | undefined): Account | null {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    timezone: row.timezone,
    createdAt: row.created_at,
  };
}

function publicAccount(account: Account): PublicAccount {
  const { passwordHash: _passwordHash, ...safeAccount } = account;
  return safeAccount;
}

export function getAccountByEmail(email: string) {
  const row = database.prepare("SELECT * FROM accounts WHERE email = ?").get(email.trim().toLowerCase()) as AccountRow | undefined;
  return toAccount(row);
}

export function getAccountById(id: string) {
  const row = database.prepare("SELECT * FROM accounts WHERE id = ?").get(id) as AccountRow | undefined;
  return toAccount(row);
}

export type AuthSession = {
  id: string;
  userId: string;
  tokenHash: string;
  revokedAt: string | null;
};

type AuthSessionRow = {
  id: string;
  user_id: string;
  token_hash: string;
  revoked_at: string | null;
};

function toAuthSession(row: AuthSessionRow | undefined): AuthSession | null {
  return row ? {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    revokedAt: row.revoked_at,
  } : null;
}

export function createAuthSession(input: { id: string; userId: string; tokenHash: string }) {
  database.prepare("INSERT INTO auth_sessions (id, user_id, token_hash) VALUES (?, ?, ?)")
    .run(input.id, input.userId, input.tokenHash);
}

export function getAuthSession(id: string) {
  const row = database.prepare(
    "SELECT id, user_id, token_hash, revoked_at FROM auth_sessions WHERE id = ?",
  ).get(id) as AuthSessionRow | undefined;
  return toAuthSession(row);
}

export function rotateAuthSession(id: string, expectedHash: string, nextHash: string) {
  const result = database.prepare(`
    UPDATE auth_sessions
    SET token_hash = ?, last_used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND token_hash = ? AND revoked_at IS NULL
  `).run(nextHash, id, expectedHash);
  return result.changes === 1;
}

export function revokeAuthSession(id: string, expectedHash: string) {
  const result = database.prepare(`
    UPDATE auth_sessions
    SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND token_hash = ? AND revoked_at IS NULL
  `).run(id, expectedHash);
  return result.changes === 1;
}

export function isAuthSessionActive(id: string, userId: string) {
  const row = database.prepare(
    "SELECT 1 FROM auth_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL",
  ).get(id, userId);
  return row !== undefined;
}

export function createAccount(input: {
  name: string;
  email: string;
  passwordHash: string;
}) {
  const id = new Types.ObjectId().toHexString();
  database.prepare(
    "INSERT INTO accounts (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, 'student')",
  ).run(id, input.name.trim(), input.email.trim().toLowerCase(), input.passwordHash);
  const account = getAccountById(id);
  if (!account) throw new Error("The new account could not be loaded from SQLite.");
  return account;
}

export function updateAccount(id: string, changes: { name?: string; timezone?: string }) {
  const assignments: string[] = [];
  const values: SQLInputValue[] = [];
  if (changes.name !== undefined) {
    assignments.push("name = ?");
    values.push(changes.name);
  }
  if (changes.timezone !== undefined) {
    assignments.push("timezone = ?");
    values.push(changes.timezone);
  }
  if (assignments.length === 0) return getAccountById(id);
  values.push(id);
  database.prepare(`UPDATE accounts SET ${assignments.join(", ")} WHERE id = ?`).run(...values);
  return getAccountById(id);
}

export function listAccounts() {
  const rows = database.prepare("SELECT * FROM accounts ORDER BY created_at DESC LIMIT 500").all() as AccountRow[];
  return rows.map((row) => publicAccount(toAccount(row)!));
}

export function countAccounts() {
  const row = database.prepare("SELECT COUNT(*) AS count FROM accounts").get() as { count: number };
  return row.count;
}

function importLegacyAccount(user: {
  _id: unknown;
  name: string;
  email: string;
  passwordHash: string;
  role: "student" | "admin";
  timezone: string;
}) {
  const id = new Types.ObjectId(String(user._id)).toHexString();
  const email = user.email.trim().toLowerCase();
  const existing = getAccountById(id);
  if (existing) {
    return existing.email === email && existing.passwordHash === user.passwordHash;
  }
  database.prepare(`
    INSERT OR IGNORE INTO accounts (id, name, email, password_hash, role, timezone)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, user.name, email, user.passwordHash, user.role, user.timezone);
  const imported = getAccountById(id);
  return imported?.email === email && imported.passwordHash === user.passwordHash;
}

export async function migrateMongoAccountsToSqlite() {
  const legacyAccounts = await UserModel.find({ passwordHash: { $exists: true } })
    .select("+passwordHash")
    .lean();
  for (const user of legacyAccounts) {
    if (!user.passwordHash) continue;
    const userId = new Types.ObjectId(String(user._id));
    const imported = importLegacyAccount({
      _id: userId,
      name: user.name,
      email: user.email,
      passwordHash: user.passwordHash,
      role: user.role,
      timezone: user.timezone,
    });
    if (!imported) {
      console.error("Skipped a legacy account during SQLite migration because its email conflicts with an existing SQL account.");
      continue;
    }
    await UserModel.collection.updateOne({ _id: userId }, { $unset: { passwordHash: "" } });
  }
}
