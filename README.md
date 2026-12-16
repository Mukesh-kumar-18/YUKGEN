# YUKGEN / StudySync AI

YUKGEN is a student productivity platform with a React/TypeScript web client and an Express/Mongoose API. SQLite is retained only as the source for the one-time migration of existing authentication accounts; deployed runtime accounts, refresh sessions, and academic records use MongoDB.

## Requirements

- Node.js 22 or newer and npm
- MongoDB locally for development, or MongoDB Atlas for deployment

## Local development

1. Copy `.env.example` to `.env`. Set a private `JWT_SECRET` (at least 32 characters) and keep `JWT_EXPIRES_IN=15m`.
2. Install dependencies from the repository root with `npm install`.
3. Start MongoDB with the `studysync` database available.
4. Run `npm run dev` from the repository root. The API listens on port 4000 and Vite on port 5173.
5. Open `http://localhost:5173`.

The web client uses `VITE_API_URL`. The API uses `MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `WEB_ORIGIN`, and `NODE_ENV`. Never put backend secrets in a `VITE_*` variable.

Optional AI generation uses an OpenAI-compatible provider configured on the API with `LLM_API_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL`. Leave all three unset to disable AI generation. No provider key is needed for authentication or database operations.

## Existing SQLite account migration

The original SQLite database is read-only input for an explicit migration. Normal API requests do not read SQLite or migrate data.

From the repository root, first run a non-writing eligibility check:

```powershell
npm run migrate:accounts --workspace=@studysync/api
```

Review the conflict counts and confirm that `MONGODB_URI` points to the intended database before applying:

```powershell
npm run migrate:accounts --workspace=@studysync/api -- --apply
```

The script preserves account IDs and existing password hashes, verifies migrated account/session records, is safe to rerun, and does not modify the SQLite source. Do not apply it to production until the Atlas URI and backup are confirmed.

## Vercel API deployment

Create a Vercel project for this existing repository with root directory `services/api`. The serverless entry point is `src/server.ts`; local development uses the separate `src/local.ts` listener. The API build command is `npm run build`.

Configure these server environment variables in Vercel:

- `NODE_ENV=production`
- `MONGODB_URI` — MongoDB Atlas connection URI for `studysync`
- `JWT_SECRET` — unique random secret of at least 32 characters
- `JWT_EXPIRES_IN=15m`
- `WEB_ORIGIN` — exact HTTPS origin of the deployed web client, without a path

Set `VITE_API_URL` in the web project's build environment to the deployed API base URL ending in `/api/v1`. Configure Atlas network access for the deployment. The API uses credentialed CORS for the configured exact web origin and secure HttpOnly refresh cookies in production.

New PDF uploads are stored in MongoDB and limited to 4 MiB to fit within the serverless request limit. No Vercel deployment or Atlas connection is claimed until tested against the user's deployment environment.

## Current integration status

Authenticated MongoDB flows cover accounts/sessions, subjects, tasks, exams, notes, calendar events, notifications, profile preferences, study plans, study sessions, dashboard, and analytics. Some API resources (including learning resources, quizzes/attempts, and chat-history) do not yet have complete frontend workflows. Browser-local preferences and legacy local/demo records have not been migrated; see [the database integration audit](docs/database-integration-audit.md) for module-by-module status and verification limits.
