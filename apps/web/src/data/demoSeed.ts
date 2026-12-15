import dataset from "./yuktix-seed-user-usr001.json";

const subjectById = new Map(dataset.subjects.map((subject) => [subject._id, subject.name]));
const subjectColors: Record<string, string> = {
  blue: "#5b8def",
  amber: "#dc956a",
  violet: "#7770d7",
};

function subjectName(subjectId: string) {
  return subjectById.get(subjectId) ?? "General";
}

function dateOnly(value: string) {
  return value.slice(0, 10);
}

function displayDate(value: string) {
  const date = dateOnly(value);
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function displayTime(value: string) {
  return new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export const seedTasks = dataset.tasks.map((task) => ({
  id: task._id,
  title: task.title,
  subject: subjectName(task.subjectId),
  due: displayDate(task.dueDate),
  dueDate: dateOnly(task.dueDate),
  done: task.status === "completed",
  accent: subjectColors[dataset.subjects.find((subject) => subject._id === task.subjectId)?.color ?? ""] ?? "#7770d7",
  priority: task.priority,
  description: task.description,
}));

export const seedNotes = dataset.notes.map((note) => ({
  id: note._id,
  title: note.title,
  subject: subjectName(note.subjectId),
  content: note.summary,
  summary: note.summary,
  updatedAt: "Demo dataset summary",
  fileName: note.fileName,
}));

export const seedCalendarEvents = dataset.calendarEvents.map((event) => ({
  id: event._id,
  date: dateOnly(event.startAt),
  time: displayTime(event.startAt),
  title: event.title,
  subject: subjectName(event.subjectId),
  type: event.type,
}));

export const seedNotifications = dataset.notifications.map((notification) => ({
  id: notification._id,
  title: notification.title,
  detail: notification.message,
  time: displayDate(notification.createdAt),
  unread: !notification.read,
  type: notification.type,
  to: notification.type === "task" ? "/tasks" : "/calendar",
}));

export const seedSubjects = dataset.subjects.map((subject) => {
  const exams = dataset.exams.filter((exam) => exam.subjectId === subject._id);
  const notes = dataset.notes.filter((note) => note.subjectId === subject._id);
  const quizzes = dataset.quizzes.filter((quiz) => quiz.subjectId === subject._id);
  const progress = exams.length
    ? Math.round(exams.reduce((total, exam) => total + exam.preparationPercent, 0) / exams.length)
    : 0;
  const topic = notes[0]?.title
    ?? quizzes[0]?.title
    ?? `Course code ${subject.code}`;

  return {
    id: subject._id,
    name: subject.name,
    color: subjectColors[subject.color] ?? "#7770d7",
    topic,
    progress: `${progress}%`,
    resources: `${notes.length + quizzes.length} resources`,
  };
});

export const seedStudySessions = dataset.studySessions.map((session) => ({
  id: session._id,
  subject: subjectName(session.subjectId),
  startAt: session.startTime,
  durationMinutes: session.durationMinutes,
  completed: session.completed,
}));

export const seedStudyPlan = dataset.studyPlans[0];
export const seedUserGoals = dataset.userGoals[0];
export const seedProfile = dataset.profiles[0];
export const seedExams = dataset.exams.map((exam) => ({
  ...exam,
  subject: subjectName(exam.subjectId),
}));
export const seedQuizAttempts = dataset.quizAttempts;
