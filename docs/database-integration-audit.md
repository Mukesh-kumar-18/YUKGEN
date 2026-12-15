# YUKGEN Database Integration Audit

**Audit date:** 2026-12-15  
**Scope:** Frontend, Express API, Mongoose schemas, SQLite account storage, and the live `studysync` collection list.  
**Outcome:** Phase 1 inventory completed; database integration is in progress. This report includes the first verified implementation batch.

## Executive summary

- The API connects to MongoDB using `MONGODB_URI`; the configured target is `studysync`.
- SQLite is the active source for account registration, login, password hashes, roles, profile information, and revocable refresh sessions. Access JWTs last 15 minutes and remain in frontend memory; rotating refresh tokens are stored as hashes in SQLite and issued in persistent HttpOnly cookies.
- Subjects, tasks, exams, and notes now use authenticated MongoDB APIs for the operations exposed in their current UI. Tasks, exams, and notes have loading/error handling and server-first updates.
- The Notes API now stores PDF files on the API host and stores file metadata, note content, and summaries in MongoDB. Existing local/IndexedDB content is not deleted or imported automatically.
- Dashboard and Analytics now use authenticated MongoDB aggregates for tasks, subjects, exams, study sessions, and quiz attempts. Calendar events, AI Planner persistence, Focus sessions, Notifications, Resources, quiz-attempt CRUD, goals CRUD, and chat history still need frontend integration or remaining API work.
- The backend has reusable authenticated CRUD routes for subjects, tasks, exams, and resources; notes now have create/read/update/delete and protected file upload/download routes. Plans, sessions, quizzes, and notifications remain partial.
- Mongoose models exist for `quizattempts`, `events`, `goals`, and `chathistory`, but these resources still lack complete API routes and frontend workflows. These names were absent from the live production collection list during the initial audit.
- Required user-level isolation exists in the existing generic resource CRUD queries, but referenced `subjectId`, `noteId`, `planId`, and `taskId` values are generally checked for ObjectId shape rather than verified as owned by the requesting user.

## Frontend module inventory

| Module | Current frontend source and behavior | Database integration status |
|---|---|---|
| Authentication | Registration/login call the API; access tokens remain in memory, user profile data is stored in `localStorage`, and the refresh cookie is sent automatically. The app attempts refresh on startup and after an API 401. Logout revokes the current SQLite session. | **Connected to SQLite via API.** Refresh sessions are revocable and support multiple devices. Access tokens are short-lived; academic MongoDB records are not deleted on token expiry or logout. |
| Dashboard | Loads task counts, recent tasks, subjects, upcoming exams, completed study time, weekly activity, and quiz summary from `/dashboard/summary`. Dashboard task completion is saved through the task API. | **Connected to MongoDB for displayed study data.** The study-plan prompt remains a navigation shortcut; Calendar events are not shown here. |
| Tasks | The Tasks page loads Mongo tasks and subjects and implements create, edit, status update, delete, and reload through the authenticated API. Subject detail and Dashboard task status changes also use Mongo. Calendar still reads local/demo tasks. | **Partially connected.** CRUD is wired on Tasks and Dashboard; Calendar remains local/demo. |
| Calendar / events | Tasks and events load from demo/local storage. Adding an event and changing task completion updates local state/storage. | **Local only.** No Event API exists. |
| AI Planner / study plans | Inputs and generated plan text are component state. Generation calls Gemini through `/ai/generate`; the displayed “current plan” is the static demo plan. | **AI call connected; plan persistence not connected.** `/study-plans` GET and `/study-plans/generate` POST exist but are unused by the frontend. |
| Subjects | Loads the signed-in user's subjects from MongoDB and creates subjects through the existing JWT client. Mongo `_id` is retained. Subject detail loads Mongo tasks and notes. | **Partially connected.** Subject GET/POST only; subject edit/delete UI is not present. |
| Exams | New protected page loads exams/subjects, creates and edits dates, syllabus topics, preparation progress and status, and deletes through the existing API. | **CRUD wired.** API persistence and ownership checks passed isolated round-trip tests; real-user browser workflow remains unverified. |
| Notes / PDFs | Loads account-owned Mongo notes and subjects. Text notes and PDF metadata are saved to Mongo; PDF upload asks for a subject, and the note is linked to that subject for its workspace. The API requires the subject and verifies ownership. | **CRUD wired.** API round-trip covered text CRUD and PDF upload/download/delete; UI browser workflow and Gemini summary persistence were not end-to-end verified. Legacy browser data is left untouched. |
| Focus mode | Timer state is persisted in account-scoped `localStorage`; task choices use local/demo tasks. | **Local only.** No study-session API calls; the backend session endpoints are unused. |
| Analytics | Loads date-range aggregates for completed tasks, study sessions, quiz attempts, and subject task progress from `/analytics/productivity`. | **Connected to MongoDB for the displayed aggregates.** Quiz attempts are read from the existing collection; attempt CRUD/UI remains unimplemented. |
| Profile and preferences | Profile identity is displayed from the JWT session. Notification preferences and study preferences are stored in account-scoped `localStorage`. | **Partially connected.** `/profile` PATCH updates SQLite but is not called. Settings save confirmations currently confirm browser-local persistence, not database persistence. |
| Notifications | Starts from seeded notifications. Mark-read and mark-all-read only update component state. | **Local only.** Backend GET and mark-read PATCH exist but are unused by this page. |
| Search | Searches locally stored tasks/notes/events plus seeded exams and a seeded study plan. The query string is reflected in the URL. | **Local/demo only.** No Mongo-backed search request exists. |
| Help / support | FAQ expansion and “request sent” confirmation are component state. | **UI-only.** No support-request API or persistence exists. |
| Welcome / landing preview | Uses demo data for task, subject, and study-time preview. | **Static demo content.** No per-user records are involved. |
| Global theme | Theme selection is stored in browser `localStorage`. | **Browser preference only.** Not academic data; no database endpoint exists. |

### Browser persistence behavior

The authentication client stores only user profile data in `localStorage`; its access token stays in memory and its refresh token is an HttpOnly cookie. The cookie uses `Secure` and `SameSite=None` in production (and `SameSite=Lax` in development), with exact-origin checks on auth mutations. The shared helpers still scope legacy task, note, calendar, focus, notification-setting, and preference keys by user ID, but those values remain browser-local rather than server-persisted. `readStoredJson` also catches parse/storage errors and falls back to seed values, which can conceal malformed local data. PDF bytes live in IndexedDB until uploaded to the API.

## Backend API and model inventory

| Resource | MongoDB schema/collection | Existing API operations | Frontend usage |
|---|---|---|---|
| Subjects | `Subject` / `subjects` | Authenticated GET, POST, GET-by-id, PATCH, DELETE through `createOwnedResourceRouter`. | GET/POST on Subjects page only. |
| Tasks | `Task` / `tasks` | Authenticated CRUD through the generic router; task and exam subject references are ownership-checked. | Tasks page and subject-detail task view use API. Dashboard/Calendar do not. |
| Exams | `Exam` / `exams` | Authenticated CRUD through the generic router; subject ownership is checked. | Exams page uses API. |
| Resources | `Resource` / `resources` | Authenticated CRUD through the generic router. | None. |
| Notes | `Note` / `notes` | Authenticated list, text create, PDF upload (required owned `subjectId`), metadata/summary PATCH, protected PDF GET, and delete. PDF bytes are stored under configured `UPLOAD_DIR`. | Notes and subject-detail pages use API; subject-linked uploads appear under that subject. |
| Study plans | `StudyPlan` / `studyplans` | Authenticated GET and POST `/study-plans/generate`. | None; generated text is not saved. |
| Study sessions | `StudySession` / `studysessions` | Authenticated GET, POST, PATCH status. | None; focus timer is local. |
| Quizzes | `Quiz` / `quizzes` | Authenticated GET list, GET by ID, POST `/quizzes/generate`. | None. |
| Quiz attempts | `QuizAttempt` / `quizattempts` | Read by Dashboard and Analytics aggregates; no dedicated CRUD routes. | Analytics reads attempts from MongoDB; no quiz-taking/attempt UI workflow is connected. |
| Notifications | `Notification` / `notifications` | Authenticated GET and PATCH mark-read. | None. |
| Events | No schema or route | None. | Calendar uses local/demo events. |
| Goals | `Goal` / `goals` | No API routes. | Not used by Dashboard or Analytics; profile daily goal remains local. |
| Chat history | No schema or route | `/assistant/messages` returns an echo response and does not persist it. | No chat-history UI integration found. |
| Profile | No Mongo academic model; SQLite account row | Authenticated PATCH updates account name/timezone in SQLite. | Not called; the current profile page displays session details. |
| Dashboard summary | Aggregates Mongo tasks, subjects, exams, completed study sessions, and quiz attempts. | Authenticated GET `/dashboard/summary`. | Dashboard uses it. |
| Productivity analytics | Aggregates Mongo task status, completed study sessions, quiz attempts, and per-subject task progress. | Authenticated GET `/analytics/productivity?start=<ISO date>`. | Analytics uses it for the selected range. |
| AI generation | Gemini service, not an academic collection | POST `/ai/generate`; provider failures are returned to the frontend. | Used by plan and note summarization, but results are not persisted by this endpoint. |

The API mounts authenticated resources at `/api/v1`. Generic CRUD routes scope list, read, update, and delete queries by the JWT subject and assign `userId` server-side during creation. SQLite account IDs are ObjectId-formatted strings so they can be used as Mongo `userId` references.

## Live MongoDB collection inventory

Read-only inspection confirmed these collections in database `studysync`:

`exams`, `notes`, `notifications`, `quizzes`, `resources`, `studyplans`, `studysessions`, `subjects`, `tasks`, `users`.

The four requested collections without a corresponding schema/route are `quizattempts`, `events`, `goals`, and `chathistory`. The existing `users` collection is legacy/auth-migration data; the startup process imports eligible legacy users into SQLite and removes their Mongo password hashes. Do not drop or recreate it without a separate migration and backup plan.

During the broader investigation a `Physics` / `Semester 1` subject document was observed after an earlier zero-document check. This audit did not submit a create request, modify, or delete that record; its origin is unverified.

## Data integrity and migration risks

1. **Frontend/backend data shapes differ.** UI tasks use display strings and browser-local IDs; Mongo tasks use `subjectId`, status enums, due dates, and ObjectIds. Notes use a local title/content/PDF shape while the Mongo Note model stores file metadata and summary. These require explicit adapters/migrations.
2. **Relationship ownership is not fully validated.** Tasks, exams, and resources now check subject ownership. Plan/session/quiz references and other relationship-bearing routes still need ownership checks.
3. **Existing demo data is still active.** Replacing it with live database data without a migration plan would make existing local demo records disappear from views. Preserve existing Mongo records and provide an explicit, idempotent import path for any local records selected for migration.
4. **Missing collections need agreed schemas first.** Quiz attempts, calendar events, goals, and chat history need ownership, timestamps, retention, validation, and relationship decisions before model creation.
5. **Current status messages can overstate persistence.** Profile settings and local notes can show “saved” or “request sent” even though no server write occurs. UI copy and error handling should change with each module's server integration.
6. **Automated test coverage is not configured.** The frontend and API packages expose build/typecheck scripts, but no project-level test or API contract script was found. A manual local API round-trip was run for subjects, tasks, exams, text notes, and PDF file storage; it used isolated JWT subject IDs and removed its temporary records afterward.

## Recommended implementation order

1. Finish frontend/API integration for resources, notifications, plans, study sessions, quizzes/attempts, events, goals, and assistant history.
2. Replace dashboard and analytics demo aggregates with Mongo-backed task, session, quiz, exam, and subject results.
3. Decide how to migrate legacy browser-only records. Preserve existing local and Mongo data; do not silently seed or import demo content.
4. Add ownership validation to remaining plan/session/quiz references.
5. Add repeatable automated API/DB tests and complete authenticated browser tests for create, reload, edit, delete, logout/login, and cross-user visibility.

## Implementation verification to date

- `npm run build --workspace=@studysync/web` — passed.
- `npm run typecheck --workspace=@studysync/api` — passed.
- Local authenticated API tests — passed subject create/list and cross-user isolation; task create/status update/delete and fresh list read; exam create/progress update/delete and cross-user access denial; note create/list/update/delete; PDF upload/download/delete; MongoDB owner ID and post-delete absence checks.
- The first isolated API round-trip removed all of its temporary records. A later upload-directory check confirmed existing PDF compatibility but failed its new-directory assertion after creating a temporary `path-check.pdf` note and `upload-path-test-*` subject. Cleanup was not confirmed; the user denied the follow-up inspection/cleanup request. SQLite authentication data and pre-existing academic records were not intentionally changed.
- The follow-up directory assertion is unresolved. The new upload location and cleanup must be verified before claiming the configured file-storage path is fully validated.
- Browser automation could not complete the UI CRUD sequence: the installed Playwright Chromium binary is missing, and Computer Use detected a changing foreground/user interaction. No UI CRUD result is claimed.
- Isolated runtime tests passed: production cookie attributes, 15-minute JWT lifetime, refresh after a simulated expired access token, refresh-token rotation/replay rejection, independent device sessions, logout revocation, and refresh after an API process restart with the same temporary SQLite database.
- In a separate isolated MongoDB namespace, authenticated subject and task creation assigned server-side ownership and preserved the task-to-subject reference. Both records remained readable with their original IDs after API restart and logout/login. Only these test-created records were deleted after verification; the empty test database and temporary SQLite files were removed. Production `studysync` data was not touched.
- Browser close/reopen behavior and automatic refresh through the frontend in a real browser remain unverified. The runtime test exercised the API refresh endpoint directly; it did not wait 15 minutes for natural expiry.
- Production MongoDB data survival across a production backend restart was not tested in this batch, and these two resource checks do not establish browser-level durability for every module.
- Isolated dashboard/analytics API tests passed using synthetic MongoDB records: task totals and completion, subject count/progress, upcoming exam, derived study-session duration, and quiz-attempt average matched the inserted fixtures. Cross-module test data and the temporary database were removed; production data was untouched.
