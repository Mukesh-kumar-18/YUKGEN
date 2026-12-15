# StudySync AI

StudySync AI is a student productivity platform with a React web client, Express/MongoDB API, and a separate FastAPI AI service.

## Prerequisites

- Node.js 22 or newer and npm
- Python 3.11 or newer
- MongoDB

## Local setup

1. Copy `.env.example` to `.env` and set a private `JWT_SECRET` and `AI_SERVICE_TOKEN`.
2. Install JavaScript dependencies with `npm install`.
3. Create and activate a Python virtual environment, then install `services/ai/requirements.txt`.
4. Start MongoDB.
5. Start the API and web client with `npm run dev`.
6. In another terminal, start the AI service with `npm run dev:ai`.

The API listens on port 4000, the web client on port 5173, and the AI service on port 8000 by default. AI generation requires an OpenAI-compatible provider configured with `LLM_API_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL`. Without those settings AI requests fail explicitly with a service-unavailable response.

## Create an account

Start MongoDB, the API, and the web client, then open `http://localhost:5173/login` and choose **Create an account**. Sign-up requires a name, email, and password with at least 10 characters. Authentication accounts and password hashes are stored in SQLite at `services/api/data/yukgen-auth.sqlite`; legacy MongoDB accounts are migrated on API startup. The account ID is visible under Profile. Other API data remains in MongoDB, while tasks, notes, and calendar events are stored in this browser and separated by account.

## Demo seed content

The web app uses a filtered snapshot of the synthetic `USR001` records from the Yuktix demo seed dataset in `apps/web/src/data/yuktix-seed-user-usr001.json`. This replaces the old built-in sample tasks, notes, calendar events, subjects, notifications, study plan, and analytics data. Known old sample records are replaced while custom account records are preserved. The dataset does not include passwords or actual PDF files, so it does not create login accounts and its note cards are summary-only.

## Initial implementation

Implemented flows include registration/login, protected student and admin navigation, subjects, tasks, exams, resources, notifications, profile, analytics, AI study-plan and quiz generation, AI assistant messaging, and PDF note summarization. Uploaded PDFs are stored on local disk for development; production deployment should configure private object storage and a durable job queue.

See [the architecture diagram](.github/modernize/assessment/engines/facts/architecture-diagram.md) and [the implementation plan](docs/architecture/implementation-plan.md).

## Gemini API key

Place the Gemini key only in the root `.env` file:

```env
GEMINI_API_KEY=your-real-gemini-api-key
GEMINI_MODEL=gemini-3.5-flash-lite
```

The key is loaded by the Express API and must not be added to `VITE_*` variables or browser source files. Restart the API after changing it:

```powershell
npm run dev
```
