# YUKGEN / StudySync Database and Deployment Audit

**Updated:** 2026-12-16  
**Scope:** Existing React client, Express API, MongoDB models, authentication, and SQLite account migration.  
**Deployment status:** Prepared for Vercel serverless hosting, but not deployed or tested against the user's Atlas account.

## Summary

- Runtime account, password-hash, refresh-session, and academic-data operations use MongoDB through Mongoose. SQLite is only read by the explicit migration script; API startup and requests do not run migrations.
- The Vercel handler is `services/api/src/server.ts`; local `app.listen()` startup is in `services/api/src/local.ts`. Mongo connections are cached between serverless invocations.
- JWT access tokens are configured for 15 minutes. Refresh tokens are HttpOnly cookies; only their hashes are persisted. Refresh sessions rotate and can be revoked on logout.
- The source SQLite file is preserved. Migration defaults to a read-only dry run; `--apply` is an explicit write operation.
- Frontend/backend builds and type checks pass. An isolated API test covered signup, authenticated `/me`, subject create/read, refresh rotation/replay rejection, account isolation, and logout revocation. A migration dry run reported two eligible accounts and one eligible session, with no conflicts.
- No production deployment, Atlas connection, real-browser restart test, or automated test suite is claimed.

## Frontend module audit

| Module | Current behavior | Status / remaining limitation |
|---|---|---|
| Authentication | Signup, login, refresh, logout, `/me`; access token held in memory, refresh cookie sent with credentialed requests. User display data is cached in localStorage. | **MongoDB-backed.** Verified in an isolated database. Cookie persistence across real browser restarts and production domains remains unverified. |
| Subjects | Loads and creates subjects through authenticated API; subject details use Mongo tasks/notes. | **Partially connected.** Create/read and cross-user visibility tested; no subject edit/delete UI was found. |
| Tasks | Create, edit, status change, delete, list, dashboard updates, and calendar task status use authenticated API. | **Connected in current UI.** API uses authenticated ownership filters; full browser workflow not tested in this change. |
| Exams | Create, edit, list, delete, including subject and preparation fields. | **Connected in current UI.** End-to-end browser flow not run. |
| Notes / PDFs | Text notes and PDFs use API; PDF upload requires a subject and checks its ownership. File bytes for new uploads are stored in MongoDB. | **Connected in current UI.** Upload limit is 4 MiB. Legacy file fallback remains; legacy browser/IndexedDB content is not imported. AI summarization requires optional provider configuration. |
| Calendar / events | Loads tasks, subjects, and events from API; event creation and task status update persist via API. | **Partially connected.** Event model and authenticated CRUD exist; verify full edit/delete UI separately. |
| Study planner | Loads saved plans and persists generated plans through the API. | **Partially connected.** API supports plan update/delete; a complete manual schedule-edit workflow was not verified. AI generation needs the optional provider configuration. |
| Focus / study sessions | Focus completion posts a study session; study-session API supports list, status update, and delete. | **Partially connected.** Full timer lifecycle and saved-session UI were not verified. |
| Dashboard / analytics | Dashboard and productivity analytics query MongoDB tasks, subjects, exams, study sessions, and quiz attempts. | **Connected to database aggregates.** Quiz metrics remain empty until quiz attempts exist. |
| Notifications | Loads records and persists read / read-all actions through the API. | **Connected in current UI.** No real push-delivery system is implemented. |
| Profile and preferences | Profile settings load and update through the API; preferences are part of the MongoDB user record. | **Connected in current UI.** Browser theme remains a local display preference. |
| Learning resources | Authenticated MongoDB resource CRUD exists. | **API only.** No frontend resource workflow was found. |
| Quizzes / attempts | Authenticated APIs persist quiz records and attempts; dashboard/analytics read attempts. | **API/analytics only.** No complete quiz-taking and history UI workflow was found. |
| Chat history | Authenticated API persists conversation messages and checks ownership. | **API only.** The current assistant UI calls AI generation without using chat-history routes. |
| Goals | Goal model and authenticated CRUD exist; profile daily-goal updates also upsert a daily goal. | **Partially connected.** No distinct goals UI workflow was found. |
| Search, help, landing/demo content | Some UI surfaces still use local/demo data or client-side state. | **Not database-backed.** No legacy/demo import was performed. |

## Backend routes and collections

All routes below are under `/api/v1` unless noted. Authentication derives `userId` from the verified JWT/session, not request payloads.

| Collection | Routes / operations | Notes |
|---|---|---|
| `users` | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`; profile GET/PATCH | Password hashes excluded from public responses. |
| `authsessions` | Internal create/read/rotate/revoke/active checks | Refresh token hashes only; TTL expiry and revocation. |
| `subjects` | GET/POST/GET-by-id/PATCH/DELETE `/subjects` | Generic owned-resource router. |
| `tasks` | CRUD `/tasks` | Subject ownership validated when linked. |
| `exams` | CRUD `/exams` | Subject ownership validated. |
| `notes` | GET/POST/PATCH/DELETE `/notes`; POST `/notes/upload`; GET `/notes/:id/file` | File payload is private in MongoDB; uploaded subject ownership is validated. |
| `resources` | CRUD `/resources` | Subject ownership validated. |
| `events` | CRUD `/events` | Subject ownership validated. |
| `goals` | CRUD `/goals` | User-scoped records. |
| `notifications` | GET, PATCH `/:id/read`, PATCH `/read-all` | User-scoped read state. |
| `studyplans` | GET, POST `/study-plans/generate`, PATCH/DELETE by ID | User-scoped plan data. |
| `studysessions` | GET/POST/PATCH/DELETE `/study-sessions` | Linked subject/task/plan records are checked for ownership. |
| `quizzes` | GET list/by ID, POST `/quizzes/generate`, DELETE | Existing quiz and note/subject reference ownership should be reviewed before enabling broader clients. |
| `quizattempts` | GET, POST `/quiz-attempts` | Quiz ownership and calculated score are checked. |
| `chathistory` | Owned-resource CRUD plus POST `/assistant/messages` | User message is saved before external AI completion. |
| Dashboard / analytics | GET `/dashboard/summary`, GET `/analytics/productivity` | Aggregates are filtered by authenticated user. |

The existing models also include timestamps, and user-owned records are filtered by `userId`. Preserve existing collections and IDs; no collections were dropped or recreated.

## Migration and configuration

The explicit migration command is:

```powershell
npm run migrate:accounts --workspace=@studysync/api
npm run migrate:accounts --workspace=@studysync/api -- --apply
```

The first invocation is a read-only dry run. The second copies SQLite account IDs, names, email addresses, password hashes, roles, timezones, and sessions, then verifies them. Duplicate/conflicting records are reported instead of silently overwritten. The SQLite file is opened read-only and is never deleted.

Production API environment variables: `NODE_ENV`, `MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, and exact frontend `WEB_ORIGIN`. The web build uses `VITE_API_URL`. Optional AI text generation uses the API-only `LLM_API_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL`; none are required for database/auth flows. Never expose backend secrets through frontend variables.

Vercel project root: `services/api`; build command: `npm run build`; handler: `src/server.ts`. Configure Atlas network access and a production `MONGODB_URI`. No deployment was performed during this audit.

## Verification completed

- `npm run typecheck --workspace=@studysync/api` — passed.
- `npm run typecheck --workspace=@studysync/web` — passed.
- `npm run build --workspace=@studysync/api` — passed.
- `npm run build --workspace=@studysync/web` — passed; Vite reported a large-chunk advisory.
- SQLite migration dry run against the locally configured MongoDB — 2 accounts and 1 session eligible, 0 conflicts; source marked unmodified.
- Isolated MongoDB API exercise — signup, `/me`, subject create/read after a fresh request, refresh rotation, old-refresh replay rejection, second-user isolation, logout revocation all passed. Test database was dropped after the run.
- No `npm test` script, API contract script, or existing automated test suite was found.

## Remaining work / limitations

1. Connect the frontend for resources, quiz-taking/attempt history, chat-history, and standalone goal workflows.
2. Decide whether and how to import legacy localStorage/IndexedDB/demo data. Existing browser data was not deleted or transferred.
3. Configure and verify the actual Atlas URI, Vercel environment, frontend origin, and production cookie behavior. Do not claim production persistence until tested there.
4. Run full user-level CRUD and refresh/logout tests for every module; this audit's isolated API test only exercised authentication and subjects.
5. Before running migration with `--apply`, verify the exact target Atlas database and retain a backup.
