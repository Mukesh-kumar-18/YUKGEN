import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, NavLink, Route, Routes, useNavigate, useSearchParams } from "react-router-dom";
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Copy,
  Download,
  LayoutDashboard,
  Library,
  Moon,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Target,
  Sun,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { ApiError, apiBaseUrl, apiRequest, apiRequestBlob, ensureAccessToken, revokeAuthSession, setAccessToken, type AuthUser } from "./api";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  seedProfile,
  seedStudySessions,
  seedSubjects,
  seedTasks,
} from "./data/demoSeed";

type Task = {
  id: number | string;
  title: string;
  subject: string;
  subjectId?: string;
  due: string;
  dueDate: string;
  dueTime?: string;
  done: boolean;
  accent: string;
  priority?: string;
  description?: string;
};

const apiUrl = apiBaseUrl;
const chartData = Array.from({ length: 7 }, (_, index) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - 6 + index);
  const key = dateKey(date);
  const minutes = seedStudySessions
    .filter((session) => session.completed && dateKey(new Date(session.startAt)) === key)
    .reduce((total, session) => total + session.durationMinutes, 0);
  return { day: date.toLocaleDateString(undefined, { weekday: "short" }), hours: Math.round(minutes / 6) / 10 };
});

type UserSession = { user: AuthUser };

type NoteRecord = {
  id: string;
  title: string;
  subject: string;
  content: string;
  summary: string;
  updatedAt: string;
  pdfId?: string;
  fileName?: string;
  pageCount?: number;
  truncated?: boolean;
  extractionError?: string;
  processingStatus?: "uploaded" | "processing" | "ready" | "failed";
};

type CalendarEvent = { id: string; date: string; time: string; title: string; subject?: string; type?: string };
type FocusSession = { durationMinutes: number; remainingSeconds: number; endsAt: number | null; running: boolean };
type EventDocument = {
  _id: string;
  title: string;
  subjectId?: string;
  startAt: string;
  type: "study" | "revision" | "deadline" | "other";
};
type StudyPlanDocument = {
  _id: string;
  title: string;
  startDate: string;
  endDate: string;
  sessions: Array<{ date?: string; subject?: string; activity?: string; durationMinutes?: number }>;
  summary?: string;
};
type NotificationDocument = {
  _id: string;
  title: string;
  message: string;
  readAt?: string;
  createdAt: string;
};
type ProfileDocument = {
  name: string;
  email: string;
  role: AuthUser["role"];
  timezone: string;
  dailyStudyGoalHours: number;
  weekStartsOn: "Monday" | "Sunday";
  notificationPreferences: {
    taskReminders: boolean;
    studyPlanUpdates: boolean;
    weeklyProgress: boolean;
  };
};
type SubjectDocument = { _id: string; name: string; color?: string; term?: string };
type SubjectCard = { id: string; name: string; color: string; topic: string; progress: string; resources: string };
type NoteDocument = {
  _id: string;
  subjectId?: string;
  title: string;
  content: string;
  summary?: string;
  originalName: string;
  mimeType?: string;
  fileSize?: number;
  pageCount?: number;
  truncated?: boolean;
  extractionError?: string;
  processingStatus: "uploaded" | "processing" | "ready" | "failed";
  updatedAt: string;
};
type TaskDocument = {
  _id: string;
  title: string;
  subjectId?: string;
  description?: string;
  dueDate?: string;
  dueTime?: string;
  priority?: "low" | "medium" | "high";
  status: "todo" | "in_progress" | "done";
  estimatedMinutes?: number;
};
type ExamDocument = {
  _id: string;
  title: string;
  subjectId: string;
  scheduledAt: string;
  topics?: string[];
  preparationPercent?: number;
  status: "upcoming" | "preparing" | "completed";
};
type ExamCard = ExamDocument & { subject: string };
type ActivityDay = { date: string; minutes: number; sessions: number };
type DashboardTask = {
  _id: string;
  title: string;
  status: TaskDocument["status"];
  subjectName: string;
  dueDate?: string;
  dueTime?: string;
};
type DashboardSummary = {
  taskCounts: { total: number; completed: number; open: number };
  recentTasks: DashboardTask[];
  subjectCount: number;
  upcomingExams: Array<{ _id: string; title: string; subjectName: string; scheduledAt: string; preparationPercent: number }>;
  study: {
    totalMinutes: number;
    totalSessions: number;
    weeklyMinutes: number;
    weeklySessions: number;
    activity: ActivityDay[];
  };
  quizPerformance: { averageScore: number | null; attempts: number };
};
type AnalyticsReport = {
  summary: {
    totalTasks: number;
    completedTasks: number;
    taskCompletionPercent: number;
    studyMinutes: number;
    completedSessions: number;
    averageQuizScore: number | null;
    quizAttempts: number;
  };
  activity: ActivityDay[];
  subjects: Array<{
    id: string;
    name: string;
    color: string;
    studyMinutes: number;
    tasksTotal: number;
    tasksCompleted: number;
    taskCompletionPercent: number;
  }>;
};

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatStudyGuide(text: string) {
  return text
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/^[ \t]*[-*][ \t]+/gm, "• ")
    .replace(/^\s*---+\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function studyGuidePrompt(note: NoteRecord) {
  return `Write clear study notes for a student using the source below. Use plain, natural language and short sentences, as if a teacher were explaining it in class. Keep only the important ideas, explain difficult words simply, and avoid robotic headings, repeated definitions, filler, or references to AI. Do not add facts that are not in the source.\n\nTitle: ${note.title}\nSubject: ${note.subject}\nSource: ${note.content}`;
}

async function generateText(prompt: string, systemInstruction?: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 75_000);
  try {
    const result = await apiRequest<{ text: string }>("/ai/generate", {
      method: "POST",
      signal: controller.signal,
      body: JSON.stringify({ prompt, systemInstruction }),
    });
    return result.text;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("AI generation timed out. Please try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function readSession() {
  try {
    const stored = localStorage.getItem("studysync-user");
    if (!stored) return null;
    const parsed = JSON.parse(stored) as { token?: unknown; user?: AuthUser };
    const user = parsed.user;
    if (!user?.id || !user.email || !user.name) return null;
    if (typeof parsed.token === "string") {
      localStorage.setItem("studysync-user", JSON.stringify({ user }));
    }
    return { user };
  } catch {
    return null;
  }
}

function toSubjectCard(subject: SubjectDocument): SubjectCard {
  return {
    id: subject._id,
    name: subject.name,
    color: subject.color ?? "#7770d7",
    topic: subject.term ?? "New course",
    progress: "0%",
    resources: "0 resources",
  };
}

function toTaskRecord(record: TaskDocument, subjects: SubjectCard[]): Task {
  const dueDate = record.dueDate?.slice(0, 10) ?? "";
  const subject = subjects.find((item) => item.id === record.subjectId);
  return {
    id: record._id,
    title: record.title,
    subject: subject?.name ?? "General",
    subjectId: record.subjectId,
    due: dueDate ? new Date(`${dueDate}T00:00:00`).toLocaleDateString() : "No date",
    dueDate,
    dueTime: record.dueTime,
    done: record.status === "done",
    accent: subject?.color ?? "#7770d7",
    priority: record.priority ?? "medium",
    description: record.description,
  };
}

function toExamCard(record: ExamDocument, subjects: SubjectCard[]): ExamCard {
  return {
    ...record,
    subject: subjects.find((subject) => subject.id === record.subjectId)?.name ?? "Unknown subject",
  };
}

function toCalendarEvent(record: EventDocument, subjects: SubjectCard[]): CalendarEvent {
  const start = new Date(record.startAt);
  return {
    id: record._id,
    title: record.title,
    date: dateKey(start),
    time: start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }),
    subject: subjects.find((subject) => subject.id === record.subjectId)?.name,
    type: record.type,
  };
}

function toNoteRecord(record: NoteDocument, subjects: SubjectCard[]): NoteRecord {
  const updatedAt = new Date(record.updatedAt);
  return {
    id: record._id,
    title: record.title,
    subject: subjects.find((subject) => subject.id === record.subjectId)?.name ?? "General",
    content: record.content ?? "",
    summary: record.summary ?? "",
    updatedAt: Number.isNaN(updatedAt.getTime()) ? "Saved" : `Updated ${updatedAt.toLocaleDateString()}`,
    ...(record.mimeType === "application/pdf" ? { pdfId: record._id } : {}),
    ...(typeof record.pageCount === "number" ? { pageCount: record.pageCount } : {}),
    ...(record.truncated ? { truncated: true } : {}),
    ...(record.extractionError ? { extractionError: record.extractionError } : {}),
    processingStatus: record.processingStatus,
  };
}

async function requestNoteStudyGuide(noteId: string, regenerate = false) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 110_000);
  try {
    return await apiRequest<{ note: NoteDocument; cached: boolean }>(`/notes/${noteId}/study-guide`, {
      method: "POST",
      signal: controller.signal,
      body: JSON.stringify({ regenerate }),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Study guide generation timed out. Please try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function downloadStudyGuideFile(note: NoteRecord) {
  const safeTitle = (note.title || "study-guide")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "study-guide";
  const fileContents = `# ${note.title}\nSubject: ${note.subject}\n\n${note.summary}\n`;
  const blob = new Blob([fileContents], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${safeTitle}-study-guide.md`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function getSubjectRequestError(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.status === 0) return "Could not connect to StudySync. Check that the API is running and try again.";
  if (error instanceof TypeError) return "Could not connect to StudySync. Check that the API is running and try again.";
  return error instanceof Error ? error.message : fallback;
}

function Protected({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<"checking" | "authenticated" | "unauthenticated" | "unavailable">("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const handleExpired = () => {
      if (active) setStatus("unauthenticated");
    };
    window.addEventListener("studysync:session-expired", handleExpired);
    void ensureAccessToken()
      .then(() => {
        if (active) setStatus("authenticated");
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) setStatus("unauthenticated");
        else setStatus("unavailable");
      });
    return () => {
      active = false;
      window.removeEventListener("studysync:session-expired", handleExpired);
    };
  }, [attempt]);

  if (status === "checking") {
    return <main className="auth-page"><p role="status">Checking your saved session...</p></main>;
  }
  if (status === "unauthenticated") return <Navigate to="/login" replace />;
  if (status === "unavailable") {
    return (
      <main className="auth-page">
        <section className="auth-card">
          <h1>Can’t verify your session</h1>
          <p>Reconnect to StudySync and try again. Your saved login has not been removed.</p>
          <button className="primary-button auth-submit" onClick={() => setAttempt((current) => current + 1)}>Try again</button>
        </section>
      </main>
    );
  }
  return children;
}

function Logo() {
  return (
    <div className="brand"><img className="brand-image" src="/yukgen-neon-logo.png" alt="Yukgen: Learn, Plan, Achieve" /></div>
  );
}

function Sidebar() {
  const links = [
    ["/", "Dashboard", LayoutDashboard],
    ["/tasks", "Tasks", Check],
    ["/calendar", "Calendar", CalendarDays],
    ["/exams", "Exams", Target],
    ["/planner", "AI Planner", Sparkles],
    ["/focus", "Focus Mode", Clock3],
    ["/subjects", "Subjects", Library],
    ["/notes", "Notes", BookOpen],
    ["/analytics", "Analytics", BarChart3],
  ] as const;

  return (
    <aside className="sidebar">
      <Logo />
      <nav className="main-nav" aria-label="Main navigation">
        {links.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
            <Icon size={18} strokeWidth={1.8} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <NavLink to="/profile" className="nav-link"><Settings size={18} /><span>Settings</span></NavLink>
        <NavLink to="/help" className="nav-link"><CircleHelp size={18} /><span>Help & Support</span></NavLink>
      </div>
    </aside>
  );
}

function Header({ title }: { title: string }) {
  const [open, setOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("yukgen-theme") === "dark");
  const session = readSession();
  const userName = session?.user.name ?? "Student";
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("yukgen-theme", next ? "dark" : "light");
  }

  async function logout() {
    setLogoutError("");
    try {
      await revokeAuthSession();
      navigate("/login", { replace: true });
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Could not sign out. Please try again.");
    }
  }

  return (
    <header className="topbar">
      <h1>{title}</h1>
      <div className="topbar-wordmark" aria-label="Yukgen">Yukgen</div>
      <div className="topbar-actions">
        <button className="icon-button" aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleTheme}>{darkMode ? <Sun size={19} /> : <Moon size={19} />}</button>
        <button className="icon-button" aria-label="Search" onClick={() => navigate("/search")}><Search size={19} /></button>
        <button className="icon-button notification-button" aria-label="Notifications" onClick={() => navigate("/notifications")}><Bell size={19} /><span /></button>
        <div className="profile-wrap">
          <button className="profile-button" onClick={() => setOpen(!open)} aria-expanded={open}>
          <div className="avatar">{initials}</div>
          <div className="profile-copy"><strong>{userName}</strong><small>{session?.user.role === "admin" ? "Administrator" : "Student"}</small></div>
            <ChevronDown size={15} />
          </button>
          {open && (
            <div className="profile-menu">
              <button onClick={() => navigate("/profile")}><UserRound size={16} /> Profile</button>
              <button onClick={() => void logout()}><X size={16} /> Sign out</button>
              {logoutError && <p className="auth-error" role="alert">{logoutError}</p>}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-area">
        <Header title={title} />
        <div className="page-content">{children}</div>
      </main>
    </div>
  );
}

function Dashboard() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [isPlannerOpen, setPlannerOpen] = useState(false);
  const navigate = useNavigate();
  const firstName = readSession()?.user.name.split(/\s+/)[0] ?? "there";
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void apiRequest<DashboardSummary>("/dashboard/summary")
      .then((result) => {
        if (active) setSummary(result);
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load your dashboard."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const hoursLabel = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  const dashboardChartData = summary?.study.activity.map((day) => ({
    day: new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" }),
    hours: Math.round(day.minutes / 6) / 10,
  })) ?? [];

  async function toggleTask(task: DashboardTask) {
    setSavingTaskId(task._id);
    setError("");
    try {
      const updated = await apiRequest<TaskDocument>(`/tasks/${task._id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: task.status === "done" ? "todo" : "done" }),
      });
      setSummary((current) => {
        if (!current) return current;
        const completedDelta = Number(updated.status === "done") - Number(task.status === "done");
        return {
          ...current,
          taskCounts: {
            ...current.taskCounts,
            completed: current.taskCounts.completed + completedDelta,
            open: current.taskCounts.open - completedDelta,
          },
          recentTasks: current.recentTasks.map((item) => item._id === task._id ? { ...item, status: updated.status } : item),
        };
      });
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not update this task."));
    } finally {
      setSavingTaskId(null);
    }
  }

  return (
    <Shell title="Dashboard">
      <section className="welcome-row">
        <div>
          <p className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
          <h2>Good morning, {firstName}</h2>
          <p className="muted">Ready to make progress on your goals today?</p>
        </div>
        <button className="primary-button" onClick={() => setPlannerOpen(true)}><Sparkles size={17} /> Create study plan</button>
      </section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      {loading && !summary && <p className="subject-empty" role="status">Loading your saved study data...</p>}
      {!loading && !summary && !error && <p className="subject-empty">No dashboard data is available yet.</p>}
      {summary && (
        <>
          <section className="stats-grid" aria-label="Study summary">
            <article className="stat-card lavender"><div className="stat-icon"><Clock3 size={20} /></div><div><span>Recorded study time</span><strong>{hoursLabel(summary.study.totalMinutes)}</strong><small>{summary.study.totalSessions} completed sessions</small></div></article>
            <article className="stat-card peach"><div className="stat-icon"><Target size={20} /></div><div><span>Tasks completed</span><strong>{summary.taskCounts.completed}/{summary.taskCounts.total}</strong><small>{summary.taskCounts.open} open tasks</small></div></article>
            <article className="stat-card mint"><div className="stat-icon"><CalendarDays size={20} /></div><div><span>Subjects</span><strong>{summary.subjectCount}</strong><small>{summary.upcomingExams.length} upcoming exams</small></div></article>
          </section>

          <section className="dashboard-grid">
            <article className="panel tasks-panel">
              <div className="panel-heading"><div><p className="section-kicker">MY WORK</p><h3>Tasks & assignments</h3></div><button className="text-button" onClick={() => navigate("/tasks")}>View all <ChevronRight size={15} /></button></div>
              <div className="task-list">
                {summary.recentTasks.map((task) => (
                  <div className={`task-row${task.status === "done" ? " done" : ""}`} key={task._id}>
                    <button className="task-check" disabled={savingTaskId === task._id} onClick={() => void toggleTask(task)} aria-label={`${task.status === "done" ? "Reopen" : "Mark"} ${task.title} ${task.status === "done" ? "" : "complete"}`}>{task.status === "done" && <Check size={13} />}</button>
                    <div className="task-accent" />
                    <div className="task-copy"><strong>{task.title}</strong><span>{task.subjectName}</span></div>
                    <span className="task-due">{task.dueDate ? new Date(`${task.dueDate.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "No due date"}</span>
                  </div>
                ))}
                {summary.recentTasks.length === 0 && <p className="subject-empty">No saved tasks yet.</p>}
              </div>
              <button className="add-button" onClick={() => navigate("/tasks")}><Plus size={16} /> Add new task</button>
            </article>

            <article className="panel schedule-panel">
              <div className="panel-heading"><div><p className="section-kicker">UP NEXT</p><h3>Upcoming exams</h3></div><button className="text-button" onClick={() => navigate("/exams")}>View all <ChevronRight size={15} /></button></div>
              <div className="timeline">
                {summary.upcomingExams.map((exam, index) => (
                  <div className="timeline-row" key={exam._id}>
                    <time>{new Date(exam.scheduledAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time>
                    <div className={`timeline-card ${["purple", "orange", "blue"][index % 3]}`}><span>{exam.subjectName}</span><strong>{exam.title}</strong><small>{exam.preparationPercent}% prepared</small></div>
                  </div>
                ))}
                {summary.upcomingExams.length === 0 && <p className="muted">No upcoming exams saved.</p>}
              </div>
            </article>
          </section>

          <section className="bottom-grid">
            <article className="panel chart-panel">
              <div className="panel-heading"><div><p className="section-kicker">LAST 7 DAYS</p><h3>Study activity</h3></div><span className="range-button">Hours</span></div>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dashboardChartData} margin={{ left: -22, right: 4, top: 10 }}>
                    <defs><linearGradient id="activity" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#7068dc" stopOpacity={0.26}/><stop offset="100%" stopColor="#7068dc" stopOpacity={0}/></linearGradient></defs>
                    <CartesianGrid stroke="#eef0f5" vertical={false} />
                    <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#9297a7", fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9297a7", fontSize: 12 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="hours" stroke="#7068dc" strokeWidth={2.5} fill="url(#activity)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </article>
            <article className="panel goal-panel">
              <div className="panel-heading"><div><p className="section-kicker">TASK OVERVIEW</p><h3>Task progress</h3></div></div>
              <div className="goal-content">
                <div className="progress-ring" style={{ "--progress": `${summary.taskCounts.total ? Math.round((summary.taskCounts.completed / summary.taskCounts.total) * 100) : 0}%` } as React.CSSProperties}><div><strong>{summary.taskCounts.total ? Math.round((summary.taskCounts.completed / summary.taskCounts.total) * 100) : 0}%</strong><span>completed</span></div></div>
                <div className="goal-stats"><div><span>Completed</span><strong>{summary.taskCounts.completed}</strong></div><div><span>Open</span><strong>{summary.taskCounts.open}</strong></div></div>
              </div>
            </article>
          </section>
        </>
      )}

      {isPlannerOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setPlannerOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setPlannerOpen(false)} aria-label="Close"><X size={18} /></button>
            <div className="modal-icon"><Sparkles size={22} /></div>
            <h3>Create your study plan</h3><p>Tell Yukgen about your goals and available time.</p>
            <label>What do you want to study?<input defaultValue="Prepare for upcoming exams" /></label>
            <label>Available time<select defaultValue="2"><option value="1">1 hour per day</option><option value="2">2 hours per day</option><option value="3">3 hours per day</option></select></label>
            <button className="primary-button modal-action" onClick={() => { setPlannerOpen(false); navigate("/planner"); }}>Generate plan</button>
          </div>
        </div>
      )}
    </Shell>
  );
}

function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [subjects, setSubjects] = useState<SubjectCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [activeFilter, setActiveFilter] = useState("All");
  const [showAdd, setShowAdd] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskSubjectId, setTaskSubjectId] = useState("");
  const [taskDueDate, setTaskDueDate] = useState(dateKey(new Date()));
  const [taskDueTime, setTaskDueTime] = useState("16:00");
  const [taskPriority, setTaskPriority] = useState<"low" | "medium" | "high" | "">("");
  const [taskDescription, setTaskDescription] = useState("");
  const saveLock = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void Promise.all([
      apiRequest<{ data: TaskDocument[] }>("/tasks?limit=100"),
      apiRequest<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([taskResult, subjectResult]) => {
        if (!active) return;
        const loadedSubjects = subjectResult.data.map(toSubjectCard);
        setSubjects(loadedSubjects);
        setTasks(taskResult.data.map((task) => toTaskRecord(task, loadedSubjects)));
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load tasks."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const visibleTasks = tasks.filter((task) => {
    if (activeFilter === "To do") return !task.done;
    if (activeFilter === "Completed") return task.done;
    return true;
  });

  function openNewTask() {
    setEditingTaskId(null);
    setTaskTitle("");
    setTaskSubjectId("");
    setTaskDueDate(dateKey(new Date()));
    setTaskDueTime("16:00");
    setTaskPriority("");
    setTaskDescription("");
    setError("");
    setShowAdd(true);
  }

  function openTaskEditor(task: Task) {
    setEditingTaskId(String(task.id));
    setTaskTitle(task.title);
    setTaskSubjectId(task.subjectId ?? "");
    setTaskDueDate(task.dueDate);
    setTaskDueTime(task.dueTime ?? "");
    setTaskPriority(
      task.priority === "low" || task.priority === "medium" || task.priority === "high"
        ? task.priority
        : "",
    );
    setTaskDescription(task.description ?? "");
    setError("");
    setShowAdd(true);
  }

  async function saveTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskTitle.trim() || !taskPriority || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError("");
    const payload = {
      title: taskTitle.trim(),
      subjectId: taskSubjectId || undefined,
      description: taskDescription.trim() || undefined,
      dueDate: taskDueDate || undefined,
      dueTime: taskDueTime || undefined,
      priority: taskPriority,
    };
    try {
      const saved = editingTaskId
        ? await apiRequest<TaskDocument>(`/tasks/${editingTaskId}`, { method: "PATCH", body: JSON.stringify(payload) })
        : await apiRequest<TaskDocument>("/tasks", { method: "POST", body: JSON.stringify(payload) });
      const updatedTask = toTaskRecord(saved, subjects);
      setTasks((current) => editingTaskId
        ? current.map((task) => String(task.id) === editingTaskId ? updatedTask : task)
        : [updatedTask, ...current]);
      setShowAdd(false);
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not save this task."));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function toggleTask(task: Task) {
    const status = task.done ? "todo" : "done";
    setError("");
    try {
      const updated = await apiRequest<TaskDocument>(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      const mapped = toTaskRecord(updated, subjects);
      setTasks((current) => current.map((item) => String(item.id) === String(task.id) ? mapped : item));
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not update task status."));
    }
  }

  async function deleteTask(task: Task) {
    setDeletingTaskId(String(task.id));
    setError("");
    try {
      await apiRequest<void>(`/tasks/${task.id}`, { method: "DELETE" });
      setTasks((current) => current.filter((item) => String(item.id) !== String(task.id)));
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not delete this task."));
    } finally {
      setDeletingTaskId(null);
    }
  }

  return (
    <Shell title="Tasks">
      <section className="feature-heading">
        <div><p className="eyebrow">YOUR WORKLOAD</p><h2>Tasks</h2><p className="muted">Stay on top of assignments and study goals.</p></div>
        <button className="primary-button" onClick={openNewTask}><Plus size={16} /> Add task</button>
      </section>
      <section className="feature-toolbar">
        <div className="filter-tabs">
          {[["All", "All tasks"], ["To do", "To do"], ["Completed", "Completed"]].map(([value, label]) => (
            <button key={value} className={activeFilter === value ? "active" : ""} onClick={() => setActiveFilter(value)}>{label}</button>
          ))}
        </div>
        <button className="secondary-button" onClick={() => setActiveFilter(activeFilter === "All" ? "To do" : "All")}>Filter <ChevronDown size={14} /></button>
      </section>
      {error && !showAdd && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="panel task-table">
        {loading ? <p className="subject-empty" role="status">Loading tasks...</p>
          : error && tasks.length === 0 ? <p className="subject-form-error" role="alert">{error}</p>
            : visibleTasks.length === 0 ? <p className="subject-empty">No tasks found.</p>
              : visibleTasks.map((task) => (
          <div className={`task-table-row${task.done ? " done" : ""}`} key={task.id}>
            <button className="task-check" onClick={() => void toggleTask(task)} aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}>{task.done && <Check size={13} />}</button>
            <div className="task-accent" style={{ background: task.accent }} />
            <div className="task-copy"><strong>{task.title}</strong><span>{task.subject}{task.dueTime ? ` · ${task.dueTime}` : ""}</span></div>
            <span className="priority-pill">{task.priority ?? "medium"} priority</span>
            <span className="task-due">{task.due}</span>
            <div className="task-actions">
              <button className="more-button" onClick={() => openTaskEditor(task)} aria-label={`Edit ${task.title}`}><Pencil size={15} /></button>
              <button className="more-button" onClick={() => void deleteTask(task)} disabled={deletingTaskId === String(task.id)} aria-label={`Delete ${task.title}`}><Trash2 size={15} /></button>
            </div>
          </div>
        ))}
      </section>
      {showAdd && (
        <div className="modal-backdrop" onMouseDown={() => { if (!saving) setShowAdd(false); }}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAdd(false)} disabled={saving}><X size={18} /></button>
            <h3>{editingTaskId ? "Edit task" : "Add a task"}</h3>
            <form onSubmit={(event) => { void saveTask(event); }}>
              <label>Task name<input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} placeholder="Enter task title" maxLength={200} required /></label>
              <label>Subject<select value={taskSubjectId} onChange={(event) => setTaskSubjectId(event.target.value)}><option value="">General</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
              <div className="form-grid">
                <label>Due date<input type="date" value={taskDueDate} onChange={(event) => setTaskDueDate(event.target.value)} /></label>
                <label>Due time<input type="time" value={taskDueTime} onChange={(event) => setTaskDueTime(event.target.value)} /></label>
              </div>
              <label>Priority<select value={taskPriority} onChange={(event) => setTaskPriority(event.target.value as "low" | "medium" | "high" | "")} required><option value="" disabled>Select priority</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
              <label>Description<textarea value={taskDescription} onChange={(event) => setTaskDescription(event.target.value)} rows={3} maxLength={5000} /></label>
              {error && <p className="subject-form-error" role="alert">{error}</p>}
              <button type="submit" className="primary-button modal-action" disabled={saving || !taskTitle.trim() || !taskPriority}>{saving ? "Saving..." : editingTaskId ? "Save changes" : "Add task"}</button>
            </form>
          </div>
        </div>
      )}
    </Shell>
  );
}

function ExamsPage() {
  const [exams, setExams] = useState<ExamCard[]>([]);
  const [subjects, setSubjects] = useState<SubjectCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [scheduledDate, setScheduledDate] = useState(dateKey(new Date()));
  const [topicsText, setTopicsText] = useState("");
  const [preparationPercent, setPreparationPercent] = useState("0");
  const [status, setStatus] = useState<ExamDocument["status"]>("upcoming");
  const saveLock = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void Promise.all([
      apiRequest<{ data: ExamDocument[] }>("/exams?limit=100"),
      apiRequest<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([examResult, subjectResult]) => {
        if (!active) return;
        const loadedSubjects = subjectResult.data.map(toSubjectCard);
        setSubjects(loadedSubjects);
        setExams(examResult.data.map((exam) => toExamCard(exam, loadedSubjects)));
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load exams."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function resetForm() {
    setEditingId(null);
    setTitle("");
    setSubjectId(subjects[0]?.id ?? "");
    setScheduledDate(dateKey(new Date()));
    setTopicsText("");
    setPreparationPercent("0");
    setStatus("upcoming");
    setError("");
  }

  function openNewExam() {
    resetForm();
    setShowForm(true);
  }

  function openExamEditor(exam: ExamCard) {
    setEditingId(exam._id);
    setTitle(exam.title);
    setSubjectId(exam.subjectId);
    setScheduledDate(exam.scheduledAt.slice(0, 10));
    setTopicsText((exam.topics ?? []).join("\n"));
    setPreparationPercent(String(exam.preparationPercent ?? 0));
    setStatus(exam.status);
    setError("");
    setShowForm(true);
  }

  async function saveExam(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || !subjectId || !scheduledDate || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError("");
    const payload = {
      title: title.trim(),
      subjectId,
      scheduledAt: scheduledDate,
      topics: topicsText.split(/[\n,]/).map((topic) => topic.trim()).filter(Boolean),
      preparationPercent: Number(preparationPercent),
      status,
    };
    try {
      const saved = editingId
        ? await apiRequest<ExamDocument>(`/exams/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) })
        : await apiRequest<ExamDocument>("/exams", { method: "POST", body: JSON.stringify(payload) });
      const mapped = toExamCard(saved, subjects);
      setExams((current) => editingId
        ? current.map((exam) => exam._id === editingId ? mapped : exam)
        : [mapped, ...current]);
      setShowForm(false);
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not save this exam."));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function deleteExam(exam: ExamCard) {
    setDeletingId(exam._id);
    setError("");
    try {
      await apiRequest<void>(`/exams/${exam._id}`, { method: "DELETE" });
      setExams((current) => current.filter((item) => item._id !== exam._id));
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not delete this exam."));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Shell title="Exams">
      <section className="feature-heading">
        <div><p className="eyebrow">EXAM TRACKER</p><h2>Exams</h2><p className="muted">Track exam dates, syllabus topics, and preparation progress.</p></div>
        <button className="primary-button" onClick={openNewExam}><Plus size={16} /> Add exam</button>
      </section>
      {error && !showForm && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="exam-grid">
        {loading ? <p className="subject-empty" role="status">Loading exams...</p>
          : error && exams.length === 0 ? null
            : exams.length === 0 ? <p className="subject-empty">No exams saved yet. Add one to get started.</p>
              : exams.map((exam) => (
            <article className="panel exam-card" key={exam._id}>
              <div className="panel-heading">
                <div><p className="section-kicker">{exam.subject}</p><h3>{exam.title}</h3></div>
                <span className="priority-pill">{exam.status}</span>
              </div>
              <p className="exam-date">{new Date(`${exam.scheduledAt.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", year: "numeric" })}</p>
              <div className="subject-progress"><div><span style={{ width: `${exam.preparationPercent ?? 0}%`, background: "#7770d7" }} /></div><strong>{exam.preparationPercent ?? 0}%</strong></div>
              {!!exam.topics?.length && <p className="exam-topics">{exam.topics.join(" · ")}</p>}
              <div className="exam-actions">
                <button className="secondary-button" onClick={() => openExamEditor(exam)}><Pencil size={14} /> Edit</button>
                <button className="secondary-button" onClick={() => void deleteExam(exam)} disabled={deletingId === exam._id}><Trash2 size={14} /> {deletingId === exam._id ? "Deleting..." : "Delete"}</button>
              </div>
            </article>
          ))}
      </section>
      {showForm && (
        <div className="modal-backdrop" onMouseDown={() => { if (!saving) setShowForm(false); }}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowForm(false)} disabled={saving}><X size={18} /></button>
            <h3>{editingId ? "Edit exam" : "Add exam"}</h3>
            <form onSubmit={(event) => { void saveExam(event); }}>
              <label>Exam title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required /></label>
              <label>Subject<select value={subjectId} onChange={(event) => setSubjectId(event.target.value)} required><option value="">Choose a subject</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
              <label>Exam date<input type="date" value={scheduledDate} onChange={(event) => setScheduledDate(event.target.value)} required /></label>
              <label>Syllabus topics<textarea value={topicsText} onChange={(event) => setTopicsText(event.target.value)} rows={3} placeholder="One topic per line" /></label>
              <div className="form-grid">
                <label>Preparation progress (%)<input type="number" min="0" max="100" value={preparationPercent} onChange={(event) => setPreparationPercent(event.target.value)} /></label>
                <label>Status<select value={status} onChange={(event) => setStatus(event.target.value as ExamDocument["status"])}><option value="upcoming">Upcoming</option><option value="preparing">Preparing</option><option value="completed">Completed</option></select></label>
              </div>
              {error && <p className="subject-form-error" role="alert">{error}</p>}
              <button type="submit" className="primary-button modal-action" disabled={saving || !title.trim() || !subjectId}>{saving ? "Saving..." : editingId ? "Save changes" : "Add exam"}</button>
            </form>
          </div>
        </div>
      )}
    </Shell>
  );
}

function CalendarPage() {
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const today = new Date();
  const [visibleMonth, setVisibleMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState(dateKey(today));
  const [dateChosen, setDateChosen] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState(dateKey(today));
  const [eventTime, setEventTime] = useState("15:30");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [calendarSubjects, setCalendarSubjects] = useState<SubjectCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingEvent, setSavingEvent] = useState(false);
  const [calendarError, setCalendarError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setCalendarError("");
    void Promise.all([
      apiRequest<{ data: TaskDocument[] }>("/tasks?limit=100"),
      apiRequest<{ data: SubjectDocument[] }>("/subjects?limit=100"),
      apiRequest<{ data: EventDocument[] }>("/events?limit=100"),
    ])
      .then(([taskResult, subjectResult, eventResult]) => {
        if (!active) return;
        const subjects = subjectResult.data.map(toSubjectCard);
        setCalendarSubjects(subjects);
        setTasks(taskResult.data.map((task) => toTaskRecord(task, subjects)));
        setEvents(eventResult.data.map((event) => toCalendarEvent(event, subjects)));
      })
      .catch((error: unknown) => {
        if (active) setCalendarError(getSubjectRequestError(error, "Could not load calendar data."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const gridStart = new Date(monthStart);
  const mondayOffset = (monthStart.getDay() + 6) % 7;
  gridStart.setDate(monthStart.getDate() - mondayOffset);
  const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  const calendarCellCount = Math.ceil((mondayOffset + daysInMonth) / 7) * 7;
  const days = Array.from({ length: calendarCellCount }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    return date;
  });
  const selectedEvents = events
    .filter((event) => event.date === selectedDate)
    .sort((a, b) => a.time.localeCompare(b.time));
  const selectedTasks = tasks
    .filter((task) => task.dueDate === selectedDate)
    .sort((a, b) => (a.dueTime ?? "").localeCompare(b.dueTime ?? ""));

  async function addEvent() {
    if (!eventTitle.trim() || !eventDate || savingEvent) return;
    setSavingEvent(true);
    setCalendarError("");
    try {
      const saved = await apiRequest<EventDocument>("/events", {
        method: "POST",
        body: JSON.stringify({
          title: eventTitle.trim(),
          startAt: new Date(`${eventDate}T${eventTime || "00:00"}:00`).toISOString(),
          type: "study",
        }),
      });
      setEvents((current) => [toCalendarEvent(saved, []), ...current]);
      setSelectedDate(eventDate);
      setDateChosen(true);
      setVisibleMonth(new Date(`${eventDate}T00:00:00`));
      setEventTitle("");
      setEventDate(selectedDate);
      setEventTime("15:30");
      setShowAdd(false);
    } catch (error) {
      setCalendarError(getSubjectRequestError(error, "Could not save this calendar event."));
    } finally {
      setSavingEvent(false);
    }
  }

  function changeMonth(offset: number) {
    setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  }

  function chooseDate(date: Date) {
    const key = dateKey(date);
    setSelectedDate(key);
    setDateChosen(true);
    if (date.getMonth() !== visibleMonth.getMonth()) {
      setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    }
  }

  async function toggleTask(id: Task["id"]) {
    const task = tasks.find((item) => String(item.id) === String(id));
    if (!task) return;
    try {
      const updated = await apiRequest<TaskDocument>(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: task.done ? "todo" : "done" }),
      });
      setTasks((current) => current.map((item) => String(item.id) === String(id) ? toTaskRecord(updated, calendarSubjects) : item));
    } catch (error) {
      setCalendarError(getSubjectRequestError(error, "Could not update this task."));
    }
  }

  return (
    <Shell title="Calendar">
      <section className="feature-heading">
        <div><p className="eyebrow">{visibleMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" }).toUpperCase()}</p><h2>Calendar</h2><p className="muted">Plan study sessions and keep deadlines in view.</p></div>
        <button className="primary-button" onClick={() => { setEventDate(selectedDate); setShowAdd(true); }}><Plus size={16} /> Add event</button>
      </section>
      {calendarError && <p className="subject-form-error" role="alert">{calendarError}</p>}
      <section className={`calendar-layout${dateChosen ? "" : " calendar-no-agenda"}`}>
        <article className="panel calendar-panel">
          <div className="calendar-header">
            <button className="secondary-button" onClick={() => { setVisibleMonth(new Date(today.getFullYear(), today.getMonth(), 1)); setSelectedDate(dateKey(today)); setDateChosen(true); }}>Today</button>
            <div><button className="more-button" aria-label="Previous month" onClick={() => changeMonth(-1)}>‹</button><strong>{visibleMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</strong><button className="more-button" aria-label="Next month" onClick={() => changeMonth(1)}>›</button></div>
            <div />
          </div>
          <div className="weekday-row">{labels.map((label) => <span key={label}>{label}</span>)}</div>
          {loading ? <p className="subject-empty" role="status">Loading calendar...</p> : <div className="calendar-grid">
            {days.map((day) => {
              const key = dateKey(day);
              const dayEvents = events.filter((event) => event.date === key);
              const dayTasks = tasks.filter((task) => task.dueDate === key);
              const isToday = key === dateKey(today);
              return (
                <button
                  type="button"
                  className={`calendar-day${day.getMonth() !== visibleMonth.getMonth() ? " outside" : ""}${key === selectedDate ? " selected" : ""}${isToday ? " today" : ""}`}
                  key={key}
                  onClick={() => chooseDate(day)}
                  aria-label={`${day.toLocaleDateString()}, ${dayTasks.length} tasks, ${dayEvents.length} events`}
                  aria-pressed={key === selectedDate}
                >
                  <span>{day.getDate()}</span>
                  {dayTasks.slice(0, 1).map((task) => <small className="calendar-event task-calendar-event" key={`task-${task.id}`}>{task.title}</small>)}
                  {dayEvents.slice(0, dayTasks.length ? 0 : 1).map((event) => <small className="calendar-event purple" key={event.id}>{event.title}</small>)}
                  {dayTasks.length + dayEvents.length > 1 && <small className="calendar-more">+{dayTasks.length + dayEvents.length - 1} more</small>}
                </button>
              );
            })}
          </div>}
        </article>
        {dateChosen && <aside className="panel agenda-panel">
          <div className="panel-heading"><div><p className="section-kicker">{selectedDate === dateKey(today) ? "TODAY" : "SELECTED DATE"}</p><h3>{new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</h3></div></div>
          {selectedTasks.length > 0 && (
            <section className="agenda-section">
              <p className="section-kicker">TASKS DUE · {selectedTasks.length}</p>
              {selectedTasks.map((task) => (
                <div className={`agenda-item calendar-task-row${task.done ? " done" : ""}`} key={task.id}>
                  <button className="task-check" onClick={() => toggleTask(task.id)} aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}>{task.done && <Check size={13} />}</button>
                  <div><strong>{task.title}</strong><span>{task.subject} · Due {task.dueTime ?? "all day"}</span></div>
                </div>
              ))}
            </section>
          )}
          {selectedEvents.length > 0 && (
            <section className="agenda-section">
              <p className="section-kicker">EVENTS · {selectedEvents.length}</p>
              {selectedEvents.map((event) => <div className="agenda-item" key={event.id}><time>{event.time}</time><div><strong>{event.title}</strong><span>Scheduled event</span></div></div>)}
            </section>
          )}
          {selectedTasks.length === 0 && selectedEvents.length === 0 && <div className="calendar-empty"><CalendarDays size={22} /><p>No tasks or events for this date.</p><button className="text-button" onClick={() => { setEventDate(selectedDate); setShowAdd(true); }}><Plus size={14} /> Add an event</button></div>}
        </aside>}
      </section>
      {showAdd && (
        <div className="modal-backdrop" onMouseDown={() => setShowAdd(false)}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAdd(false)} disabled={savingEvent}><X size={18} /></button>
            <h3>Add calendar event</h3>
            <label>Event title<input value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} placeholder="Study session" /></label>
            <div className="form-grid">
              <label>Date<input type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} required /></label>
              <label>Time<input type="time" value={eventTime} onChange={(event) => setEventTime(event.target.value)} /></label>
            </div>
            <button className="primary-button modal-action" onClick={() => void addEvent()} disabled={savingEvent || !eventTitle.trim()}>{savingEvent ? "Saving..." : "Add event"}</button>
          </div>
        </div>
      )}
    </Shell>
  );
}

function FocusPage() {
  const defaultDuration = 25;
  const [focus, setFocus] = useState<FocusSession>({
    durationMinutes: defaultDuration,
    remainingSeconds: defaultDuration * 60,
    endsAt: null,
    running: false,
  });
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [sessionMessage, setSessionMessage] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [tasksLoading, setTasksLoading] = useState(true);
  const sessionStartAt = useRef<number | null>(null);
  const sessionSaved = useRef(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<{ data: TaskDocument[] }>("/tasks?limit=100"),
      apiRequest<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([taskResult, subjectResult]) => {
        if (!active) return;
        const subjects = subjectResult.data.map(toSubjectCard);
        setTasks(taskResult.data.map((task) => toTaskRecord(task, subjects)));
      })
      .catch((error: unknown) => {
        if (active) setSessionError(getSubjectRequestError(error, "Could not load tasks for your focus session."));
      })
      .finally(() => {
        if (active) setTasksLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!focus.running || !focus.endsAt) return;
    const timerId = window.setInterval(() => {
      setFocus((current) => {
        if (!current.endsAt) return current;
        const remainingSeconds = Math.max(0, Math.ceil((current.endsAt - Date.now()) / 1000));
        return remainingSeconds === 0
          ? { ...current, remainingSeconds: 0, endsAt: null, running: false }
          : { ...current, remainingSeconds };
      });
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [focus.running, focus.endsAt]);

  useEffect(() => {
    if (focus.running || focus.remainingSeconds !== 0 || !sessionStartAt.current || sessionSaved.current) return;
    sessionSaved.current = true;
    const endedAt = Date.now();
    const task = tasks.find((item) => String(item.id) === selectedTaskId);
    setSessionError("");
    setSessionMessage("");
    void apiRequest("/study-sessions", {
      method: "POST",
      body: JSON.stringify({
        title: task?.title ?? "Focus session",
        startAt: new Date(sessionStartAt.current).toISOString(),
        endAt: new Date(endedAt).toISOString(),
        durationMinutes: focus.durationMinutes,
        status: "completed",
        ...(task?.id ? { taskId: String(task.id) } : {}),
        ...(task?.subjectId ? { subjectId: task.subjectId } : {}),
      }),
    })
      .then(() => setSessionMessage("Completed focus session saved."))
      .catch((error: unknown) => setSessionError(getSubjectRequestError(error, "Could not save your completed focus session.")))
      .finally(() => {
        sessionStartAt.current = null;
      });
  }, [focus.durationMinutes, focus.remainingSeconds, focus.running, selectedTaskId, tasks]);

  const activeTask = tasks.find((task) => String(task.id) === selectedTaskId && !task.done);
  const totalSeconds = focus.durationMinutes * 60;
  const minutes = Math.floor(focus.remainingSeconds / 60).toString().padStart(2, "0");
  const seconds = (focus.remainingSeconds % 60).toString().padStart(2, "0");

  function chooseDuration(durationMinutes: number) {
    setFocus({ durationMinutes, remainingSeconds: durationMinutes * 60, endsAt: null, running: false });
  }

  function startOrResume() {
    const remainingSeconds = focus.remainingSeconds > 0 ? focus.remainingSeconds : focus.durationMinutes * 60;
    if (!sessionStartAt.current || focus.remainingSeconds === 0) {
      sessionStartAt.current = Date.now();
      sessionSaved.current = false;
    }
    setFocus({ ...focus, remainingSeconds, endsAt: Date.now() + remainingSeconds * 1000, running: true });
    setSessionMessage("");
    setSessionError("");
  }

  function pause() {
    const remainingSeconds = focus.endsAt ? Math.max(0, Math.ceil((focus.endsAt - Date.now()) / 1000)) : focus.remainingSeconds;
    setFocus({ ...focus, remainingSeconds, endsAt: null, running: false });
  }

  function reset() {
    sessionStartAt.current = null;
    sessionSaved.current = false;
    setFocus({ ...focus, remainingSeconds: focus.durationMinutes * 60, endsAt: null, running: false });
  }

  function exitFocusMode() {
    const resetSession = {
      durationMinutes: focus.durationMinutes,
      remainingSeconds: focus.durationMinutes * 60,
      endsAt: null,
      running: false,
    };
    sessionStartAt.current = null;
    sessionSaved.current = false;
    setFocus(resetSession);
  }

  return (
    <Shell title="Focus Mode">
      <div className="focus-page">
        <section className="feature-heading focus-heading">
          <div>
            <p className="eyebrow">DISTRACTION-FREE STUDY SESSION</p>
            <h2>Focus on one thing.</h2>
            <p className="muted">Set a timer, choose a task, and give it your full attention.</p>
          </div>
          <NavLink to="/" className="secondary-button" onClick={exitFocusMode}>Exit focus mode</NavLink>
        </section>
        <section className="focus-content">
          <article className="panel focus-card">
            <div className="focus-timer" role="timer" aria-label={`${minutes} minutes ${seconds} seconds remaining`}>
              <span>{focus.running ? "FOCUSING" : focus.remainingSeconds === 0 ? "SESSION COMPLETE" : "READY WHEN YOU ARE"}</span>
              <strong aria-live="polite">{minutes}:{seconds}</strong>
              <small>{focus.durationMinutes} minute session</small>
            </div>
            <div className="focus-durations" aria-label="Session length">
              {[25, 50, 90].map((duration) => (
                <button type="button" key={duration} className={focus.durationMinutes === duration ? "active" : ""} onClick={() => chooseDuration(duration)} disabled={focus.running}>{duration} min</button>
              ))}
            </div>
            <label className="focus-task-select">What will you work on?
              <select value={selectedTaskId} onChange={(event) => setSelectedTaskId(event.target.value)} disabled={focus.running}>
                <option value="">Choose a task (optional)</option>
                {tasks.filter((task) => !task.done).map((task) => <option key={task.id} value={task.id}>{task.title} · {task.subject}</option>)}
              </select>
            </label>
            {tasksLoading && <p className="muted" role="status">Loading your saved tasks...</p>}
            {sessionError && <p className="subject-form-error" role="alert">{sessionError}</p>}
            {sessionMessage && <p className="save-confirmation" role="status">{sessionMessage}</p>}
            {activeTask && <p className="focus-selected-task"><Check size={15} /> Working on <strong>{activeTask.title}</strong></p>}
            <div className="focus-controls">
              <button type="button" className="primary-button focus-start-button" onClick={focus.running ? pause : startOrResume}>
                {focus.running ? <><Pause size={17} /> Pause session</> : <><Play size={17} fill="currentColor" /> {focus.remainingSeconds === 0 ? "Start again" : focus.remainingSeconds < totalSeconds ? "Resume session" : "Start focusing"}</>}
              </button>
              <button type="button" className="secondary-button focus-reset-button" onClick={reset} disabled={!focus.running && focus.remainingSeconds === totalSeconds} aria-label="Reset timer"><RotateCcw size={16} /> Reset</button>
            </div>
          </article>
          <p className="focus-boundary"><CircleHelp size={15} /> Focus Mode keeps Yukgen distraction-free, but this website cannot block other tabs or websites.</p>
        </section>
      </div>
    </Shell>
  );
}

function PlannerPage() {
  const [goal, setGoal] = useState("Study goals");
  const [startDate, setStartDate] = useState(dateKey(new Date()));
  const [endDate, setEndDate] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    return dateKey(date);
  });
  const [dailyTime, setDailyTime] = useState("1");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [subjectOptions, setSubjectOptions] = useState<SubjectCard[]>([]);
  const [currentPlan, setCurrentPlan] = useState<StudyPlanDocument | null>(null);
  const [planText, setPlanText] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingSavedData, setLoadingSavedData] = useState(true);
  const [error, setError] = useState("");
  const plannedMinutes = currentPlan?.sessions.reduce((total, item) => total + (item.durationMinutes ?? 0), 0) ?? 0;

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<{ data: SubjectDocument[] }>("/subjects?limit=100"),
      apiRequest<{ data: StudyPlanDocument[] }>("/study-plans?limit=100"),
    ])
      .then(([subjectResult, planResult]) => {
        if (!active) return;
        const loadedSubjects = subjectResult.data.map(toSubjectCard);
        setSubjectOptions(loadedSubjects);
        const plan = planResult.data[0] ?? null;
        setCurrentPlan(plan);
        setPlanText(plan?.summary ?? "");
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load your saved study plans."));
      })
      .finally(() => {
        if (active) setLoadingSavedData(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function toggleSubject(subject: string) {
    setSubjects((current) => current.includes(subject)
      ? current.filter((item) => item !== subject)
      : [...current, subject]);
  }

  async function generatePlan() {
    if (!goal.trim() || !startDate || !endDate || endDate < startDate || loading) return;
    setLoading(true);
    setError("");
    setPlanText("");
    try {
      const text = await generateText(
        `Create a realistic daily study plan for: ${goal}. Date range: ${startDate} to ${endDate}. Daily study time: ${dailyTime} hours. Subjects: ${subjects.join(", ") || "General study"}. Format the result with a short summary and one bullet for each day.`,
        "You are a practical academic study planner. Use concise, actionable language.",
      );
      const start = new Date(`${startDate}T00:00:00`);
      const end = new Date(`${endDate}T00:00:00`);
      const subjectNames = subjects.length ? subjects : ["General study"];
      const sessions: StudyPlanDocument["sessions"] = [];
      for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
        sessions.push({
          date: dateKey(date),
          subject: subjectNames[sessions.length % subjectNames.length],
          activity: goal.trim(),
          durationMinutes: Number(dailyTime) * 60,
        });
      }
      const saved = await apiRequest<StudyPlanDocument>("/study-plans/generate", {
        method: "POST",
        body: JSON.stringify({
          title: goal.trim(),
          startDate: new Date(`${startDate}T00:00:00`).toISOString(),
          endDate: new Date(`${endDate}T00:00:00`).toISOString(),
          sessions,
          summary: formatStudyGuide(text),
        }),
      });
      setCurrentPlan(saved);
      setPlanText(saved.summary ?? "");
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not generate and save this study plan."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Shell title="AI Planner">
      <section className="feature-heading">
        <div><p className="eyebrow">PERSONALIZED WITH AI</p><h2>AI Study Planner</h2><p className="muted">Turn your deadlines into a realistic study plan.</p></div>
      </section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="planner-layout">
        <article className="panel planner-form">
          <div className="planner-icon"><Sparkles size={22} /></div>
          <h3>Build a new plan</h3>
          <label>What are you preparing for?<input value={goal} onChange={(event) => setGoal(event.target.value)} /></label>
          <div className="form-grid"><label>Start date<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>End date<input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label></div>
          <label>Daily study time<select value={dailyTime} onChange={(event) => setDailyTime(event.target.value)}><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option></select></label>
          <label>Study subjects
            <div className="subject-options">{subjectOptions.map((subject) => <button type="button" key={subject.id} className={subjects.includes(subject.name) ? "selected" : ""} onClick={() => toggleSubject(subject.name)}>{subject.name}</button>)}</div>
          </label>
          {subjectOptions.length === 0 && <p className="muted">No saved subjects yet. The plan will use general study time.</p>}
          <button className="primary-button modal-action" onClick={() => void generatePlan()} disabled={loading || !goal.trim() || endDate < startDate}><Sparkles size={16} /> {loading ? "Generating and saving..." : "Generate study plan"}</button>
        </article>
        <article className="panel planner-preview">
          <div className="panel-heading"><div><p className="section-kicker">{currentPlan ? `SAVED PLAN · ${currentPlan.startDate.slice(0, 10)}` : "SAVED PLANS"}</p><h3>{currentPlan?.title ?? "No study plan yet"}</h3></div>{currentPlan && <span className="range-button">{currentPlan.sessions.length} days</span>}</div>
          {loadingSavedData && <p className="subject-empty" role="status">Loading saved plans...</p>}
          {planText && <div className="gemini-result">{planText}</div>}
          <div className="plan-table-scroll">
            <table className="plan-table" aria-label="Demo study plan">
              <thead><tr><th scope="col">Day</th><th scope="col">Subject</th><th scope="col">Activity</th><th scope="col">Duration</th></tr></thead>
              <tbody>
                {(currentPlan?.sessions ?? []).map((item, index) => (
                  <tr key={`${currentPlan?._id}-${index}`}>
                    <td>{item.date ? new Date(`${item.date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "—"}</td>
                    <td><strong>{item.subject ?? "General study"}</strong></td>
                    <td>{item.activity ?? currentPlan?.title}</td>
                    <td>{item.durationMinutes ?? 0} min</td>
                  </tr>
                ))}
              </tbody>
              {currentPlan && <tfoot><tr><th scope="row" colSpan={3}>Planned total</th><td>{plannedMinutes} min</td></tr></tfoot>}
            </table>
          </div>
        </article>
      </section>
    </Shell>
  );
}

function SubjectsPage() {
  const [subjects, setSubjects] = useState<SubjectCard[]>([]);
  const [subjectsLoading, setSubjectsLoading] = useState(true);
  const [subjectsError, setSubjectsError] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedPdfUrl, setSelectedPdfUrl] = useState<string | null>(null);
  const [rewritingNote, setRewritingNote] = useState(false);
  const [rewriteError, setRewriteError] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [term, setTerm] = useState("");
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectSaveError, setSubjectSaveError] = useState("");
  const savingSubjectRef = useRef(false);
  const sessionUserId = readSession()?.user.id ?? "";
  const subjectTasks = tasks.filter((task) => task.subject.toLowerCase() === selectedSubject?.toLowerCase());
  const subjectNotes = notes.filter((note) => note.subject.toLowerCase() === selectedSubject?.toLowerCase());
  const selectedNote = notes.find((note) => note.id === selectedNoteId) ?? null;

  useEffect(() => {
    let active = true;
    setSubjects([]);
    setSubjectsError("");
    if (!sessionUserId) {
      setSubjectsLoading(false);
      return () => {
        active = false;
      };
    }

    setSubjectsLoading(true);
    void Promise.all([
      apiRequest<{ data: SubjectDocument[] }>("/subjects?limit=100"),
      apiRequest<{ data: NoteDocument[] }>("/notes?limit=100"),
      apiRequest<{ data: TaskDocument[] }>("/tasks?limit=100"),
    ])
      .then(([result, noteResult, taskResult]) => {
        if (!Array.isArray(result.data) || !Array.isArray(noteResult.data) || !Array.isArray(taskResult.data)) {
          throw new Error("The server returned invalid subject, note, or task data.");
        }
        if (active) {
          const loadedSubjects = result.data.map(toSubjectCard);
          const loadedIds = new Set(loadedSubjects.map((subject) => subject.id));
          setSubjects((current) => [...loadedSubjects, ...current.filter((subject) => !loadedIds.has(subject.id))]);
          setNotes(noteResult.data.map((note) => toNoteRecord(note, loadedSubjects)));
          setTasks(taskResult.data.map((task) => toTaskRecord(task, loadedSubjects)));
        }
      })
      .catch((error: unknown) => {
        if (active) setSubjectsError(getSubjectRequestError(error, "Could not load your subjects."));
      })
      .finally(() => {
        if (active) setSubjectsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [sessionUserId]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setSelectedPdfUrl(null);
    if (selectedNote?.pdfId) {
      void apiRequestBlob(`/notes/${selectedNote.id}/file`).then((file) => {
        if (file && active) {
          objectUrl = URL.createObjectURL(file);
          setSelectedPdfUrl(objectUrl);
        }
      }).catch((error: unknown) => console.error("Could not load subject note PDF", error));
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedNote?.pdfId]);

  async function addSubject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const subjectName = name.trim();
    if (!subjectName || savingSubjectRef.current) return;
    if (subjects.some((subject) => subject.name.trim().toLowerCase() === subjectName.toLowerCase())) {
      setSubjectSaveError("A subject with this name already exists.");
      return;
    }

    savingSubjectRef.current = true;
    setSavingSubject(true);
    setSubjectSaveError("");
    try {
      const savedSubject = await apiRequest<SubjectDocument>("/subjects", {
        method: "POST",
        body: JSON.stringify({
          name: subjectName,
          color: "#7770d7",
          ...(term.trim() ? { term: term.trim() } : {}),
        }),
      });
      const subject = toSubjectCard(savedSubject);
      setSubjects((current) => current.some((item) => item.id === subject.id) ? current : [subject, ...current]);
      setSubjectsError("");
      setName("");
      setTerm("");
      setShowAdd(false);
    } catch (error) {
      setSubjectSaveError(error instanceof ApiError && error.code === "DUPLICATE_RECORD"
        ? "A subject with this name already exists."
        : error instanceof Error ? error.message : "Could not save your subject. Please try again.");
    } finally {
      savingSubjectRef.current = false;
      setSavingSubject(false);
    }
  }

  async function toggleTask(id: Task["id"]) {
    const task = tasks.find((item) => String(item.id) === String(id));
    if (!task) return;
    setSubjectsError("");
    try {
      const updated = await apiRequest<TaskDocument>(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: task.done ? "todo" : "done" }),
      });
      const mapped = toTaskRecord(updated, subjects);
      setTasks((current) => current.map((item) => String(item.id) === String(id) ? mapped : item));
    } catch (error) {
      setSubjectsError(getSubjectRequestError(error, "Could not update this task."));
    }
  }

  async function rewriteSelectedNote() {
    if (!selectedNote) return;
    setRewritingNote(true);
    setRewriteError("");
    try {
      if (selectedNote.pdfId) {
        const result = await requestNoteStudyGuide(selectedNote.id, Boolean(selectedNote.summary));
        const updatedNote = toNoteRecord(result.note, subjects);
        setNotes((current) => current.map((note) => note.id === selectedNote.id ? updatedNote : note));
        return;
      }
      const summary = await generateText(
        studyGuidePrompt(selectedNote),
        "Write like a helpful teacher, not a chatbot. Keep it concise, clear, and natural.",
      );
      await apiRequest<NoteDocument>(`/notes/${selectedNote.id}`, {
        method: "PATCH",
        body: JSON.stringify({ summary, processingStatus: "ready" }),
      });
      const updatedNote = { ...selectedNote, summary, updatedAt: `Updated ${new Date().toLocaleDateString()}` };
      const updatedNotes = notes.map((note) => note.id === selectedNote.id ? updatedNote : note);
      setNotes(updatedNotes);
    } catch (error) {
      setRewriteError(error instanceof Error ? error.message : "Could not rewrite this note.");
    } finally {
      setRewritingNote(false);
    }
  }

  return (
    <Shell title="Subjects">
      <section className="feature-heading"><div><p className="eyebrow">MY COURSES</p><h2>Subjects</h2><p className="muted">Organize courses, resources, and learning progress.</p></div><button className="primary-button" onClick={() => { setSubjectSaveError(""); setShowAdd(true); }}><Plus size={16} /> Add subject</button></section>
      <section className="subject-grid">
        {subjectsLoading ? <p className="subject-empty" role="status">Loading your subjects...</p>
          : subjectsError ? <p className="subject-form-error" role="alert">{subjectsError}</p>
            : subjects.length === 0 ? <p className="subject-empty">No subjects saved yet. Add one to get started.</p>
              : subjects.map((subject) => (
          <button type="button" className="panel subject-card subject-card-button" key={subject.id} onClick={() => setSelectedSubject(subject.name)} aria-label={`Open ${subject.name} tasks and notes`}>
            <div className="subject-banner" style={{ background: `${subject.color}18` }}><div style={{ background: subject.color }}><BookOpen size={21} /></div><ChevronRight size={17} /></div>
            <div className="subject-body"><h3>{subject.name}</h3><p>{subject.topic}</p><div className="subject-progress"><div><span style={{ width: subject.progress, background: subject.color }} /></div><strong>{subject.progress}</strong></div><small>{subject.resources}</small></div>
          </button>
        ))}
      </section>
      {selectedSubject && (
        <div className="modal-backdrop" onMouseDown={() => setSelectedSubject(null)}>
          <article className="subject-detail-modal" role="dialog" aria-modal="true" aria-labelledby="subject-detail-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedSubject(null)} aria-label="Close subject details"><X size={18} /></button>
            <div className="subject-detail-heading"><p className="eyebrow">SUBJECT WORKSPACE</p><h2 id="subject-detail-title">{selectedSubject}</h2></div>
            <section className="subject-detail-section">
              <div className="panel-heading"><div><p className="section-kicker">TASKS</p><h3>Tasks for {selectedSubject}</h3></div><span className="subject-count">{subjectTasks.length}</span></div>
              {subjectsError && <p className="subject-form-error" role="alert">{subjectsError}</p>}
              {subjectTasks.length ? subjectTasks.map((task) => (
                <div className={`subject-task-row${task.done ? " done" : ""}`} key={task.id}>
                  <button className="task-check" onClick={() => toggleTask(task.id)} aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}>{task.done && <Check size={13} />}</button>
                  <div className="task-copy"><strong>{task.title}</strong><span>Due {task.dueDate}{task.dueTime ? ` · ${task.dueTime}` : ""}</span></div>
                </div>
              )) : <p className="subject-empty">No tasks for this subject yet.</p>}
            </section>
            <section className="subject-detail-section">
              <div className="panel-heading"><div><p className="section-kicker">NOTES & PDFs</p><h3>Study materials</h3></div><span className="subject-count">{subjectNotes.length}</span></div>
              {subjectNotes.length ? (
                <div className="subject-note-list">
                  {subjectNotes.map((note) => (
                    <button type="button" className="subject-note-item" key={note.id} onClick={() => setSelectedNoteId(note.id)} aria-label={`Open note ${note.title}`}>
                      {note.pdfId ? <PdfThumbnail pdfId={note.pdfId} /> : <div className="subject-text-note"><BookOpen size={20} /><span>{note.content}</span></div>}
                      <div><strong>{note.title}</strong><span>{note.fileName ? "Summary only · PDF not included" : note.pdfId ? "PDF document" : "Text note"} · {note.updatedAt}</span></div>
                    </button>
                  ))}
                </div>
              ) : <p className="subject-empty">No notes or PDFs for this subject yet.</p>}
            </section>
          </article>
        </div>
      )}
      {selectedNote && (
        <div className="modal-backdrop subject-note-backdrop" onMouseDown={() => setSelectedNoteId(null)}>
          <article className="note-detail-modal" role="dialog" aria-modal="true" aria-labelledby="subject-note-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedNoteId(null)} aria-label="Close note"><X size={18} /></button>
            <div className="note-detail-heading"><span>{selectedNote.subject}</span><h2 id="subject-note-title">{selectedNote.title}</h2><p>{selectedNote.updatedAt}</p></div>
            {selectedPdfUrl && <iframe className="pdf-preview" title={`${selectedNote.title} PDF, first page`} src={`${selectedPdfUrl}#page=1&toolbar=0&navpanes=0`} />}
            <section className="note-original"><h3>Note content</h3><p>{selectedNote.pdfId ? "Uploaded PDF. Preview shows page 1 above." : selectedNote.content}</p></section>
            <section className="note-summary-content"><div className="panel-heading"><h3>Plain-language study guide</h3><button className="secondary-button" onClick={() => void rewriteSelectedNote()} disabled={rewritingNote}>{rewritingNote ? "Rewriting..." : "Rewrite simply"}</button></div>{rewriteError && <p className="note-error">{rewriteError}</p>}<p>{selectedNote.summary ? formatStudyGuide(selectedNote.summary) : "No study guide has been created for this note yet."}</p></section>
          </article>
        </div>
      )}
      {showAdd && (
        <div className="modal-backdrop" onMouseDown={() => { if (!savingSubject) setShowAdd(false); }}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAdd(false)} disabled={savingSubject}><X size={18} /></button>
            <h3>Add subject</h3>
            <form onSubmit={(event) => { void addSubject(event); }}>
              <label>Subject name<input value={name} onChange={(event) => { setName(event.target.value); setSubjectSaveError(""); }} placeholder="e.g. Physics" maxLength={120} required /></label>
              <label>Term (optional)<input value={term} onChange={(event) => { setTerm(event.target.value); setSubjectSaveError(""); }} placeholder="e.g. Semester 1" maxLength={80} /></label>
              {subjectSaveError && <p className="subject-form-error" role="alert">{subjectSaveError}</p>}
              <button type="submit" className="primary-button modal-action" disabled={savingSubject || !name.trim()}>{savingSubject ? "Saving..." : "Add subject"}</button>
            </form>
          </div>
        </div>
      )}
    </Shell>
  );
}

function NotesPage() {
  const navigate = useNavigate();
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [subjects, setSubjects] = useState<SubjectCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryProgress, setSummaryProgress] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);
  const [showAddNote, setShowAddNote] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSubjectId, setNewSubjectId] = useState("");
  const [uploadSubjectId, setUploadSubjectId] = useState("");
  const [pendingUploadFile, setPendingUploadFile] = useState<File | null>(null);
  const [newContent, setNewContent] = useState("");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const selectedNote = notes.find((note) => note.id === selectedNoteId) ?? null;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    void Promise.all([
      apiRequest<{ data: NoteDocument[] }>("/notes?limit=100"),
      apiRequest<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([noteResult, subjectResult]) => {
        if (!active) return;
        const loadedSubjects = subjectResult.data.map(toSubjectCard);
        setSubjects(loadedSubjects);
        setNotes(noteResult.data.map((note) => toNoteRecord(note, loadedSubjects)));
      })
      .catch((error: unknown) => {
        if (active) setLoadError(getSubjectRequestError(error, "Could not load your notes."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function deleteNote() {
    const note = notes.find((item) => item.id === deleteTargetId);
    if (!note) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await apiRequest<void>(`/notes/${note.id}`, { method: "DELETE" });
      setNotes((current) => current.filter((item) => item.id !== note.id));
      if (selectedNoteId === note.id) setSelectedNoteId(null);
      setDeleteTargetId(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete the note.");
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (selectedNote?.pdfId) {
      void apiRequestBlob(`/notes/${selectedNote.id}/file`).then((file) => {
        if (file && active) {
          objectUrl = URL.createObjectURL(file);
          setPdfUrl(objectUrl);
        }
      }).catch((error: unknown) => {
        if (active) setPdfUrl(null);
        console.error("Could not load note PDF preview", error);
      });
    } else {
      setPdfUrl(null);
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedNote?.pdfId]);

  async function summarizeNote(note: NoteRecord, regenerate = false) {
    setSummaryLoading(true);
    setSummaryError("");
    setSummaryProgress(
      note.pdfId
        ? "Extracting PDF text and generating AI study guide..."
        : "Generating study guide...",
    );
    try {
      if (note.pdfId) {
        const result = await requestNoteStudyGuide(note.id, regenerate);
        const updated = toNoteRecord(result.note, subjects);
        setNotes((current) => current.map((item) => item.id === note.id ? updated : item));
        return;
      }
      const text = await generateText(
        studyGuidePrompt(note),
        "Write like a helpful teacher, not a chatbot. Keep it concise, clear, and natural.",
      );
      await apiRequest<NoteDocument>(`/notes/${note.id}`, {
        method: "PATCH",
        body: JSON.stringify({ summary: text, processingStatus: "ready" }),
      });
      const updated = { ...note, summary: text, processingStatus: "ready" as const, updatedAt: `Updated ${new Date().toLocaleDateString()}` };
      setNotes((current) => current.map((item) => item.id === note.id ? updated : item));
    } catch (error) {
      setSummaryError(error instanceof Error ? error.message : "The note could not be summarized.");
    } finally {
      setSummaryLoading(false);
      setSummaryProgress("");
    }
  }

  async function copyStudyGuide(note: NoteRecord) {
    if (!note.summary) return;
    try {
      await navigator.clipboard.writeText(formatStudyGuide(note.summary));
      setCopiedNoteId(note.id);
      setTimeout(() => {
        setCopiedNoteId((current) => current === note.id ? null : current);
      }, 2000);
    } catch {
      setSummaryError("Could not copy notes to clipboard.");
    }
  }

  async function openNote(note: NoteRecord) {
    setSelectedNoteId(note.id);
    setSummaryError("");
    setCopiedNoteId(null);
    if (!note.pdfId && !note.summary) await summarizeNote(note);
  }

  function preparePdfUpload(file?: File) {
    if (!file) return;
    if (file.type !== "application/pdf") {
      setActionError("Please choose a PDF file.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setActionError("PDFs must be 4 MB or smaller.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    if (subjects.length === 0) {
      setActionError("Create a subject before uploading a PDF note.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setActionError("");
    setUploadSubjectId("");
    setPendingUploadFile(file);
  }

  async function uploadNote(file: File, subjectId: string) {
    if (!subjectId || uploading) return;
    setUploading(true);
    setSummaryError("");
    setActionError("");
    let noteSaved = false;
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("subjectId", subjectId);
      const saved = await apiRequest<NoteDocument>("/notes/upload", { method: "POST", body });
      noteSaved = true;
      const note = toNoteRecord(saved, subjects);
      setNotes((current) => [note, ...current]);
      setSelectedNoteId(note.id);
      setPendingUploadFile(null);
      setUploadSubjectId("");
      setSummaryError(saved.extractionError ?? "");
    } catch (error) {
      const message = getSubjectRequestError(error, "Could not upload this note.");
      if (noteSaved) setSummaryError(message);
      else setActionError(message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function confirmPdfUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingUploadFile && uploadSubjectId) {
      void uploadNote(pendingUploadFile, uploadSubjectId);
    }
  }

  function cancelPdfUpload() {
    setPendingUploadFile(null);
    setUploadSubjectId("");
    setActionError("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function addTextNote() {
    if (!newTitle.trim() || !newContent.trim() || savingNote) return;
    setSavingNote(true);
    setSummaryError("");
    try {
      const saved = await apiRequest<NoteDocument>("/notes", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          content: newContent.trim(),
          ...(newSubjectId ? { subjectId: newSubjectId } : {}),
        }),
      });
      const note = toNoteRecord(saved, subjects);
      setNotes((current) => [note, ...current]);
      setNewTitle("");
      setNewContent("");
      setShowAddNote(false);
      setActionError("");
      await openNote(note);
    } catch (error) {
      setActionError(getSubjectRequestError(error, "Could not save your note."));
    } finally {
      setSavingNote(false);
    }
  }

  const filteredNotes = notes.filter((note) => `${note.title} ${note.subject}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <Shell title="Notes">
      <section className="feature-heading"><div><p className="eyebrow">KNOWLEDGE LIBRARY</p><h2>Notes</h2><p className="muted">Your notes and attached PDFs are saved to your account and subject.</p></div><div className="note-actions"><button className="secondary-button" onClick={() => setShowAddNote(true)}><Plus size={16} /> Add note</button><button className="primary-button" onClick={() => fileRef.current?.click()} disabled={uploading}><Plus size={16} /> {uploading ? "Uploading..." : "Upload PDF"}</button></div></section>
      <input ref={fileRef} type="file" accept="application/pdf" hidden onChange={(event) => preparePdfUpload(event.target.files?.[0])} />
      {loadError && <p className="subject-form-error" role="alert">{loadError}</p>}
      {actionError && <p className="subject-form-error" role="alert">{actionError}</p>}
      <section className="feature-toolbar"><div className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search notes" /></div><span className="muted">{notes.length} saved notes</span></section>
      <section className="notes-grid">
        {loading ? <p className="subject-empty" role="status">Loading notes...</p>
          : filteredNotes.length === 0 ? <p className="subject-empty">{loadError ? "Notes could not be loaded." : "No saved notes yet. Add a note or upload a PDF."}</p>
          : filteredNotes.map((note) => (
          <article className="panel note-card-container" key={note.id}>
            <button className="note-card" onClick={() => void openNote(note)}>
              {note.pdfId ? <PdfThumbnail pdfId={note.pdfId} /> : <div className="note-preview"><BookOpen size={25} /><div><i /><i /><i /><i /></div></div>}
              <div className="note-body"><span>{note.subject}</span><h3>{note.title}</h3><p>{note.updatedAt}</p><small>{note.fileName ? `Summary only · PDF not included (${note.fileName})` : note.summary ? "Open note and summary" : "Open to create study summary"}</small></div>
            </button>
            <button className="note-delete-button" aria-label={`Delete ${note.title}`} title="Delete note" onClick={() => { setDeleteError(""); setDeleteTargetId(note.id); }}><Trash2 size={16} /></button>
          </article>
        ))}
      </section>
      {selectedNote && (
        <div className="modal-backdrop" onMouseDown={() => setSelectedNoteId(null)}>
          <article className="note-detail-modal" role="dialog" aria-modal="true" aria-labelledby="note-detail-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedNoteId(null)} aria-label="Close note"><X size={18} /></button>
            <div className="note-detail-heading"><span>{selectedNote.subject}{selectedNote.pageCount ? ` · ${selectedNote.pageCount} page${selectedNote.pageCount === 1 ? "" : "s"}` : ""}</span><h2 id="note-detail-title">{selectedNote.title}</h2><p>{selectedNote.updatedAt}</p></div>
            {pdfUrl && <iframe className="pdf-preview" title={`${selectedNote.title} PDF preview`} src={`${pdfUrl}#page=1&toolbar=1&navpanes=0`} />}
            <section className="note-original">
              <h3>{selectedNote.pdfId ? "Extracted PDF text" : "Note content"}</h3>
              <p>
                {selectedNote.pdfId
                  ? (selectedNote.content
                    ? `${selectedNote.content.slice(0, 1200)}${selectedNote.content.length > 1200 ? "\n\n... (truncated preview; full extracted text is used for the study guide)" : ""}`
                    : (selectedNote.extractionError || "Uploaded PDF. Click \"Generate Study Guide\" below to extract text and create your study guide."))
                  : selectedNote.content}
              </p>
            </section>
            <section className="note-summary-content">
              <div className="panel-heading">
                <h3>Study guide</h3>
                <div className="study-guide-actions">
                  {selectedNote.summary && (
                    <>
                      <button type="button" className="secondary-button" onClick={() => void copyStudyGuide(selectedNote)} disabled={summaryLoading}>
                        <Copy size={15} /> {copiedNoteId === selectedNote.id ? "Copied!" : "Copy Notes"}
                      </button>
                      <button type="button" className="secondary-button" onClick={() => downloadStudyGuideFile(selectedNote)} disabled={summaryLoading}>
                        <Download size={15} /> Download Study Guide
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={selectedNote.summary ? "secondary-button" : "primary-button"}
                    onClick={() => void summarizeNote(selectedNote, Boolean(selectedNote.summary))}
                    disabled={summaryLoading}
                  >
                    <Sparkles size={15} /> {summaryLoading
                      ? "Generating..."
                      : selectedNote.summary
                        ? "Regenerate"
                        : "Generate Study Guide"}
                  </button>
                </div>
              </div>
              {summaryLoading && (
                <p className="study-guide-progress" role="status">
                  {summaryProgress || "Generating study guide..."}
                </p>
              )}
              {summaryError && <p className="note-error" role="alert">{summaryError}</p>}
              {selectedNote.summary
                ? <p>{formatStudyGuide(selectedNote.summary)}</p>
                : !summaryLoading && <p>Click "Generate Study Guide" to create a structured AI study guide from this {selectedNote.pdfId ? "PDF" : "note"}.</p>}
            </section>
          </article>
        </div>
      )}
      {showAddNote && (
        <div className="modal-backdrop" onMouseDown={() => setShowAddNote(false)}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowAddNote(false)} aria-label="Close"><X size={18} /></button>
            <h3>Add a note</h3>
            <label>Note name<input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="e.g. Photosynthesis" /></label>
            <label>Subject<select value={newSubjectId} onChange={(event) => setNewSubjectId(event.target.value)}><option value="">General</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
            <label>Content<textarea value={newContent} onChange={(event) => setNewContent(event.target.value)} rows={7} placeholder="Write or paste your notes here." /></label>
            {summaryError && <p className="note-error" role="alert">{summaryError}</p>}
            <button className="primary-button modal-action" onClick={() => void addTextNote()} disabled={savingNote || !newTitle.trim() || !newContent.trim()}>{savingNote ? "Saving..." : "Save note"}</button>
          </div>
        </div>
      )}
      {pendingUploadFile && (
        <div className="modal-backdrop" onMouseDown={() => { if (!uploading) cancelPdfUpload(); }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="pdf-upload-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={cancelPdfUpload} aria-label="Cancel PDF upload" disabled={uploading}><X size={18} /></button>
            <h3 id="pdf-upload-title">Choose a subject</h3>
            <p className="muted">Select where “{pendingUploadFile.name}” should appear. It will be saved in that subject’s workspace.</p>
            {subjects.length === 0 ? (
              <>
                <p className="subject-empty">You need to create a subject before uploading this PDF.</p>
                <button className="secondary-button modal-action" onClick={() => { cancelPdfUpload(); navigate("/subjects"); }}>Go to Subjects</button>
              </>
            ) : (
              <form onSubmit={confirmPdfUpload}>
                <label>Subject<select value={uploadSubjectId} onChange={(event) => setUploadSubjectId(event.target.value)} required>
                  <option value="">Select a subject</option>
                  {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                </select></label>
                {actionError && <p className="subject-form-error" role="alert">{actionError}</p>}
                <button type="submit" className="primary-button modal-action" disabled={uploading || !uploadSubjectId}>{uploading ? "Uploading..." : "Upload to subject"}</button>
              </form>
            )}
          </div>
        </div>
      )}
      {deleteTargetId && (
        <div className="modal-backdrop note-delete-backdrop" onMouseDown={() => !deleting && setDeleteTargetId(null)}>
          <div className="modal note-delete-modal" role="dialog" aria-modal="true" aria-labelledby="delete-note-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setDeleteTargetId(null)} aria-label="Cancel delete" disabled={deleting}><X size={18} /></button>
            <div className="delete-note-icon"><Trash2 size={20} /></div>
            <h3 id="delete-note-title">Delete this note?</h3>
            <p><strong>{notes.find((note) => note.id === deleteTargetId)?.title}</strong> and its attached PDF will be permanently removed from your account.</p>
            {deleteError && <p className="note-error" role="alert">{deleteError}</p>}
            <div className="note-delete-actions"><button className="secondary-button" onClick={() => setDeleteTargetId(null)} disabled={deleting}>Cancel</button><button className="danger-button" onClick={() => void deleteNote()} disabled={deleting}>{deleting ? "Deleting..." : "Delete note"}</button></div>
          </div>
        </div>
      )}
    </Shell>
  );
}

function PdfThumbnail({ pdfId }: { pdfId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    void apiRequestBlob(`/notes/${pdfId}/file`).then((file) => {
      if (file && active) {
        objectUrl = URL.createObjectURL(file);
        setUrl(objectUrl);
      }
    }).catch((error: unknown) => console.error("Could not load PDF thumbnail", error));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pdfId]);

  return url
    ? <iframe className="pdf-thumbnail-frame" title="PDF first page preview" src={`${url}#page=1&toolbar=0&navpanes=0`} tabIndex={-1} />
    : <div className="note-preview"><BookOpen size={25} /><span>PDF preview</span></div>;
}

function AnalyticsPage() {
  const [range, setRange] = useState("Last 30 days");
  const ranges = ["Last 7 days", "Last 30 days", "Last 90 days"];
  const [report, setReport] = useState<AnalyticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const days = Number(range.match(/\d+/)?.[0] ?? 30);
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - days + 1);
    setReport(null);
    setLoading(true);
    setError("");
    void apiRequest<AnalyticsReport>(`/analytics/productivity?start=${encodeURIComponent(start.toISOString())}`)
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load analytics."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range]);

  const analyticsData = report?.activity.map((day) => ({
    day: new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    hours: Math.round(day.minutes / 6) / 10,
  })) ?? [];
  const formatMinutes = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  const activityTickInterval = Math.max(0, Math.ceil(analyticsData.length / 8) - 1);

  return (
    <Shell title="Analytics">
      <section className="feature-heading"><div><p className="eyebrow">PERFORMANCE</p><h2>Analytics</h2><p className="muted">Based on your saved tasks, study sessions, and quiz attempts.</p></div><button className="secondary-button" onClick={() => setRange((current) => ranges[(ranges.indexOf(current) + 1) % ranges.length])}>{range} <ChevronDown size={14} /></button></section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      {loading && !report && <p className="subject-empty" role="status">Loading your saved analytics...</p>}
      {!loading && !report && !error && <p className="subject-empty">No analytics data is available yet.</p>}
      {report && (
        <>
          <section className="stats-grid">
            <article className="stat-card lavender"><div className="stat-icon"><Clock3 size={20} /></div><div><span>Study time</span><strong>{formatMinutes(report.summary.studyMinutes)}</strong><small>{report.summary.completedSessions} sessions · {range}</small></div></article>
            <article className="stat-card peach"><div className="stat-icon"><Check size={20} /></div><div><span>Tasks completed</span><strong>{report.summary.completedTasks}/{report.summary.totalTasks}</strong><small>All-time completion: {report.summary.taskCompletionPercent}%</small></div></article>
            <article className="stat-card mint"><div className="stat-icon"><Target size={20} /></div><div><span>Average quiz score</span><strong>{report.summary.averageQuizScore === null ? "—" : `${report.summary.averageQuizScore}%`}</strong><small>{report.summary.quizAttempts ? `${report.summary.quizAttempts} attempts · ${range}` : "No quiz attempts in this range"}</small></div></article>
          </section>
          <section className="analytics-grid">
            <article className="panel chart-panel"><div className="panel-heading"><div><p className="section-kicker">PRODUCTIVITY · {range.toUpperCase()}</p><h3>Study time</h3></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={analyticsData}><defs><linearGradient id="analytics" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#7068dc" stopOpacity={0.28}/><stop offset="100%" stopColor="#7068dc" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#eef0f5" vertical={false}/><XAxis dataKey="day" interval={activityTickInterval} minTickGap={20} axisLine={false} tickLine={false}/><YAxis axisLine={false} tickLine={false}/><Tooltip/><Area type="monotone" dataKey="hours" stroke="#7068dc" strokeWidth={2.5} fill="url(#analytics)"/></AreaChart></ResponsiveContainer></div></article>
            <article className="panel subject-breakdown"><div className="panel-heading"><div><p className="section-kicker">BY SUBJECT</p><h3>Task progress</h3></div></div>
              {report.subjects.length === 0 ? <p className="subject-empty">No subjects saved yet.</p> : report.subjects.map((subject) => (
                <div className="breakdown-row" key={subject.id} title={`${subject.studyMinutes} study minutes`}>
                  <span>{subject.name}</span>
                  <div><i style={{ width: `${subject.taskCompletionPercent}%`, background: subject.color }} /></div>
                  <strong>{subject.tasksCompleted}/{subject.tasksTotal}</strong>
                </div>
              ))}
            </article>
          </section>
        </>
      )}
    </Shell>
  );
}

function ProfilePage() {
  const [activeTab, setActiveTab] = useState<"Profile" | "Notifications" | "Preferences">("Profile");
  const [notifications, setNotifications] = useState({
    taskReminders: true,
    studyPlanUpdates: true,
    weeklyProgress: false,
  });
  const [preferences, setPreferences] = useState({
    dailyGoal: "1",
    timezone: readSession()?.user.timezone ?? "UTC",
    weekStartsOn: "Monday",
  });
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const session = readSession();
  const userName = session?.user.name ?? "Student";
  const initials = userName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

  useEffect(() => {
    let active = true;
    void apiRequest<ProfileDocument>("/profile")
      .then((profile) => {
        if (!active) return;
        setNotifications(profile.notificationPreferences);
        setPreferences({
          dailyGoal: String(profile.dailyStudyGoalHours),
          timezone: profile.timezone,
          weekStartsOn: profile.weekStartsOn,
        });
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load your saved profile settings."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveSettings() {
    if (activeTab === "Profile" || saving) return;
    setSaving(true);
    setSaved(false);
    setError("");
    const body = activeTab === "Notifications"
      ? { notificationPreferences: notifications }
      : {
          dailyStudyGoalHours: Number(preferences.dailyGoal),
          timezone: preferences.timezone,
          weekStartsOn: preferences.weekStartsOn,
        };
    try {
      await apiRequest<ProfileDocument>("/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setSaved(true);
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not save your settings."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Shell title="Profile & Settings">
      <section className="feature-heading"><div><p className="eyebrow">ACCOUNT</p><h2>Profile & Settings</h2><p className="muted">Manage your personal information and preferences.</p></div></section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="settings-layout">
        <aside className="panel settings-nav">
          {[["Profile", UserRound], ["Notifications", Bell], ["Preferences", Settings]].map(([label, Icon]) => {
            const TabIcon = Icon as typeof UserRound;
            return <button key={String(label)} className={activeTab === label ? "active" : ""} onClick={() => { setActiveTab(label as typeof activeTab); setSaved(false); }}><TabIcon size={16} /> {String(label)}</button>;
          })}
        </aside>
        {activeTab === "Profile" && (
          <article className="panel profile-form settings-panel">
            <div className="settings-panel-heading"><div><p className="section-kicker">ACCOUNT DETAILS</p><h3>Your profile</h3></div><div className="avatar large">{initials}</div></div>
            <div className="profile-detail-list">
              <div><span>Full name</span><strong>{userName}</strong></div>
              <div><span>Email address</span><strong>{session?.user.email ?? "Not available"}</strong></div>
              <div><span>Account type</span><strong>{session?.user.role === "admin" ? "Administrator" : "Student"}</strong></div>
              <div><span>Account ID</span><code>{session?.user.id ?? "Not signed in"}</code></div>
            </div>
          </article>
        )}
        {activeTab === "Notifications" && (
          <article className="panel profile-form settings-panel">
            {loading ? <p className="subject-empty" role="status">Loading notification settings...</p> : <>
            <div className="settings-panel-heading"><div><p className="section-kicker">STAY INFORMED</p><h3>Notification settings</h3><p className="muted">Choose which updates you want to see in Yukgen.</p></div><Bell size={20} /></div>
            <div className="setting-options">
              {([
                ["taskReminders", "Task reminders", "Get a reminder when a task deadline is coming up."],
                ["studyPlanUpdates", "Study plan updates", "See updates when a study plan is created or changed."],
                ["weeklyProgress", "Weekly progress", "Receive a weekly summary of your study activity."],
              ] as const).map(([key, title, description]) => (
                <label className="setting-toggle-row" key={key}>
                  <span><strong>{title}</strong><small>{description}</small></span>
                  <input type="checkbox" checked={notifications[key]} onChange={(event) => { setNotifications((current) => ({ ...current, [key]: event.target.checked })); setSaved(false); }} />
                </label>
              ))}
            </div>
            <button className="primary-button settings-save-button" onClick={() => void saveSettings()} disabled={saving}>{saving ? "Saving..." : "Save notification settings"}</button>
            {saved && <p className="save-confirmation" role="status">Notification settings saved.</p>}
            </>}
          </article>
        )}
        {activeTab === "Preferences" && (
          <article className="panel profile-form settings-panel">
            {loading ? <p className="subject-empty" role="status">Loading study preferences...</p> : <>
            <div className="settings-panel-heading"><div><p className="section-kicker">YOUR WORKSPACE</p><h3>Study preferences</h3><p className="muted">Set defaults for your weekly study routine.</p></div><Settings size={20} /></div>
            <div className="settings-preference-grid">
              <label>Daily study goal<select value={preferences.dailyGoal} onChange={(event) => { setPreferences((current) => ({ ...current, dailyGoal: event.target.value })); setSaved(false); }}><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option></select></label>
              <label>Time zone<select value={preferences.timezone} onChange={(event) => { setPreferences((current) => ({ ...current, timezone: event.target.value })); setSaved(false); }}><option>UTC</option><option>Asia/Kolkata</option><option>America/New_York</option><option>Europe/London</option></select></label>
              <label>Week starts on<select value={preferences.weekStartsOn} onChange={(event) => { setPreferences((current) => ({ ...current, weekStartsOn: event.target.value })); setSaved(false); }}><option>Monday</option><option>Sunday</option></select></label>
            </div>
            <button className="primary-button settings-save-button" onClick={() => void saveSettings()} disabled={saving}>{saving ? "Saving..." : "Save preferences"}</button>
            {saved && <p className="save-confirmation" role="status">Study preferences saved.</p>}
            </>}
          </article>
        )}
      </section>
    </Shell>
  );
}

function HelpPage() {
  const questions = ["How do I create a study plan?", "How are my tasks organized?", "Can I upload PDF notes?", "How do I change my daily goal?"];
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);
  const [contacted, setContacted] = useState(false);
  return (
    <Shell title="Help & Support">
      <section className="feature-heading"><div><p className="eyebrow">SUPPORT CENTER</p><h2>How can we help?</h2><p className="muted">Find answers or reach out to the Yukgen team.</p></div></section>
      <section className="help-layout"><article className="panel faq-panel"><h3>Frequently asked questions</h3>{questions.map((question) => <div className="faq-item" key={question}><button className="faq-row" onClick={() => setOpenQuestion(openQuestion === question ? null : question)}><span>{question}</span><ChevronRight size={16} /></button>{openQuestion === question && <p>This is handled from your Yukgen workspace. Open the relevant page from the left navigation to manage it.</p>}</div>)}</article><article className="panel support-card"><div className="support-icon"><CircleHelp size={24} /></div><h3>Need more help?</h3><p>{contacted ? "Support request submitted. We will reply soon." : "Our support team typically replies within one business day."}</p><button className="primary-button" onClick={() => setContacted(true)}>{contacted ? "Request sent" : "Contact support"}</button></article></section>
    </Shell>
  );
}

function SearchPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [category, setCategory] = useState("All");
  const [records, setRecords] = useState<Array<{ id: string; title: string; type: string; subject: string; to: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<{ data: TaskDocument[] }>("/tasks?limit=100"),
      apiRequest<{ data: NoteDocument[] }>("/notes?limit=100"),
      apiRequest<{ data: EventDocument[] }>("/events?limit=100"),
      apiRequest<{ data: ExamDocument[] }>("/exams?limit=100"),
      apiRequest<{ data: StudyPlanDocument[] }>("/study-plans?limit=100"),
      apiRequest<{ data: SubjectDocument[] }>("/subjects?limit=100"),
    ])
      .then(([taskResult, noteResult, eventResult, examResult, planResult, subjectResult]) => {
        if (!active) return;
        const subjectsById = new Map(subjectResult.data.map((subject) => [subject._id, subject.name]));
        setRecords([
          ...taskResult.data.map((task) => ({ id: task._id, title: task.title, type: "Task", subject: subjectsById.get(task.subjectId ?? "") ?? "General", to: "/tasks" })),
          ...noteResult.data.map((note) => ({ id: note._id, title: note.title, type: "Note", subject: subjectsById.get(note.subjectId ?? "") ?? "General", to: "/notes" })),
          ...eventResult.data.map((event) => ({ id: event._id, title: event.title, type: "Event", subject: subjectsById.get(event.subjectId ?? "") ?? "General", to: "/calendar" })),
          ...examResult.data.map((exam) => ({ id: exam._id, title: exam.title, type: "Exam", subject: subjectsById.get(exam.subjectId) ?? "General", to: "/exams" })),
          ...planResult.data.map((plan) => ({ id: plan._id, title: `Study plan · ${plan.title}`, type: "Study plan", subject: plan.sessions.map((item) => item.subject ?? "").filter(Boolean).join(", "), to: "/planner" })),
        ]);
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load saved items for search."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const results = records.filter((record) => {
    const matchesText = !normalizedQuery
      || `${record.title} ${record.type} ${record.subject}`.toLowerCase().includes(normalizedQuery);
    const matchesCategory = category === "All" || record.type === category;
    return matchesText && matchesCategory;
  });

  function updateQuery(value: string) {
    setQuery(value);
    setParams(value ? { q: value } : {});
  }

  return (
    <Shell title="Search">
      <section className="feature-heading">
        <div><p className="eyebrow">WORKSPACE SEARCH</p><h2>Search</h2><p className="muted">Find tasks, notes, study plans, and calendar events.</p></div>
      </section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="search-page-panel panel">
        <div className="search-page-input">
          <Search size={20} />
          <input
            autoFocus
            value={query}
            onChange={(event) => updateQuery(event.target.value)}
            placeholder="Search Yukgen..."
          />
          {query && <button onClick={() => updateQuery("")} aria-label="Clear search"><X size={16} /></button>}
        </div>
        <div className="search-filters">
          {["All", "Task", "Note", "Study plan", "Event", "Exam"].map((item) => (
            <button key={item} className={category === item ? "active" : ""} onClick={() => setCategory(item)}>{item}</button>
          ))}
        </div>
      </section>
      <section className="panel search-results">
        <div className="search-results-heading">
          <strong>{normalizedQuery ? `Results for "${query}"` : "Recent items"}</strong>
          <span>{results.length} found</span>
        </div>
        {loading ? <p className="subject-empty" role="status">Searching saved records...</p> : results.length === 0 ? (
          <div className="search-empty"><CircleHelp size={28} /><h3>No results found</h3><p>Try a different search term or category.</p></div>
        ) : results.map((result) => (
          <button className="search-result-row" key={`${result.type}-${result.id}`} onClick={() => navigate(result.to)}>
            <div className="search-result-icon">
              {result.type === "Task" ? <Check size={17} /> : result.type === "Note" ? <BookOpen size={17} /> : result.type === "Event" || result.type === "Exam" ? <CalendarDays size={17} /> : <Sparkles size={17} />}
            </div>
            <div><strong>{result.title}</strong><span>{result.type} · {result.subject}</span></div>
            <ChevronRight size={16} />
          </button>
        ))}
      </section>
    </Shell>
  );
}

function NotificationsPage() {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<NotificationDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void apiRequest<{ data: NotificationDocument[] }>("/notifications")
      .then((result) => {
        if (active) setNotifications(result.data);
      })
      .catch((requestError: unknown) => {
        if (active) setError(getSubjectRequestError(requestError, "Could not load notifications."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function openNotification(item: NotificationDocument) {
    if (!item.readAt) {
      try {
        const updated = await apiRequest<NotificationDocument>(`/notifications/${item._id}/read`, { method: "PATCH" });
        setNotifications((current) => current.map((notification) => notification._id === item._id ? updated : notification));
      } catch (requestError) {
        setError(getSubjectRequestError(requestError, "Could not mark this notification as read."));
        return;
      }
    }
    const title = item.title.toLowerCase();
    navigate(title.includes("exam") ? "/exams" : title.includes("plan") ? "/planner" : "/tasks");
  }

  async function markAllAsRead() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest<{ updated: number }>("/notifications/read-all", { method: "PATCH" });
      const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => item.readAt ? item : { ...item, readAt }));
    } catch (requestError) {
      setError(getSubjectRequestError(requestError, "Could not mark notifications as read."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Shell title="Notifications">
      <section className="feature-heading">
        <div><p className="eyebrow">UPDATES</p><h2>Notifications</h2><p className="muted">Stay informed about assignments and study sessions.</p></div>
        <button className="secondary-button" onClick={() => void markAllAsRead()} disabled={saving}>{saving ? "Saving..." : "Mark all as read"}</button>
      </section>
      {error && <p className="subject-form-error" role="alert">{error}</p>}
      <section className="panel notifications-page">
        {loading ? <p className="subject-empty" role="status">Loading notifications...</p>
          : notifications.length === 0 ? <p className="subject-empty">No saved notifications.</p>
            : notifications.map((item) => (
            <button className={`notification-row${item.readAt ? "" : " unread"}`} key={item._id} onClick={() => void openNotification(item)}>
              <div className="notification-icon">
                {item.title.toLowerCase().includes("task") ? <Check size={18} /> : item.title.toLowerCase().includes("exam") ? <CalendarDays size={18} /> : <Sparkles size={18} />}
              </div>
              <div className="notification-copy"><strong>{item.title}</strong><span>{item.message}</span></div>
              <time>{new Date(item.createdAt).toLocaleDateString()}</time>
              {!item.readAt && <i aria-label="Unread" />}
              <ChevronRight size={16} />
            </button>
          ))}
      </section>
    </Shell>
  );
}

function Login() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("yukgen-theme") === "dark");

  useEffect(() => {
    let active = true;
    void ensureAccessToken()
      .then(() => {
        if (active) navigate("/", { replace: true });
      })
      .catch((error: unknown) => {
        if (active && !(error instanceof ApiError && error.status === 401)) {
          setErrorMessage("Could not verify your saved session. You can still sign in below.");
        }
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("yukgen-theme", next ? "dark" : "light");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setErrorMessage("");
    try {
      let response: Response;
      try {
        response = await fetch(`${apiUrl}/auth/${mode === "signup" ? "register" : "login"}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(mode === "signup" ? { name, email, password } : { email, password }),
        });
      } catch {
        throw new Error("Cannot reach Yukgen's API. Start the API server and MongoDB, then try again.");
      }
      const result = await response.json() as {
        token?: string;
        user?: AuthUser;
        error?: { message?: string };
      };
      if (!response.ok) {
        if (mode === "login" && response.status === 401) {
          throw new Error("Email or password is incorrect. If this account came from the earlier demo login, it was saved only in this browser. Choose Create an account and register with the same email and a new password.");
        }
        throw new Error(result.error?.message ?? "Could not authenticate your account.");
      }
      if (!result.token || !result.user?.id) throw new Error("The server returned an invalid account response.");
      setAccessToken(result.token);
      const session: UserSession = { user: result.user };
      localStorage.setItem("studysync-user", JSON.stringify(session));
      navigate("/");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not authenticate your account.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-brand"><Logo /></div>
      <button className="auth-theme-toggle" type="button" onClick={toggleTheme} aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}>{darkMode ? <Sun size={19} /> : <Moon size={19} />}</button>
      <section className="auth-story">
        <div className="auth-kicker"><Sparkles size={15} /> YOUR STUDY SPACE</div>
        <h2>Make room for <span>big ideas.</span></h2>
        <p>Keep your tasks, notes, and study plans together, so you can focus on what matters next.</p>
        <div className="auth-visual" aria-hidden="true">
          <div className="auth-visual-glow" />
          <div className="auth-visual-main">
            <div className="auth-visual-icon"><BookOpen size={29} /></div>
            <strong>One step at a time</strong>
            <span>Your next great study session starts here.</span>
            <div className="auth-visual-progress"><i /></div>
          </div>
          <div className="auth-float-card auth-float-task"><span><Check size={14} /></span><div><strong>Task complete</strong><small>Chapter review</small></div></div>
          <div className="auth-float-card auth-float-plan"><span><CalendarDays size={15} /></span><div><strong>Study plan</strong><small>Ready when you are</small></div></div>
          <div className="auth-sparkle auth-sparkle-one"><Sparkles size={19} /></div>
          <div className="auth-sparkle auth-sparkle-two"><Sparkles size={13} /></div>
        </div>
      </section>
      <section className="auth-form-side">
      <form className="auth-card" onSubmit={submit}>
        <h1>{mode === "signup" ? "Create your account" : "Welcome back"}</h1>
        <p>{mode === "signup" ? "Sign up to start organizing your study journey." : "Sign in to continue your study journey."}</p>
        {mode === "signup" && <label>Full name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" maxLength={100} required /></label>}
        <label className="auth-email-label">Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="alex@example.com" autoComplete="email" required /></label>
        <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === "signup" ? "At least 10 characters" : "Enter your password"} minLength={mode === "signup" ? 10 : 1} maxLength={128} autoComplete={mode === "signup" ? "new-password" : "current-password"} required /></label>
        {errorMessage && <p className="auth-error" role="alert">{errorMessage}</p>}
        <button className="primary-button auth-submit" type="submit" disabled={loading}>{loading ? "Please wait..." : mode === "signup" ? "Create account" : "Sign in"}</button>
        <p className="auth-switch">{mode === "signup" ? "Already have an account?" : "New to Yukgen?"} <button type="button" onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setErrorMessage(""); setPassword(""); }}>{mode === "signup" ? "Sign in" : "Create an account"}</button></p>
      </form>
      </section>
    </main>
  );
}

function WelcomePage() {
  const navigate = useNavigate();
  const completedTasks = seedTasks.filter((task) => task.done).length;
  const studyMinutes = seedStudySessions.filter((session) => session.completed).reduce((total, session) => total + session.durationMinutes, 0);
  const studyHours = `${Math.floor(studyMinutes / 60)}h ${studyMinutes % 60}m`;
  const maxActivity = Math.max(1, ...chartData.map((item) => item.hours));

  return (
    <main className="welcome-page">
      <div className="welcome-brand">
        <Logo />
      </div>
      <section className="welcome-hero">
        <div className="welcome-badge"><Sparkles size={15} /> Learn smarter</div>
        <h1>Your entire study routine,<br />in one place.</h1>
        <p>
          Plan assignments, prepare for exams, organize notes, and understand
          your progress with Yukgen.
        </p>
        <div className="welcome-actions">
          <button className="primary-button" onClick={() => navigate("/login")}>Get started</button>
          <button className="welcome-secondary" onClick={() => navigate("/login")}>Sign in</button>
        </div>
      </section>
      <section className="welcome-preview" aria-label="StudySync dashboard preview">
        <div className="preview-sidebar">
          <img className="preview-logo" src="/yukgen-neon-logo.png" alt="Yukgen" />
          {[LayoutDashboard, Check, CalendarDays, Library].map((Icon, index) => (
            <div className={index === 0 ? "preview-nav active" : "preview-nav"} key={index}><Icon size={15} /></div>
          ))}
        </div>
        <div className="preview-main">
          <div className="preview-top"><span>Dashboard preview · {seedProfile.college}</span><div className="preview-avatar">DE</div></div>
          <div className="preview-content">
            <p className="preview-label">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }).toUpperCase()}</p>
            <h2>{seedSubjects.length} subjects, one study space</h2>
            <div className="preview-cards">
              <div><Clock3 size={16} /><span>Recorded study time</span><strong>{studyHours}</strong></div>
              <div><Target size={16} /><span>Tasks completed</span><strong>{completedTasks} / {seedTasks.length}</strong></div>
              <div><CalendarDays size={16} /><span>Study subjects</span><strong>{seedSubjects.length}</strong></div>
            </div>
            <div className="preview-chart">
              <span>Study activity</span>
              <div className="preview-bars">
                {chartData.map((item) => (
                  <i key={item.day} style={{ height: `${Math.max(8, item.hours / maxActivity * 100)}%` }} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

export default function App() {
  const destination = useMemo(() => readSession() ? "/" : "/login", []);
  return (
    <Routes>
      <Route path="/welcome" element={<WelcomePage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Protected><Dashboard /></Protected>} />
      <Route path="/tasks" element={<Protected><TasksPage /></Protected>} />
      <Route path="/calendar" element={<Protected><CalendarPage /></Protected>} />
      <Route path="/exams" element={<Protected><ExamsPage /></Protected>} />
      <Route path="/planner" element={<Protected><PlannerPage /></Protected>} />
      <Route path="/focus" element={<Protected><FocusPage /></Protected>} />
      <Route path="/subjects" element={<Protected><SubjectsPage /></Protected>} />
      <Route path="/notes" element={<Protected><NotesPage /></Protected>} />
      <Route path="/analytics" element={<Protected><AnalyticsPage /></Protected>} />
      <Route path="/profile" element={<Protected><ProfilePage /></Protected>} />
      <Route path="/help" element={<Protected><HelpPage /></Protected>} />
      <Route path="/search" element={<Protected><SearchPage /></Protected>} />
      <Route path="/notifications" element={<Protected><NotificationsPage /></Protected>} />
      <Route path="*" element={<Navigate to={destination} replace />} />
    </Routes>
  );
}
