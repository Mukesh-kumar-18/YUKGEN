import { Router } from "express";
import { z } from "zod";
import { countAccounts, getAccountById, updateAccount } from "./accounts.js";
import { authenticate, asyncHandler, HttpError, parseObjectId, routeParam } from "./middleware.js";
import {
  EventModel,
  ExamModel,
  GoalModel,
  NotificationModel,
  QuizAttemptModel,
  ResourceModel,
  StudySessionModel,
  SubjectModel,
  TaskModel,
} from "./models.js";
import { createOwnedResourceRouter } from "./owned-resource.js";

export const resourcesRouter = Router();

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Must be a valid record id");
const sessionMinutesExpression = {
  $ifNull: [
    "$durationMinutes",
    { $max: [0, { $divide: [{ $subtract: ["$endAt", "$startAt"] }, 60_000] }] },
  ],
};
const subjectInput = z.object({
  name: z.string().trim().min(1).max(120),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  term: z.string().trim().max(80).optional(),
});
const taskInput = z.object({
  subjectId: objectId.optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional(),
  dueDate: z.coerce.date().optional(),
  dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  priority: z.enum(["low", "medium", "high"]),
  status: z.enum(["todo", "in_progress", "done"]).optional(),
  estimatedMinutes: z.number().int().min(0).max(1440).optional(),
});
const examInput = z.object({
  subjectId: objectId,
  title: z.string().trim().min(1).max(200),
  scheduledAt: z.coerce.date(),
  topics: z.array(z.string().trim().min(1).max(120)).max(100).optional(),
  preparationPercent: z.number().min(0).max(100).optional(),
  status: z.enum(["upcoming", "preparing", "completed"]).optional(),
});
const resourceInput = z.object({
  subjectId: objectId.optional(),
  title: z.string().trim().min(1).max(200),
  url: z.url().max(2048),
  type: z.enum(["link", "video", "book", "other"]).optional(),
});
const eventInput = z.object({
  subjectId: objectId.optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional(),
  startAt: z.coerce.date(),
  endAt: z.coerce.date().optional(),
  type: z.enum(["study", "revision", "deadline", "other"]).optional(),
});
const goalInput = z.object({
  title: z.string().trim().min(1).max(160),
  targetMinutes: z.number().int().min(1).max(100_000),
  period: z.enum(["daily", "weekly", "custom"]),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().optional(),
  active: z.boolean().optional(),
});

async function validateSubjectOwnership(input: Record<string, unknown>, userId: string) {
  if (input.subjectId === undefined) return;
  const subject = await SubjectModel.exists({ _id: input.subjectId, userId });
  if (!subject) throw new HttpError(404, "Subject not found", "SUBJECT_NOT_FOUND");
}

resourcesRouter.use(authenticate);
resourcesRouter.use("/subjects", createOwnedResourceRouter(SubjectModel, subjectInput));
resourcesRouter.use("/tasks", createOwnedResourceRouter(TaskModel, taskInput, validateSubjectOwnership));
resourcesRouter.use("/exams", createOwnedResourceRouter(ExamModel, examInput, validateSubjectOwnership));
resourcesRouter.use("/resources", createOwnedResourceRouter(ResourceModel, resourceInput, validateSubjectOwnership));
resourcesRouter.use("/events", createOwnedResourceRouter(EventModel, eventInput, validateSubjectOwnership));
resourcesRouter.use("/goals", createOwnedResourceRouter(GoalModel, goalInput));

resourcesRouter.get("/notifications", asyncHandler(async (request, response) => {
  const records = await NotificationModel.find({ userId: request.user!.sub }).sort({ createdAt: -1 }).limit(100).lean();
  response.json({ data: records });
}));

resourcesRouter.patch("/notifications/:id/read", asyncHandler(async (request, response) => {
  const record = await NotificationModel.findOneAndUpdate(
    { _id: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub },
    { $set: { readAt: new Date() } },
    { new: true },
  ).lean();
  if (!record) throw new HttpError(404, "Notification not found", "NOT_FOUND");
  response.json(record);
}));

resourcesRouter.patch("/notifications/read-all", asyncHandler(async (request, response) => {
  const result = await NotificationModel.updateMany(
    { userId: request.user!.sub, readAt: null },
    { $set: { readAt: new Date() } },
  );
  response.json({ updated: result.modifiedCount });
}));

resourcesRouter.get("/profile", asyncHandler(async (request, response) => {
  const user = await getAccountById(request.user!.sub);
  if (!user) throw new HttpError(404, "User not found", "NOT_FOUND");
  response.json({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    timezone: user.timezone,
    dailyStudyGoalHours: user.dailyStudyGoalHours,
    weekStartsOn: user.weekStartsOn,
    notificationPreferences: user.notificationPreferences,
  });
}));

resourcesRouter.patch("/profile", asyncHandler(async (request, response) => {
  const input = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    timezone: z.string().trim().min(1).max(100).optional(),
    dailyStudyGoalHours: z.number().int().min(1).max(24).optional(),
    weekStartsOn: z.enum(["Monday", "Sunday"]).optional(),
    notificationPreferences: z.object({
      taskReminders: z.boolean(),
      studyPlanUpdates: z.boolean(),
      weeklyProgress: z.boolean(),
    }).optional(),
  }).refine((value) => Object.keys(value).length > 0, "Provide a profile field to update").parse(request.body);
  const user = await updateAccount(request.user!.sub, input);
  if (!user) throw new HttpError(404, "User not found", "NOT_FOUND");
  if (input.dailyStudyGoalHours !== undefined) {
    const now = new Date();
    now.setUTCHours(0, 0, 0, 0);
    await GoalModel.findOneAndUpdate(
      { userId: request.user!.sub, period: "daily", active: true },
      {
        $set: {
          title: "Daily study goal",
          targetMinutes: input.dailyStudyGoalHours * 60,
          startsAt: now,
          active: true,
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
  }
  response.json({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    timezone: user.timezone,
    dailyStudyGoalHours: user.dailyStudyGoalHours,
    weekStartsOn: user.weekStartsOn,
    notificationPreferences: user.notificationPreferences,
  });
}));

resourcesRouter.get("/dashboard/summary", asyncHandler(async (request, response) => {
  const userId = request.user!.sub;
  const now = new Date();
  const ownerId = parseObjectId(userId);
  const weekStart = new Date(now);
  weekStart.setUTCHours(0, 0, 0, 0);
  weekStart.setUTCDate(weekStart.getUTCDate() - 6);
  const [
    taskCounts,
    subjectDocuments,
    recentTaskDocuments,
    examDocuments,
    studyTotals,
    weeklyStudyRows,
    quizSummary,
  ] = await Promise.all([
    TaskModel.aggregate([
      { $match: { userId: ownerId } },
      { $group: { _id: null, total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] } } } },
    ]),
    SubjectModel.find({ userId }).select("_id name color").lean(),
    TaskModel.find({ userId, status: { $ne: "done" } }).sort({ dueDate: 1, createdAt: -1 }).limit(4).lean(),
    ExamModel.find({ userId, scheduledAt: { $gte: now }, status: { $ne: "completed" } }).sort({ scheduledAt: 1 }).limit(3).lean(),
    StudySessionModel.aggregate([
      { $match: { userId: ownerId, status: "completed" } },
      { $addFields: { calculatedMinutes: sessionMinutesExpression } },
      { $group: { _id: null, minutes: { $sum: "$calculatedMinutes" }, sessions: { $sum: 1 } } },
    ]),
    StudySessionModel.aggregate([
      { $match: { userId: ownerId, status: "completed", startAt: { $gte: weekStart, $lte: now } } },
      { $addFields: { calculatedMinutes: sessionMinutesExpression } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$startAt", timezone: "UTC" } },
          minutes: { $sum: "$calculatedMinutes" },
          sessions: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    QuizAttemptModel.aggregate([
      { $match: { userId: ownerId } },
      { $group: { _id: null, averageScore: { $avg: "$scorePercent" }, attempts: { $sum: 1 } } },
    ]),
  ]);
  const subjectNames = new Map(subjectDocuments.map((subject) => [String(subject._id), subject.name]));
  const taskTotal = taskCounts[0]?.total ?? 0;
  const taskCompleted = taskCounts[0]?.completed ?? 0;
  const activityByDate = new Map(weeklyStudyRows.map((row) => [row._id, row]));
  const activity = Array.from({ length: 7 }, (_value, index) => {
    const date = new Date(weekStart);
    date.setUTCDate(date.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const day = activityByDate.get(key);
    return { date: key, minutes: Math.round(day?.minutes ?? 0), sessions: day?.sessions ?? 0 };
  });
  response.json({
    taskCounts: { total: taskTotal, completed: taskCompleted, open: taskTotal - taskCompleted },
    recentTasks: recentTaskDocuments.map((task) => ({
      _id: String(task._id),
      title: task.title,
      status: task.status,
      subjectName: task.subjectId ? subjectNames.get(String(task.subjectId)) ?? "General" : "General",
      dueDate: task.dueDate,
      dueTime: task.dueTime,
    })),
    subjectCount: subjectDocuments.length,
    upcomingExams: examDocuments.map((exam) => ({
      _id: String(exam._id),
      title: exam.title,
      subjectName: subjectNames.get(String(exam.subjectId)) ?? "Subject",
      scheduledAt: exam.scheduledAt,
      preparationPercent: exam.preparationPercent,
    })),
    study: {
      totalMinutes: Math.round(studyTotals[0]?.minutes ?? 0),
      totalSessions: studyTotals[0]?.sessions ?? 0,
      weeklyMinutes: activity.reduce((total, day) => total + day.minutes, 0),
      weeklySessions: activity.reduce((total, day) => total + day.sessions, 0),
      activity,
    },
    quizPerformance: {
      averageScore: quizSummary[0]?.averageScore == null ? null : Math.round(quizSummary[0].averageScore),
      attempts: quizSummary[0]?.attempts ?? 0,
    },
  });
}));

resourcesRouter.get("/analytics/productivity", asyncHandler(async (request, response) => {
  const userId = request.user!.sub;
  const end = new Date();
  const start = request.query.start ? new Date(String(request.query.start)) : new Date(end.getTime() - 30 * 86400000);
  if (Number.isNaN(start.getTime()) || start > end) throw new HttpError(400, "Invalid analytics date range", "INVALID_DATE_RANGE");
  if (end.getTime() - start.getTime() > 366 * 86400000) throw new HttpError(400, "Analytics range cannot exceed 366 days", "DATE_RANGE_TOO_LARGE");
  const ownerId = parseObjectId(userId);
  const [
    taskSummary,
    subjectTaskRows,
    studyActivityRows,
    studySubjectRows,
    quizSummary,
    subjectDocuments,
  ] = await Promise.all([
    TaskModel.aggregate([
      { $match: { userId: ownerId } },
      { $group: { _id: null, total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] } } } },
    ]),
    TaskModel.aggregate([
      { $match: { userId: ownerId, subjectId: { $exists: true, $ne: null } } },
      { $group: { _id: "$subjectId", total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] } } } },
    ]),
    StudySessionModel.aggregate([
      { $match: { userId: ownerId, status: "completed", startAt: { $gte: start, $lte: end } } },
      { $addFields: { calculatedMinutes: sessionMinutesExpression } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$startAt", timezone: "UTC" } },
          minutes: { $sum: "$calculatedMinutes" },
          sessions: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    StudySessionModel.aggregate([
      { $match: { userId: ownerId, status: "completed", startAt: { $gte: start, $lte: end }, subjectId: { $exists: true, $ne: null } } },
      { $addFields: { calculatedMinutes: sessionMinutesExpression } },
      { $group: { _id: "$subjectId", minutes: { $sum: "$calculatedMinutes" } } },
    ]),
    QuizAttemptModel.aggregate([
      { $match: { userId: ownerId, submittedAt: { $gte: start, $lte: end } } },
      { $group: { _id: null, averageScore: { $avg: "$scorePercent" }, attempts: { $sum: 1 } } },
    ]),
    SubjectModel.find({ userId }).select("_id name color").lean(),
  ]);
  const taskCountsBySubject = new Map(subjectTaskRows.map((row) => [String(row._id), row]));
  const studyMinutesBySubject = new Map(studySubjectRows.map((row) => [String(row._id), row.minutes]));
  const activityByDate = new Map(studyActivityRows.map((row) => [row._id, row]));
  const activity = [];
  const activityDay = new Date(start);
  activityDay.setUTCHours(0, 0, 0, 0);
  const lastActivityDay = new Date(end);
  lastActivityDay.setUTCHours(0, 0, 0, 0);
  while (activityDay <= lastActivityDay) {
    const date = activityDay.toISOString().slice(0, 10);
    const day = activityByDate.get(date);
    activity.push({ date, minutes: Math.round(day?.minutes ?? 0), sessions: day?.sessions ?? 0 });
    activityDay.setUTCDate(activityDay.getUTCDate() + 1);
  }
  const totalTasks = taskSummary[0]?.total ?? 0;
  const completedTasks = taskSummary[0]?.completed ?? 0;
  const totalStudyMinutes = activity.reduce((total, day) => total + day.minutes, 0);
  response.json({
    start,
    end,
    summary: {
      totalTasks,
      completedTasks,
      taskCompletionPercent: totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0,
      studyMinutes: totalStudyMinutes,
      completedSessions: activity.reduce((total, day) => total + day.sessions, 0),
      averageQuizScore: quizSummary[0]?.averageScore == null ? null : Math.round(quizSummary[0].averageScore),
      quizAttempts: quizSummary[0]?.attempts ?? 0,
    },
    activity,
    subjects: subjectDocuments.map((subject) => {
      const taskCounts = taskCountsBySubject.get(String(subject._id));
      const total = taskCounts?.total ?? 0;
      const completed = taskCounts?.completed ?? 0;
      return {
        id: String(subject._id),
        name: subject.name,
        color: subject.color,
        studyMinutes: Math.round(studyMinutesBySubject.get(String(subject._id)) ?? 0),
        tasksTotal: total,
        tasksCompleted: completed,
        taskCompletionPercent: total ? Math.round((completed / total) * 100) : 0,
      };
    }),
  });
}));

resourcesRouter.get("/admin/summary", asyncHandler(async (request, response) => {
  if (request.user!.role !== "admin") throw new HttpError(403, "Administrator access is required", "FORBIDDEN");
  const [users, tasks, notes] = await Promise.all([
    countAccounts(),
    TaskModel.countDocuments(),
    (await import("./models.js")).NoteModel.countDocuments(),
  ]);
  response.json({ users, tasks, notes });
}));
