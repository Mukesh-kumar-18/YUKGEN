# StudySync AI Implementation Plan

## Status and scope

This document defines the proposed implementation sequence and system boundaries for StudySync AI. The workspace was empty when inspected, so this is a greenfield plan derived from the requested product and technology stack. No application code has been implemented. Work on implementation should begin only after the plan is approved.

## 1. Product and architecture goals

Build a student productivity platform for assignments, exams, study schedules, notes, quizzes, resources, reminders, and academic performance. Provide an administrator experience with role-restricted operational views.

The initial architecture is a React/Vite web application, a modular Node.js/Express API, MongoDB with Mongoose, and a separate Python/FastAPI AI service. Use JWT-based authentication with bcrypt password hashing. Keep file storage, background processing, and the LLM provider behind server-side adapters.

## 2. System architecture diagram

The full system architecture diagram, technology inventory, and component relationship diagram are maintained in [architecture-diagram.md](../../.github/modernize/assessment/engines/facts/architecture-diagram.md).

## 3. Website sitemap and page navigation

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    pPublic["Public entry"]
    pLogin["Login"]
    pRegister["Registration"]
    pApp["Protected app shell"]
    pDashboard["Student dashboard"]
    pPlanner["AI study planner"]
    pTasks["Task management"]
    pExams["Exam preparation"]
    pNotes["Notes and PDF summaries"]
    pQuizzes["AI quiz generator"]
    pAssistant["AI study assistant"]
    pCalendar["Calendar and reminders"]
    pAnalytics["Productivity analytics"]
    pSubjects["Subjects and resources"]
    pNotifications["Notifications"]
    pProfile["Profile and settings"]
    pAdmin["Admin dashboard"]

    pPublic -->|"sign in"| pLogin
    pPublic -->|"create account"| pRegister
    pLogin -->|"authenticated student"| pApp
    pRegister -->|"account created"| pApp
    pApp -->|"default page"| pDashboard
    pApp -->|"navigation"| pPlanner
    pApp -->|"navigation"| pTasks
    pApp -->|"navigation"| pExams
    pApp -->|"navigation"| pNotes
    pApp -->|"navigation"| pQuizzes
    pApp -->|"navigation"| pAssistant
    pApp -->|"navigation"| pCalendar
    pApp -->|"navigation"| pAnalytics
    pApp -->|"navigation"| pSubjects
    pApp -->|"navigation"| pNotifications
    pApp -->|"navigation"| pProfile
    pApp -.->|"admin role only"| pAdmin
```

The dashboard links to upcoming tasks and exams, today's study sessions, recent learning activity, and performance summaries. Feature pages should include list, detail, create/edit, and empty/error/loading states where applicable. Admin navigation is role-gated, while API authorization remains authoritative.

## 4. Database ER diagram

Records owned by a student include a `userId` reference. Subject references are optional for records that can exist outside a subject. Analytics should initially be derived from recorded activity rather than maintained as duplicated counters.

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    dUser["User"]
    dSubject["Subject"]
    dTask["Task"]
    dExam["Exam"]
    dPlan["StudyPlan"]
    dSession["StudySession"]
    dNote["NoteDocument"]
    dQuiz["Quiz"]
    dAttempt["QuizAttempt"]
    dResource["Resource"]
    dNotification["Notification"]
    dRefresh["RefreshSession"]

    dUser -->|"owns many"| dSubject
    dUser -->|"owns many"| dTask
    dUser -->|"owns many"| dExam
    dUser -->|"owns many"| dPlan
    dUser -->|"owns many"| dSession
    dUser -->|"owns many"| dNote
    dUser -->|"owns many"| dQuiz
    dUser -->|"owns many"| dAttempt
    dUser -->|"owns many"| dResource
    dUser -->|"owns many"| dNotification
    dUser -->|"has many"| dRefresh
    dSubject -->|"groups many"| dTask
    dSubject -->|"groups many"| dExam
    dSubject -->|"groups many"| dSession
    dSubject -->|"groups many"| dNote
    dSubject -->|"groups many"| dResource
    dPlan -->|"contains many"| dSession
    dNote -.->|"optional quiz source"| dQuiz
    dQuiz -->|"has many"| dAttempt
```

### Proposed collection responsibilities

| Collection | Key fields and relationships |
|---|---|
| User | Normalized unique email, password hash, display name, role, timezone, preferences, account status |
| Subject | Owner, title, color, term metadata |
| Task | Owner, optional subject, title, due date, priority, status, estimated duration, completion timestamp |
| Exam | Owner, subject, title, scheduled date, topics, preparation status |
| StudyPlan | Owner, date range, constraints, generation status, version, AI metadata |
| StudySession | Owner, plan, optional subject/task, start/end time, status, completion data |
| NoteDocument | Owner, optional subject, storage key, filename, processing state, extracted-text reference, summary |
| Quiz | Owner, optional subject and note source, questions, answer key, generation metadata |
| QuizAttempt | Owner, quiz, responses, score, timestamps |
| Resource | Owner, subject, title, URL or file reference, type, tags |
| Notification | Owner, type, message, read state, scheduled and delivered timestamps |
| RefreshSession | User, hashed token identifier, expiry, revocation state |

Use indexes for normalized email uniqueness, owner-scoped lookups, task due dates and statuses, scheduled sessions, unread notifications, and quiz attempts. Store PDF binaries in object storage, not MongoDB documents. Apply explicit retention rules to expired sessions and temporary AI job data.

## 5. Frontend component architecture

Organize the web client by feature. Keep shared components, routing, API access, and cross-feature state separate from feature-specific pages. Route guards provide navigation behavior but do not replace server-side authorization.

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart LR
    fRouter["Route configuration"]
    fGuard["Auth and role guards"]
    fPages["Feature pages"]
    fShell["App shell"]
    fShared["Shared UI components"]
    fFeatures["Feature modules"]
    fAuth["Auth state"]
    fQuery["Server state cache"]
    fApi["API client"]
    fCharts["Recharts"]

    fRouter -->|"selects"| fGuard
    fGuard -->|"allows"| fPages
    fPages -->|"renders in"| fShell
    fShell -->|"composes"| fShared
    fPages -->|"uses"| fFeatures
    fFeatures -->|"reads and updates"| fQuery
    fQuery -->|"requests through"| fApi
    fAuth -->|"supplies access token"| fApi
    fFeatures -->|"visualizes metrics with"| fCharts
```

Suggested feature folders: `auth`, `dashboard`, `planner`, `tasks`, `exams`, `notes`, `quizzes`, `assistant`, `calendar`, `analytics`, `subjects`, `notifications`, `profile`, and `admin`. Shared UI should cover forms, cards, tables, dialogs, date/time inputs, accessible feedback, and loading/empty/error states.

## 6. Backend API architecture

Expose versioned endpoints below `/api/v1`. Validate inputs at the HTTP boundary, authorize user and role access before reading or mutating records, and keep persistence details behind domain-facing data access.

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart LR
    bClient["React client"]
    bRoutes["Versioned routers"]
    bValidate["Request validation"]
    bAuth["JWT authentication"]
    bAccess["Role and ownership authorization"]
    bController["Controllers"]
    bService["Domain services"]
    bRepo["Data access"]
    bMongo[("MongoDB")]
    bObject[("Object storage")]
    bQueue["Job queue and scheduler"]
    bAi["Internal FastAPI client"]
    bErrors["Central error handler"]

    bClient -->|"HTTPS JSON"| bRoutes
    bRoutes -->|"parses and dispatches"| bValidate
    bValidate -->|"valid request"| bAuth
    bAuth -->|"authenticated request"| bAccess
    bAccess -->|"authorized request"| bController
    bController -->|"delegates"| bService
    bService -->|"queries and updates"| bRepo
    bRepo -->|"persists"| bMongo
    bService -->|"file operations"| bObject
    bService -->|"enqueues long work"| bQueue
    bQueue -->|"requests AI task"| bAi
    bErrors -.->|"formats errors"| bRoutes
```

### REST endpoint groups

| Group | Proposed endpoints | Access |
|---|---|---|
| Authentication | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`; `GET /auth/me` | Public or authenticated as required |
| Dashboard | `GET /dashboard/summary` | Authenticated student |
| Subjects and resources | CRUD under `/subjects` and `/resources` | Record owner |
| Tasks and exams | CRUD under `/tasks` and `/exams`; task completion action | Record owner |
| Planner and sessions | `POST /study-plans/generate`, plan retrieval, session CRUD/completion | Record owner |
| Notes | `POST /notes` upload, `GET /notes/:id`, `POST /notes/:id/summarize` | Record owner |
| Quizzes | `POST /quizzes/generate`, quiz retrieval, `POST /quizzes/:id/attempts` | Record owner |
| Assistant | `POST /assistant/messages` | Authenticated student; rate limited |
| Calendar and notifications | Calendar range query, notification list/read actions | Record owner |
| Analytics | `GET /analytics/productivity`, `GET /analytics/performance` | Record owner |
| Admin | User and operational summaries below `/admin` | Admin role only |

Use consistent error response fields including a stable code and request identifier. Paginate list endpoints and bound analytics date ranges. AI work should return a job identifier and status; clients can poll a status endpoint or receive a notification on completion. Consider idempotency keys for retryable job-creation requests.

## 7. AI service architecture

The FastAPI service exposes internal task-specific endpoints, not a public unrestricted LLM proxy. Validate inputs and model outputs with explicit schemas. Keep prompts and provider configuration versioned, and report provider failures and timeouts as explicit job states.

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    iWorker["Express job worker"]
    iAuth["Internal service authentication"]
    iRoutes["FastAPI task endpoints"]
    iSchemas["Input and output schemas"]
    iPlanner["Timetable workflow"]
    iSummary["PDF summary workflow"]
    iQuiz["Quiz workflow"]
    iAssistant["Study assistant workflow"]
    iContext["Prompt and context assembly"]
    iPdf["PDF text extraction"]
    iAdapter["LLM provider adapter"]
    iLlm["External LLM API"]
    iCheck["Output validation"]
    iResult["Validated result"]

    iWorker -->|"internal request"| iAuth
    iAuth -->|"authorized"| iRoutes
    iRoutes -->|"validates"| iSchemas
    iSchemas -->|"dispatches task"| iPlanner
    iSchemas -->|"dispatches task"| iSummary
    iSchemas -->|"dispatches task"| iQuiz
    iSchemas -->|"dispatches task"| iAssistant
    iSummary -->|"extracts text with"| iPdf
    iPlanner -->|"builds context"| iContext
    iSummary -->|"builds context"| iContext
    iQuiz -->|"builds context"| iContext
    iAssistant -->|"builds context"| iContext
    iContext -->|"provider request"| iAdapter
    iAdapter -->|"model call"| iLlm
    iLlm -->|"response"| iCheck
    iCheck -->|"schema checked output"| iResult
    iResult -->|"returns result and metadata"| iWorker
```

### AI workflow requirements

- **Timetable generation:** Use availability, subject priorities, task deadlines, and study constraints. Validate conflicts, breaks, and total workload before accepting a generated schedule.
- **PDF summarization:** Validate upload size/type, extract text, detect empty or unsupported documents, chunk long text, and track processing status and errors.
- **Quiz generation:** Request structured questions, answer keys, and explanations; validate question count and answer references before saving.
- **Study assistant:** Restrict context to the authenticated student's authorized records; apply rate limits, output limits, and explicit refusal/error handling.
- **All workflows:** Keep provider keys server-side, set provider timeouts, record model/prompt versions and job IDs, and avoid logging secrets or unnecessary document contents.

## 8. Suggested folder structure

```text
studysync-ai/
  apps/
    web/
      src/
        app/
        components/
        features/
          auth/
          dashboard/
          planner/
          tasks/
          exams/
          notes/
          quizzes/
          assistant/
          calendar/
          analytics/
          subjects/
          notifications/
          profile/
          admin/
        hooks/
        lib/
        routes/
        styles/
      public/
      tests/
  services/
    api/
      src/
        config/
        middleware/
        modules/
          auth/
          users/
          subjects/
          tasks/
          exams/
          studyPlans/
          studySessions/
          notes/
          quizzes/
          resources/
          notifications/
          analytics/
          admin/
        jobs/
        database/
        app.ts
        server.ts
      tests/
    ai/
      app/
        api/
        core/
        schemas/
        workflows/
        adapters/
        tests/
      main.py
  packages/
    contracts/
    shared-config/
  infra/
    docker/
    deployment/
  docs/
    architecture/
    api/
    operations/
  tests/
    e2e/
  .env.example
  package.json
  README.md
```

Keep secrets out of source control and `.env.example`; document variable names with safe placeholders. Choose a package/workspace strategy and pin supported runtime and dependency versions during Phase 1.

## 9. Development phases and deliverables

| Phase | Scope | Deliverables and exit criteria |
|---|---|---|
| 1. Foundation | Repository layout, environment config, web/API/AI shells, logging, health checks, CI | Local startup instructions; lint, format, type checks, and health checks pass |
| 2. Identity and access | Registration, login, refresh/logout, profile, roles, ownership | Auth flows work; role and cross-user access tests pass |
| 3. Academic core | Subjects, tasks, exams, resources, dashboard summary | Validated CRUD, pagination, and due-date behavior covered |
| 4. Planning and calendar | Plans, sessions, calendar, reminders, notifications | Schedule constraints and timezone behavior tested |
| 5. Learning and AI | PDF upload/extraction, summary, quizzes, assistant | Limits and failures handled; AI output validation and owner isolation pass |
| 6. Analytics and admin | Productivity/performance views and admin functions | Aggregations match fixtures; admin authorization is verified |
| 7. Hardening and release | Accessibility, security, performance, deployment and recovery | Release checklist, monitoring, backups, and operations guide are ready |

## 10. Testing and quality strategy

- **Unit tests:** Validation, domain rules, schedule conflict detection, analytics calculations, and AI schema checks.
- **API integration tests:** Authentication, RBAC, owner isolation, MongoDB operations, upload metadata, job-state transitions, and error shapes.
- **AI service tests:** Mock provider adapter; cover valid responses, malformed output, timeout, provider errors, empty PDFs, and extraction failures.
- **Frontend tests:** Protected navigation, form validation, loading/error/empty states, and key feature interactions.
- **End-to-end tests:** Sign in, create subject and task, generate a study plan, upload and summarize a note, take a quiz, and review analytics.
- **Operational checks:** Rate limits, secret handling, upload validation, dependency scanning, database backup/restore, and production configuration.
- **Quality gates:** Require formatting, lint, type checks, tests, and build success in CI. Add accessibility checks for essential flows and verify authorization on every protected API resource.

## 11. Assumptions and decisions required before implementation

This plan assumes a responsive web application, an administrator role, student-owned private academic data, and asynchronous handling for expensive AI/PDF work. Before production deployment, select the object-storage provider, Redis/job-queue implementation, LLM provider, email/reminder channel, and deployment target. Confirm data-retention, privacy, and consent expectations for uploaded notes and AI processing.

## Approval gate

Implementation has not started. Begin Phase 1 only after the plan and the pending provider/deployment choices are approved.
