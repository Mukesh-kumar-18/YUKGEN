import mongoose, { Schema, type InferSchemaType } from "mongoose";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, select: false },
    role: { type: String, enum: ["student", "admin"], default: "student", required: true },
    timezone: { type: String, default: "UTC" },
    dailyStudyGoalHours: { type: Number, min: 1, max: 24, default: 1 },
    weekStartsOn: { type: String, enum: ["Monday", "Sunday"], default: "Monday" },
    notificationPreferences: {
      taskReminders: { type: Boolean, default: true },
      studyPlanUpdates: { type: Boolean, default: true },
      weeklyProgress: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);

const authSessionSchema = new Schema(
  {
    sessionId: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true },
    lastUsedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "authsessions" },
);
authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
authSessionSchema.index({ sessionId: 1, userId: 1, revokedAt: 1, expiresAt: 1 });

const ownedSchema = {
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
};

const subjectSchema = new Schema(
  { ...ownedSchema, name: { type: String, required: true, trim: true, maxlength: 120 }, color: { type: String, default: "#5b6cff" }, term: { type: String, maxlength: 80 } },
  { timestamps: true },
);
subjectSchema.index({ userId: 1, name: 1 }, { unique: true });

const taskSchema = new Schema(
  {
    ...ownedSchema,
    subjectId: { type: Schema.Types.ObjectId, ref: "Subject" },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, maxlength: 5000 },
    dueDate: { type: Date },
    dueTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    priority: { type: String, enum: ["low", "medium", "high"], required: true },
    status: { type: String, enum: ["todo", "in_progress", "done"], default: "todo" },
    estimatedMinutes: { type: Number, min: 0, max: 1440, default: 30 },
    completedAt: { type: Date },
  },
  { timestamps: true },
);
taskSchema.index({ userId: 1, dueDate: 1, status: 1 });

const examSchema = new Schema(
  {
    ...ownedSchema,
    subjectId: { type: Schema.Types.ObjectId, ref: "Subject", required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    scheduledAt: { type: Date, required: true },
    topics: [{ type: String, trim: true, maxlength: 120 }],
    preparationPercent: { type: Number, min: 0, max: 100, default: 0 },
    status: { type: String, enum: ["upcoming", "preparing", "completed"], default: "upcoming" },
  },
  { timestamps: true },
);
examSchema.index({ userId: 1, scheduledAt: 1 });

const resourceSchema = new Schema(
  { ...ownedSchema, subjectId: { type: Schema.Types.ObjectId, ref: "Subject" }, title: { type: String, required: true, trim: true, maxlength: 200 }, url: { type: String, required: true, maxlength: 2048 }, type: { type: String, enum: ["link", "video", "book", "other"], default: "link" } },
  { timestamps: true },
);
resourceSchema.index({ userId: 1, createdAt: -1 });

const notificationSchema = new Schema(
  { ...ownedSchema, title: { type: String, required: true, maxlength: 160 }, message: { type: String, required: true, maxlength: 2000 }, readAt: { type: Date }, scheduledAt: { type: Date } },
  { timestamps: true },
);
notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });

const noteSchema = new Schema(
  {
    ...ownedSchema,
    subjectId: { type: Schema.Types.ObjectId, ref: "Subject" },
    title: { type: String, trim: true, maxlength: 200 },
    content: { type: String, maxlength: 200_000 },
    originalName: { type: String, required: true },
    storedName: { type: String, required: true, unique: true },
    fileData: { type: Buffer, select: false },
    mimeType: { type: String, maxlength: 100 },
    fileSize: { type: Number, min: 0 },
    pageCount: { type: Number, min: 0 },
    contentHash: { type: String, maxlength: 128 },
    truncated: { type: Boolean, default: false },
    extractionError: { type: String, maxlength: 500 },
    summary: { type: String },
    processingStatus: { type: String, enum: ["uploaded", "processing", "ready", "failed"], default: "uploaded" },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_document, value) => {
        delete value.fileData;
        return value;
      },
    },
  },
);
noteSchema.index({ userId: 1, createdAt: -1 });
noteSchema.index({ userId: 1, subjectId: 1, createdAt: -1 });

const quizSchema = new Schema(
  { ...ownedSchema, subjectId: { type: Schema.Types.ObjectId, ref: "Subject" }, noteId: { type: Schema.Types.ObjectId, ref: "Note" }, title: { type: String, required: true }, questions: { type: [Schema.Types.Mixed], default: [] }, source: { type: String, enum: ["ai", "manual"], default: "ai" } },
  { timestamps: true },
);
quizSchema.index({ userId: 1, createdAt: -1 });

const studyPlanSchema = new Schema(
  {
    ...ownedSchema,
    title: { type: String, required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    sessions: { type: [Schema.Types.Mixed], default: [] },
    summary: { type: String, maxlength: 200_000 },
    generationStatus: { type: String, enum: ["ready", "failed"], default: "ready" },
  },
  { timestamps: true },
);
studyPlanSchema.index({ userId: 1, startDate: -1 });

const studySessionSchema = new Schema(
  {
    ...ownedSchema,
    planId: { type: Schema.Types.ObjectId, ref: "StudyPlan" },
    subjectId: { type: Schema.Types.ObjectId, ref: "Subject" },
    taskId: { type: Schema.Types.ObjectId, ref: "Task" },
    title: { type: String, required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    durationMinutes: { type: Number, min: 0 },
    status: { type: String, enum: ["planned", "completed", "skipped"], default: "planned" },
  },
  { timestamps: true },
);
studySessionSchema.index({ userId: 1, status: 1, startAt: 1 });

const quizAttemptSchema = new Schema(
  {
    ...ownedSchema,
    quizId: { type: Schema.Types.ObjectId, ref: "Quiz", required: true },
    answers: { type: [Schema.Types.Mixed], default: [] },
    scorePercent: { type: Number, min: 0, max: 100, required: true },
    correctCount: { type: Number, min: 0, required: true },
    questionCount: { type: Number, min: 0, required: true },
    startedAt: { type: Date, required: true },
    submittedAt: { type: Date, required: true, default: Date.now },
    durationSeconds: { type: Number, min: 0 },
  },
  { timestamps: true },
);
quizAttemptSchema.index({ userId: 1, quizId: 1, submittedAt: -1 });

const eventSchema = new Schema(
  {
    ...ownedSchema,
    subjectId: { type: Schema.Types.ObjectId, ref: "Subject" },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, maxlength: 5000 },
    startAt: { type: Date, required: true },
    endAt: { type: Date },
    type: { type: String, enum: ["study", "revision", "deadline", "other"], default: "study" },
  },
  { timestamps: true },
);
eventSchema.index({ userId: 1, startAt: 1 });

const goalSchema = new Schema(
  {
    ...ownedSchema,
    title: { type: String, required: true, trim: true, maxlength: 160 },
    targetMinutes: { type: Number, required: true, min: 1, max: 100_000 },
    period: { type: String, enum: ["daily", "weekly", "custom"], required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
goalSchema.index({ userId: 1, active: 1, period: 1 });

const chatHistorySchema = new Schema(
  {
    ...ownedSchema,
    title: { type: String, trim: true, maxlength: 160 },
    messages: {
      type: [{
        role: { type: String, enum: ["user", "assistant"], required: true },
        content: { type: String, required: true, maxlength: 4000 },
        createdAt: { type: Date, default: Date.now },
      }],
      default: [],
    },
  },
  { timestamps: true, collection: "chathistory" },
);
chatHistorySchema.index({ userId: 1, updatedAt: -1 });

export type User = InferSchemaType<typeof userSchema>;
export const UserModel = mongoose.models.User ?? mongoose.model("User", userSchema);
export const AuthSessionModel = mongoose.models.AuthSession ?? mongoose.model("AuthSession", authSessionSchema);
export const SubjectModel = mongoose.models.Subject ?? mongoose.model("Subject", subjectSchema);
export const TaskModel = mongoose.models.Task ?? mongoose.model("Task", taskSchema);
export const ExamModel = mongoose.models.Exam ?? mongoose.model("Exam", examSchema);
export const ResourceModel = mongoose.models.Resource ?? mongoose.model("Resource", resourceSchema);
export const NotificationModel = mongoose.models.Notification ?? mongoose.model("Notification", notificationSchema);
export const NoteModel = mongoose.models.Note ?? mongoose.model("Note", noteSchema);
export const QuizModel = mongoose.models.Quiz ?? mongoose.model("Quiz", quizSchema);
export const StudyPlanModel = mongoose.models.StudyPlan ?? mongoose.model("StudyPlan", studyPlanSchema);
export const StudySessionModel = mongoose.models.StudySession ?? mongoose.model("StudySession", studySessionSchema);
export const QuizAttemptModel = mongoose.models.QuizAttempt ?? mongoose.model("QuizAttempt", quizAttemptSchema);
export const EventModel = mongoose.models.Event ?? mongoose.model("Event", eventSchema);
export const GoalModel = mongoose.models.Goal ?? mongoose.model("Goal", goalSchema);
export const ChatHistoryModel = mongoose.models.ChatHistory ?? mongoose.model("ChatHistory", chatHistorySchema);
