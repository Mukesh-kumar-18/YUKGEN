# Architecture Diagram

This is a proposed greenfield architecture for StudySync AI, based on the requested React, Express, MongoDB, and FastAPI stack. It separates student-facing workflows, durable application data, background work, and AI provider integrations.

## Application Architecture

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    subgraph ClientLayer["Client Layer"]
        aStudent["Student or admin"]
        aWeb["React and Vite"]
    end
    subgraph ApiLayer["Application Layer"]
        aApi["Express REST API"]
        aAuth["JWT and role checks"]
        aDomain["Academic domain modules"]
        aWorker["Background workers"]
    end
    subgraph AiLayer["AI Service"]
        aFast["FastAPI"]
        aFlow["AI task workflows"]
    end
    subgraph DataLayer["Data Layer"]
        aMongo[("MongoDB")]
        aFiles[("PDF object storage")]
        aQueue[("Redis job queue")]
    end
    subgraph ExternalLayer["External Services"]
        aLlm["LLM provider"]
        aMail["Email provider"]
    end

    aStudent -->|"uses"| aWeb
    aWeb -->|"HTTPS JSON"| aApi
    aApi -->|"authenticate and authorize"| aAuth
    aAuth -->|"authorized request"| aDomain
    aDomain -->|"read and write"| aMongo
    aDomain -->|"store and retrieve files"| aFiles
    aDomain -->|"enqueue long tasks"| aQueue
    aQueue -->|"dispatch jobs"| aWorker
    aWorker -->|"internal API request"| aFast
    aFast -->|"execute workflow"| aFlow
    aFlow -->|"model request"| aLlm
    aFlow -->|"validated result"| aWorker
    aWorker -->|"save result and status"| aMongo
    aDomain -->|"send reminders"| aMail
```

### Technology Stack Summary

| Layer | Technology | Version | Purpose |
|---|---|---|---|
| Web client | React, Vite, Tailwind CSS | To be pinned at setup | Student and admin interfaces |
| Client routing and data | React Router and query/cache library | To be pinned at setup | Protected navigation and API state |
| API | Node.js and Express | To be pinned at setup | REST endpoints and domain workflows |
| Data access | Mongoose | To be pinned at setup | MongoDB schemas and persistence |
| AI service | Python and FastAPI | To be pinned at setup | AI task orchestration and validation |
| Database | MongoDB | To be pinned at setup | Users, academic records, and task state |
| Charts and icons | Recharts and Lucide React | To be pinned at setup | Analytics charts and interface icons |
| File storage | Object storage | Provider to be selected | PDF source files and derived assets |
| Background jobs | Redis-backed queue | To be selected | AI processing and scheduled reminders |

### Data Storage & External Services

MongoDB stores user accounts, subjects, tasks, exams, plans, sessions, quizzes, attempts, resources, and notification state. PDF binaries belong in object storage, while MongoDB stores file metadata and processing status. A Redis-backed queue is recommended for long-running PDF and AI work. The FastAPI service calls an LLM provider through a server-side adapter; the Express application sends reminders through a selected email or notification provider. Provider credentials remain server-side.

### Key Architectural Decisions

- Start with a modular Express application and keep domain boundaries explicit; split services only when operational needs justify it.
- Put long-running AI and document processing behind a job queue, with observable status and retryable failure states.
- Enforce authentication, role checks, and record ownership in the API; frontend route guards are for navigation only.

## Component Relationships

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart LR
    subgraph cPresentation["Presentation"]
        cRoutes["React routes"]
        cPages["Feature pages"]
        cUi["Shared UI components"]
    end
    subgraph cClientData["Client Data"]
        cAuth["Auth state"]
        cQuery["Server state cache"]
        cHttp["API client"]
    end
    subgraph cApiBoundary["API Boundary"]
        cRouter["Express routers"]
        cMiddleware["Validation and auth middleware"]
        cController["Controllers"]
    end
    subgraph cBusiness["Business Logic"]
        cServices["Domain services"]
        cJobs["Job workers"]
        cAiClient["FastAPI client"]
    end
    subgraph cPersistence["Persistence"]
        cModels["Mongoose models"]
        cDatabase[("MongoDB")]
        cStorage[("Object storage")]
    end
    subgraph cAiComponents["AI Service"]
        cEndpoints["FastAPI endpoints"]
        cWorkflows["AI workflows"]
        cAdapters["PDF and LLM adapters"]
    end

    cRoutes -->|"selects"| cPages
    cPages -->|"composes"| cUi
    cPages -->|"reads data through"| cQuery
    cQuery -->|"uses"| cHttp
    cAuth -->|"provides access token"| cHttp
    cHttp -->|"HTTPS JSON"| cRouter
    cRouter -->|"passes through"| cMiddleware
    cMiddleware -->|"authorized request"| cController
    cController -->|"delegates"| cServices
    cServices -->|"queries and updates"| cModels
    cModels -->|"persists records"| cDatabase
    cServices -->|"stores file metadata and objects"| cStorage
    cServices -->|"enqueues long work"| cJobs
    cJobs -->|"requests AI task"| cAiClient
    cAiClient -->|"internal request"| cEndpoints
    cEndpoints -->|"dispatches"| cWorkflows
    cWorkflows -->|"uses"| cAdapters
```

### Component Inventory

| Component | Layer | Type | Responsibility |
|---|---|---|---|
| React routes and feature pages | Presentation | Routes and pages | Render public, student, and admin experiences |
| Shared UI components | Presentation | Components | Reusable forms, cards, tables, dialogs, and states |
| Auth state and server cache | Client data | State and query modules | Manage session state and cached API results |
| API client | Client data | HTTP service | Attach credentials and normalize API requests |
| Express routers | API boundary | Routes | Map versioned URLs to endpoint handlers |
| Validation and auth middleware | API boundary | Middleware | Validate inputs and authenticate requests |
| Controllers | API boundary | Controllers | Translate HTTP requests into application-service calls |
| Domain services | Business logic | Services | Apply ownership checks and academic workflow rules |
| Job workers | Business logic | Workers | Run asynchronous AI, PDF, and scheduled work |
| Mongoose models | Persistence | Models | Define document schemas, validation, and indexes |
| FastAPI endpoints | AI service | API routes | Authenticate internal calls and validate task inputs |
| AI workflows | AI service | Workflow modules | Build planner, summary, quiz, and assistant outputs |
| PDF and LLM adapters | AI service | Adapters | Isolate extraction and model-provider integrations |
