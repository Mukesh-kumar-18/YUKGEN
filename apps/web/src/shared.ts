import { apiRequest, type AuthUser } from "./api";

export type Task = {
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

export type UserSession = { user: AuthUser };

export type NoteRecord = {
  id: string;
  title: string;
  subject: string;
  subjectId?: string;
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

export type CalendarEvent = { id: string; date: string; time: string; title: string; subject?: string; type?: string };
export type FocusSession = { durationMinutes: number; remainingSeconds: number; endsAt: number | null; running: boolean };
export type EventDocument = {
  _id: string;
  title: string;
  subjectId?: string;
  startAt: string;
  type: "study" | "revision" | "deadline" | "other";
};
export type StudyPlanDocument = {
  _id: string;
  title: string;
  startDate: string;
  endDate: string;
  sessions: Array<{ date?: string; subject?: string; activity?: string; durationMinutes?: number }>;
  summary?: string;
};
export type NotificationDocument = {
  _id: string;
  title: string;
  message: string;
  readAt?: string;
  createdAt: string;
};
export type ProfileDocument = {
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
export type SubjectDocument = { _id: string; name: string; color?: string; term?: string };
export type SubjectCard = { id: string; name: string; color: string; topic: string; progress: string; resources: string };
export type NoteDocument = {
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
export type TaskDocument = {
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
export type ExamDocument = {
  _id: string;
  title: string;
  subjectId: string;
  scheduledAt: string;
  topics?: string[];
  preparationPercent?: number;
  status: "upcoming" | "preparing" | "completed";
};
export type ExamCard = ExamDocument & { subject: string };
export type ActivityDay = { date: string; minutes: number; sessions: number };
export type DashboardTask = {
  _id: string;
  title: string;
  status: TaskDocument["status"];
  subjectName: string;
  dueDate?: string;
  dueTime?: string;
};
export type DashboardSummary = {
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
export type AnalyticsReport = {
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

export function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatStudyGuide(text: string) {
  return text
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/^[ \t]*[-*][ \t]+/gm, "• ")
    .replace(/^\s*---+\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function studyGuidePrompt(note: NoteRecord) {
  return `Write clear study notes for a student using the source below. Use plain, natural language and short sentences, as if a teacher were explaining it in class. Keep only the important ideas, explain difficult words simply, and avoid robotic headings, repeated definitions, filler, or references to AI. Do not add facts that are not in the source.\n\nTitle: ${note.title}\nSubject: ${note.subject}\nSource: ${note.content}`;
}

export async function generateText(prompt: string, systemInstruction?: string) {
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

export function readSession() {
  try {
    const stored = localStorage.getItem("studysync-user");
    if (!stored) return null;
    const parsed = JSON.parse(stored) as { token?: unknown; user?: AuthUser };
    const user = parsed.user;
    if (
      !user
      || typeof user.id !== "string"
      || typeof user.name !== "string"
      || typeof user.email !== "string"
      || (user.role !== "student" && user.role !== "admin")
      || typeof user.timezone !== "string"
    ) {
      return null;
    }
    return { user };
  } catch {
    return null;
  }
}

export function toSubjectCard(subject: SubjectDocument): SubjectCard {
  return {
    id: subject._id,
    name: subject.name,
    color: subject.color || "#5b6cff",
    topic: subject.term || "Saved subject",
    progress: "Saved",
    resources: "Synced to account",
  };
}

export function toTaskRecord(record: TaskDocument, subjects: SubjectCard[]): Task {
  const subject = subjects.find((item) => item.id === record.subjectId)?.name ?? "General";
  const dueDate = record.dueDate ? record.dueDate.slice(0, 10) : "";
  const dueLabel = dueDate ? new Date(`${dueDate}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "No due date";
  return {
    id: record._id,
    title: record.title,
    subject,
    subjectId: record.subjectId,
    due: dueLabel,
    dueDate: dueDate || dateKey(new Date()),
    dueTime: record.dueTime,
    done: record.status === "done",
    accent: record.priority === "high" ? "#d96c5a" : record.priority === "low" ? "#54a296" : "#7770d7",
    priority: record.priority ?? "medium",
    description: record.description,
  };
}

export function toExamCard(record: ExamDocument, subjects: SubjectCard[]): ExamCard {
  return {
    ...record,
    subject: subjects.find((subject) => subject.id === record.subjectId)?.name ?? "Subject",
  };
}

export function toCalendarEvent(record: EventDocument, subjects: SubjectCard[]): CalendarEvent {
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

export function toNoteRecord(record: NoteDocument, subjects: SubjectCard[]): NoteRecord {
  const updatedAt = new Date(record.updatedAt);
  return {
    id: record._id,
    title: record.title,
    subject: subjects.find((subject) => subject.id === record.subjectId)?.name ?? "General",
    ...(record.subjectId ? { subjectId: record.subjectId } : {}),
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

export async function requestNoteStudyGuide(noteId: string, regenerate = false) {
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

export function downloadStudyGuideFile(note: NoteRecord) {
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

export function getSubjectRequestError(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.includes("Failed to fetch")) {
    return "Could not connect to StudySync. Check that the API is running and try again.";
  }
  if ("status" in (error as object) && (error as { status?: number }).status === 0) {
    return "Could not connect to StudySync. Check that the API is running and try again.";
  }
  if (error instanceof TypeError) return "Could not connect to StudySync. Check that the API is running and try again.";
  return error instanceof Error ? error.message : fallback;
}
