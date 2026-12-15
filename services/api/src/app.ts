import cors from "cors";
import express from "express";
import multer from "multer";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, unlink } from "node:fs/promises";
import { basename, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { listAccounts } from "./accounts.js";
import { authRouter } from "./auth.js";
import { config } from "./config.js";
import { authenticate, errorHandler, requireAdmin, routeParam } from "./middleware.js";
import { resourcesRouter } from "./resources.js";
import {
  NoteModel,
  QuizModel,
  SubjectModel,
  StudyPlanModel,
  StudySessionModel,
} from "./models.js";
import { z } from "zod";
import { asyncHandler, HttpError, parseObjectId } from "./middleware.js";

export const app = express();
const apiDirectory = resolve(fileURLToPath(new URL("..", import.meta.url)));
const notesDirectory = isAbsolute(config.UPLOAD_DIR) ? resolve(config.UPLOAD_DIR) : resolve(apiDirectory, config.UPLOAD_DIR);
const legacyNotesDirectory = resolve(process.cwd(), "services/api/uploads");
const noteUpload = multer({
  storage: multer.diskStorage({
    destination: (_request, _file, callback) => {
      void mkdir(notesDirectory, { recursive: true })
        .then(() => callback(null, notesDirectory))
        .catch((error: unknown) => callback(error instanceof Error ? error : new Error("Could not prepare note storage."), notesDirectory));
    },
    filename: (_request, _file, callback) => callback(null, `${randomUUID()}.pdf`),
  }),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (file.mimetype !== "application/pdf") {
      callback(new HttpError(400, "Only PDF files are supported.", "UNSUPPORTED_FILE_TYPE"));
      return;
    }
    callback(null, true);
  },
});

async function findStoredNotePath(storedName: string) {
  const fileName = basename(storedName);
  const candidates = [...new Set([
    resolve(notesDirectory, fileName),
    resolve(legacyNotesDirectory, fileName),
  ])];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
  }
  return null;
}

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
app.use(express.json({ limit: "20mb" }));

app.get("/health", (_request, response) => {
  response.json({ status: "ok", service: "studysync-api" });
});

app.post("/api/v1/ai/generate", asyncHandler(async (request, response) => {
  const input = z.object({
    prompt: z.string().trim().min(1).max(12000),
    systemInstruction: z.string().trim().max(2000).optional(),
    mimeType: z.string().max(100).optional(),
    data: z.string().max(20_000_000).optional(),
  }).parse(request.body);

  if (!config.GEMINI_API_KEY) {
    throw new HttpError(
      503,
      "Gemini is unavailable for this request. Please try again later.",
      "AI_NOT_CONFIGURED",
    );
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(config.GEMINI_API_KEY)}`;
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: input.prompt },
  ];
  if (input.data && input.mimeType) {
    parts.push({ inlineData: { mimeType: input.mimeType, data: input.data } });
  }

  let geminiResponse: Response | undefined;
  let providerDetails = "";
  for (let attempt = 0; attempt < 2 && !geminiResponse?.ok; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    try {
      geminiResponse = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: input.systemInstruction
            ? { parts: [{ text: input.systemInstruction }] }
            : undefined,
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 2048 },
        }),
      });
      if (!geminiResponse.ok) {
        providerDetails = await geminiResponse.text();
        console.error("Gemini API request failed", geminiResponse.status, providerDetails);
        if ([503, 429].includes(geminiResponse.status) && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        providerDetails = "Gemini request timed out";
      } else {
        providerDetails = error instanceof Error ? error.message : "Gemini request failed";
      }
      geminiResponse = undefined;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1500));
    } finally {
      clearTimeout(timeout);
    }
  }

  if (!geminiResponse?.ok) {
    const temporarilyUnavailable = providerDetails.includes("high demand")
      || providerDetails.includes("UNAVAILABLE")
      || providerDetails.includes("timed out");
    throw new HttpError(
      temporarilyUnavailable ? 503 : 502,
      temporarilyUnavailable
        ? "Gemini is temporarily busy. Please try again in a moment."
        : "Gemini could not complete the request.",
      "AI_PROVIDER_ERROR",
    );
  }

  const result = await geminiResponse.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!text) throw new HttpError(502, "Gemini returned no text", "AI_EMPTY_RESPONSE");
  response.json({ text });
}));

app.use("/api/v1/auth", authRouter);
app.use("/api/v1", resourcesRouter);

const learningRouter = express.Router();
learningRouter.use(authenticate);

const planSchema = z.object({
  title: z.string().trim().min(1).max(200),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  sessions: z.array(z.unknown()).optional(),
});

learningRouter.post("/study-plans/generate", asyncHandler(async (request, response) => {
  const input = planSchema.parse(request.body);
  if (input.endDate < input.startDate) throw new HttpError(400, "End date must be after start date", "INVALID_DATE_RANGE");
  const plan = await StudyPlanModel.create({ ...input, userId: request.user!.sub, generationStatus: "ready" });
  response.status(201).json(plan);
}));

learningRouter.get("/study-plans", asyncHandler(async (request, response) => {
  const plans = await StudyPlanModel.find({ userId: request.user!.sub }).sort({ startDate: -1 }).limit(100).lean();
  response.json({ data: plans });
}));

learningRouter.post("/study-sessions", asyncHandler(async (request, response) => {
  const input = z.object({
    planId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    subjectId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    taskId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    title: z.string().trim().min(1).max(200),
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
  }).parse(request.body);
  if (input.endAt <= input.startAt) throw new HttpError(400, "End time must be after start time", "INVALID_TIME_RANGE");
  const session = await StudySessionModel.create({ ...input, userId: request.user!.sub });
  response.status(201).json(session);
}));

learningRouter.get("/study-sessions", asyncHandler(async (request, response) => {
  const sessions = await StudySessionModel.find({ userId: request.user!.sub }).sort({ startAt: 1 }).limit(200).lean();
  response.json({ data: sessions });
}));

learningRouter.patch("/study-sessions/:id", asyncHandler(async (request, response) => {
  const status = z.object({ status: z.enum(["planned", "completed", "skipped"]) }).parse(request.body).status;
  const session = await StudySessionModel.findOneAndUpdate(
    { _id: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub },
    { $set: { status } },
    { new: true, runValidators: true },
  ).lean();
  if (!session) throw new HttpError(404, "Study session not found", "NOT_FOUND");
  response.json(session);
}));

learningRouter.post("/quizzes/generate", asyncHandler(async (request, response) => {
  const input = z.object({
    title: z.string().trim().min(1).max(200),
    subjectId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    noteId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    questions: z.array(z.record(z.string(), z.unknown())).default([]),
  }).parse(request.body);
  const quiz = await QuizModel.create({ ...input, userId: request.user!.sub, source: "manual" });
  response.status(201).json(quiz);
}));

learningRouter.get("/quizzes", asyncHandler(async (request, response) => {
  const quizzes = await QuizModel.find({ userId: request.user!.sub }).sort({ createdAt: -1 }).limit(100).lean();
  response.json({ data: quizzes });
}));

learningRouter.get("/quizzes/:id", asyncHandler(async (request, response) => {
  const quiz = await QuizModel.findOne({ _id: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub }).lean();
  if (!quiz) throw new HttpError(404, "Quiz not found", "NOT_FOUND");
  response.json(quiz);
}));

learningRouter.post("/assistant/messages", asyncHandler(async (request, response) => {
  const input = z.object({ message: z.string().trim().min(1).max(4000) }).parse(request.body);
  response.json({
    role: "assistant",
    content: `I received your question: "${input.message}". Connect the AI service to generate a study-specific response.`,
  });
}));

learningRouter.get("/notes", asyncHandler(async (request, response) => {
  const notes = await NoteModel.find({ userId: request.user!.sub }).sort({ createdAt: -1 }).limit(100).lean();
  response.json({ data: notes });
}));

const noteTextInput = z.object({
  subjectId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(200_000),
  summary: z.string().max(200_000).optional(),
});

async function validateNoteSubject(subjectId: string | undefined, userId: string) {
  if (!subjectId) return;
  const subject = await SubjectModel.exists({ _id: subjectId, userId });
  if (!subject) throw new HttpError(404, "Subject not found", "SUBJECT_NOT_FOUND");
}

learningRouter.post("/notes", asyncHandler(async (request, response) => {
  const input = noteTextInput.parse(request.body);
  await validateNoteSubject(input.subjectId, request.user!.sub);
  const note = await NoteModel.create({
    ...input,
    userId: request.user!.sub,
    originalName: input.title,
    storedName: `text-${randomUUID()}`,
    mimeType: "text/plain",
    fileSize: 0,
    processingStatus: input.summary ? "ready" : "uploaded",
  });
  response.status(201).json(note);
}));

learningRouter.post("/notes/upload", noteUpload.single("file"), asyncHandler(async (request, response) => {
  const file = request.file;
  if (!file) throw new HttpError(400, "Select a PDF file to upload.", "FILE_REQUIRED");
  const subjectId = typeof request.body.subjectId === "string" ? request.body.subjectId : "";
  const title = typeof request.body.title === "string" && request.body.title.trim()
    ? request.body.title.trim().slice(0, 200)
    : basename(file.originalname, ".pdf").slice(0, 200);
  try {
    if (!subjectId) throw new HttpError(400, "Choose a subject for this PDF note.", "SUBJECT_REQUIRED");
    if (!/^[a-f\d]{24}$/i.test(subjectId)) throw new HttpError(400, "Invalid subject id.", "INVALID_ID");
    await validateNoteSubject(subjectId, request.user!.sub);
    const signature = (await readFile(file.path)).subarray(0, 5).toString("ascii");
    if (signature !== "%PDF-") throw new HttpError(400, "The uploaded file is not a valid PDF.", "INVALID_PDF");
    const note = await NoteModel.create({
      userId: request.user!.sub,
      subjectId,
      title,
      content: "",
      originalName: basename(file.originalname).replace(/[\r\n"]/g, "_").slice(0, 255),
      storedName: file.filename,
      mimeType: "application/pdf",
      fileSize: file.size,
      processingStatus: "uploaded",
    });
    response.status(201).json(note);
  } catch (error) {
    await unlink(file.path);
    throw error;
  }
}));

learningRouter.patch("/notes/:id", asyncHandler(async (request, response) => {
  const input = z.object({
    subjectId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    content: z.string().max(200_000).optional(),
    summary: z.string().max(200_000).optional(),
    processingStatus: z.enum(["uploaded", "processing", "ready", "failed"]).optional(),
  }).refine((value) => Object.keys(value).length > 0, "Provide at least one field to update").parse(request.body);
  await validateNoteSubject(input.subjectId, request.user!.sub);
  const note = await NoteModel.findOneAndUpdate(
    { _id: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub },
    { $set: input },
    { new: true, runValidators: true },
  ).lean();
  if (!note) throw new HttpError(404, "Note not found", "NOT_FOUND");
  response.json(note);
}));

learningRouter.get("/notes/:id/file", asyncHandler(async (request, response) => {
  const note = await NoteModel.findOne({
    _id: parseObjectId(routeParam(request.params.id)),
    userId: request.user!.sub,
  });
  if (!note) throw new HttpError(404, "Note not found", "NOT_FOUND");
  if (note.mimeType !== "application/pdf") throw new HttpError(404, "This note has no attached file.", "FILE_NOT_FOUND");
  const filePath = await findStoredNotePath(note.storedName);
  if (!filePath) throw new HttpError(404, "The attached file is missing from storage.", "FILE_NOT_FOUND");
  response.type("application/pdf").sendFile(filePath);
}));

learningRouter.delete("/notes/:id", asyncHandler(async (request, response) => {
  const note = await NoteModel.findOne({
    _id: parseObjectId(routeParam(request.params.id)),
    userId: request.user!.sub,
  });
  if (!note) throw new HttpError(404, "Note not found", "NOT_FOUND");
  const result = await NoteModel.deleteOne({ _id: note._id, userId: request.user!.sub });
  if (result.deletedCount === 0) throw new HttpError(404, "Note not found", "NOT_FOUND");
  if (note.mimeType === "application/pdf") {
    const filePath = await findStoredNotePath(note.storedName);
    if (filePath) await unlink(filePath);
  }
  response.status(204).end();
}));

app.use("/api/v1", learningRouter);

app.get("/api/v1/admin/users", authenticate, requireAdmin, asyncHandler(async (_request, response) => {
  response.json({ data: listAccounts() });
}));

app.use(errorHandler);
