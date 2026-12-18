import { GoogleGenAI } from "@google/genai";
import cors from "cors";
import express from "express";
import multer from "multer";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { access, readFile, unlink } from "node:fs/promises";
import { basename, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { listAccounts } from "./accounts.js";
import { authRouter } from "./auth.js";
import { config } from "./config.js";
import { connectToDatabase } from "./database.js";
import { authenticate, errorHandler, requireAdmin, routeParam } from "./middleware.js";
import { resourcesRouter } from "./resources.js";
import { createOwnedResourceRouter } from "./owned-resource.js";
import {
  NoteModel,
  ChatHistoryModel,
  QuizAttemptModel,
  QuizModel,
  SubjectModel,
  StudyPlanModel,
  StudySessionModel,
  TaskModel,
} from "./models.js";
import { z } from "zod";
import { asyncHandler, HttpError, parseObjectId } from "./middleware.js";
import { extractPdfText, generateStructuredStudyGuide } from "./pdf.js";

const require = createRequire(import.meta.url);
const helmet = require("helmet") as (
  options?: import("helmet").HelmetOptions
) => import("express").RequestHandler;

export const app = express();
const apiDirectory = resolve(fileURLToPath(new URL("..", import.meta.url)));
const notesDirectory = isAbsolute(config.UPLOAD_DIR) ? resolve(config.UPLOAD_DIR) : resolve(apiDirectory, config.UPLOAD_DIR);
const legacyNotesDirectory = resolve(process.cwd(), "services/api/uploads");
const noteUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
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

let geminiClient: GoogleGenAI | undefined;

function getGeminiClient(): GoogleGenAI {
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });
  }
  return geminiClient;
}

async function generateGeminiText(
  prompt: string,
  systemInstruction?: string,
  options?: { maxTokens?: number },
): Promise<string> {
  const ai = getGeminiClient();
  const model = config.GEMINI_MODEL || "gemini-2.5-flash";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            ...(systemInstruction ? { systemInstruction } : {}),
            temperature: 0.4,
            maxOutputTokens: options?.maxTokens ?? 2048,
          },
        }),
        new Promise<never>((_resolve, reject) => {
          setTimeout(() => reject(new HttpError(503, "AI generation timed out. Please try again.", "AI_PROVIDER_TIMEOUT")), 45_000);
        }),
      ]);
      const text = response.text?.trim() ?? "";
      if (!text) {
        throw new HttpError(502, "Gemini returned no text.", "AI_EMPTY_RESPONSE");
      }
      return text;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const status = typeof (error as { status?: unknown })?.status === "number"
        ? (error as { status: number }).status
        : undefined;
      const message = error instanceof Error ? error.message : String(error);
      const lower = message.toLowerCase();
      console.error("Gemini API request failed", { status, model });
      if ((status === 429 || status === 503) && attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      if (status === 429 || lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("rate limit")) {
        throw new HttpError(
          429,
          "Gemini API quota or rate limit exceeded. Please try again later.",
          "AI_QUOTA_EXCEEDED",
        );
      }
      if (
        status === 401 ||
        status === 403 ||
        lower.includes("api key") ||
        lower.includes("api_key_invalid") ||
        lower.includes("permission_denied") ||
        lower.includes("unauthenticated")
      ) {
        throw new HttpError(
          502,
          "The configured Gemini API key is invalid or lacks permission.",
          "AI_INVALID_KEY",
        );
      }
      if (status === 404 || lower.includes("not found")) {
        throw new HttpError(
          502,
          `Configured Gemini model "${model}" is unavailable for text generation.`,
          "AI_MODEL_NOT_FOUND",
        );
      }
      throw new HttpError(
        502,
        process.env.NODE_ENV === "production"
          ? "Gemini could not complete the request."
          : `Gemini request failed: ${message}`,
        "AI_PROVIDER_ERROR",
      );
    }
  }

  throw new HttpError(502, "Gemini could not complete the request.", "AI_PROVIDER_ERROR");
}

async function generateLanguageModelText(
  prompt: string,
  systemInstruction?: string,
  options?: { maxTokens?: number },
) {
  if (config.GEMINI_API_KEY) {
    return generateGeminiText(prompt, systemInstruction, options);
  }
  if (!config.LLM_API_BASE_URL || !config.LLM_API_KEY || !config.LLM_MODEL) {
    throw new HttpError(
      503,
      "AI generation is not configured. Set GEMINI_API_KEY in the backend environment.",
      "AI_NOT_CONFIGURED",
    );
  }
  const baseUrl = config.LLM_API_BASE_URL.replace(/\/+$/, "");
  const url = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
  let providerResponse: Response | undefined;
  for (let attempt = 0; attempt < 2 && !providerResponse?.ok; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    try {
      providerResponse = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.LLM_API_KEY}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: config.LLM_MODEL,
          messages: [
            ...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []),
            { role: "user", content: prompt },
          ],
          temperature: 0.4,
          max_tokens: options?.maxTokens ?? 2048,
        }),
      });
      if (!providerResponse.ok) {
        console.error("Language model API request failed", providerResponse.status);
        if ([429, 503].includes(providerResponse.status) && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        break;
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new HttpError(503, "AI generation timed out. Please try again.", "AI_PROVIDER_TIMEOUT");
      }
      if (attempt === 1) throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  if (!providerResponse?.ok) {
    throw new HttpError(502, "The configured AI provider could not complete the request.", "AI_PROVIDER_ERROR");
  }
  const result = await providerResponse.json() as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  };
  const content = result.choices?.[0]?.message?.content;
  const text = typeof content === "string"
    ? content.trim()
    : content?.map((part) => part.text ?? "").join("").trim();
  if (!text) throw new HttpError(502, "The configured AI provider returned no text.", "AI_EMPTY_RESPONSE");
  return text;
}

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: new URL(config.WEB_ORIGIN).origin, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.get("/health", (_request, response) => {
  response.json({ status: "ok", service: "studysync-api" });
});

app.use("/api", asyncHandler(async (_request, _response, next) => {
  await connectToDatabase();
  next();
}));

app.post("/api/v1/ai/generate", authenticate, asyncHandler(async (request, response) => {
  const input = z.object({
    prompt: z.string().trim().min(1).max(12000),
    systemInstruction: z.string().trim().max(2000).optional(),
  }).parse(request.body);

  response.json({ text: await generateLanguageModelText(input.prompt, input.systemInstruction) });
}));

app.use("/api/v1/auth", authRouter);
app.use("/api/v1", resourcesRouter);

const learningRouter = express.Router();
learningRouter.use(authenticate);

const chatHistoryInput = z.object({
  title: z.string().trim().max(160).optional(),
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(4000),
    createdAt: z.coerce.date().optional(),
  })).max(200).optional(),
});
learningRouter.use("/chat-history", createOwnedResourceRouter(ChatHistoryModel, chatHistoryInput));

const planSchema = z.object({
  title: z.string().trim().min(1).max(200),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  sessions: z.array(z.unknown()).optional(),
  summary: z.string().max(200_000).optional(),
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

learningRouter.patch("/study-plans/:id", asyncHandler(async (request, response) => {
  const input = planSchema.partial().parse(request.body);
  if (Object.keys(input).length === 0) throw new HttpError(400, "Provide at least one plan field to update", "EMPTY_UPDATE");
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    throw new HttpError(400, "End date must be after start date", "INVALID_DATE_RANGE");
  }
  const plan = await StudyPlanModel.findOneAndUpdate(
    { _id: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub },
    { $set: input },
    { new: true, runValidators: true },
  ).lean();
  if (!plan) throw new HttpError(404, "Study plan not found", "NOT_FOUND");
  response.json(plan);
}));

learningRouter.delete("/study-plans/:id", asyncHandler(async (request, response) => {
  const result = await StudyPlanModel.deleteOne({
    _id: parseObjectId(routeParam(request.params.id)),
    userId: request.user!.sub,
  });
  if (result.deletedCount === 0) throw new HttpError(404, "Study plan not found", "NOT_FOUND");
  response.status(204).end();
}));

learningRouter.post("/study-sessions", asyncHandler(async (request, response) => {
  const input = z.object({
    planId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    subjectId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    taskId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    title: z.string().trim().min(1).max(200),
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
    durationMinutes: z.number().int().min(0).optional(),
    status: z.enum(["planned", "completed", "skipped"]).optional(),
  }).parse(request.body);
  if (input.endAt <= input.startAt) throw new HttpError(400, "End time must be after start time", "INVALID_TIME_RANGE");
  const userId = request.user!.sub;
  const [subject, task, plan] = await Promise.all([
    input.subjectId ? SubjectModel.exists({ _id: input.subjectId, userId }) : Promise.resolve(true),
    input.taskId ? TaskModel.exists({ _id: input.taskId, userId }) : Promise.resolve(true),
    input.planId ? StudyPlanModel.exists({ _id: input.planId, userId }) : Promise.resolve(true),
  ]);
  if (!subject || !task || !plan) throw new HttpError(404, "A linked study record was not found", "RELATED_RECORD_NOT_FOUND");
  const elapsedMinutes = Math.floor((input.endAt.getTime() - input.startAt.getTime()) / 60_000);
  if (input.durationMinutes !== undefined && input.durationMinutes > elapsedMinutes) {
    throw new HttpError(400, "Session duration cannot exceed its recorded time range", "INVALID_DURATION");
  }
  const session = await StudySessionModel.create({
    ...input,
    durationMinutes: input.durationMinutes ?? elapsedMinutes,
    userId,
  });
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

learningRouter.delete("/study-sessions/:id", asyncHandler(async (request, response) => {
  const result = await StudySessionModel.deleteOne({
    _id: parseObjectId(routeParam(request.params.id)),
    userId: request.user!.sub,
  });
  if (result.deletedCount === 0) throw new HttpError(404, "Study session not found", "NOT_FOUND");
  response.status(204).end();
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

learningRouter.delete("/quizzes/:id", asyncHandler(async (request, response) => {
  const result = await QuizModel.deleteOne({
    _id: parseObjectId(routeParam(request.params.id)),
    userId: request.user!.sub,
  });
  if (result.deletedCount === 0) throw new HttpError(404, "Quiz not found", "NOT_FOUND");
  await QuizAttemptModel.deleteMany({ quizId: parseObjectId(routeParam(request.params.id)), userId: request.user!.sub });
  response.status(204).end();
}));

learningRouter.get("/quiz-attempts", asyncHandler(async (request, response) => {
  const filter: Record<string, unknown> = { userId: request.user!.sub };
  if (typeof request.query.quizId === "string") filter.quizId = parseObjectId(request.query.quizId);
  const attempts = await QuizAttemptModel.find(filter).sort({ submittedAt: -1 }).limit(100).lean();
  response.json({ data: attempts });
}));

learningRouter.post("/quiz-attempts", asyncHandler(async (request, response) => {
  const input = z.object({
    quizId: z.string().regex(/^[a-f\d]{24}$/i),
    answers: z.array(z.unknown()).max(200),
    scorePercent: z.number().min(0).max(100),
    correctCount: z.number().int().min(0),
    questionCount: z.number().int().min(1),
    startedAt: z.coerce.date(),
    durationSeconds: z.number().int().min(0).optional(),
  }).refine((value) => value.correctCount <= value.questionCount, "Correct answers cannot exceed the question count").parse(request.body);
  if (!(await QuizModel.exists({ _id: input.quizId, userId: request.user!.sub }))) {
    throw new HttpError(404, "Quiz not found", "NOT_FOUND");
  }
  const calculatedScore = Math.round((input.correctCount / input.questionCount) * 100);
  if (input.scorePercent !== calculatedScore) {
    throw new HttpError(400, "Score does not match the answer counts", "INVALID_SCORE");
  }
  const attempt = await QuizAttemptModel.create({
    ...input,
    quizId: parseObjectId(input.quizId),
    userId: request.user!.sub,
    submittedAt: new Date(),
  });
  response.status(201).json(attempt);
}));

learningRouter.post("/assistant/messages", asyncHandler(async (request, response) => {
  const input = z.object({
    chatId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    message: z.string().trim().min(1).max(4000),
  }).parse(request.body);
  const conversation = input.chatId
    ? await ChatHistoryModel.findOne({ _id: input.chatId, userId: request.user!.sub })
    : await ChatHistoryModel.create({
        userId: request.user!.sub,
        title: input.message.slice(0, 160),
        messages: [{ role: "user", content: input.message }],
      });
  if (!conversation) throw new HttpError(404, "Chat history not found", "NOT_FOUND");
  const messages = conversation.get("messages") as Array<{
    role: "user" | "assistant";
    content: string;
    createdAt?: Date;
  }>;
  if (input.chatId) {
    messages.push({ role: "user", content: input.message, createdAt: new Date() });
  }
  conversation.set("messages", messages);
  await conversation.save();
  const context = messages
    .slice(-20)
    .map((item) => `${item.role}: ${item.content}`)
    .join("\n");
  const content = await generateLanguageModelText(
    context,
    "You are a practical study assistant. Give concise, helpful answers for students.",
  );
  messages.push({ role: "assistant", content, createdAt: new Date() });
  conversation.set("messages", messages);
  await conversation.save();
  response.json({ chatId: String(conversation._id), role: "assistant", content });
}));

learningRouter.get("/notes", asyncHandler(async (request, response) => {
  const page = Math.max(1, Number(request.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(request.query.limit) || 50));
  const filter: Record<string, unknown> = { userId: request.user!.sub };
  if (typeof request.query.subjectId === "string" && request.query.subjectId.trim()) {
    filter.subjectId = parseObjectId(request.query.subjectId.trim());
  }
  const notes = await NoteModel.find(filter)
    .select("-fileData")
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .lean();
  const compactNotes = notes.map((note) => (
    note.mimeType === "application/pdf" && typeof note.content === "string" && note.content.length > 1500
      ? { ...note, content: note.content.slice(0, 1500) }
      : note
  ));
  response.json({ data: compactNotes, page, limit });
}));

learningRouter.get("/notes/:id", asyncHandler(async (request, response) => {
  const note = await NoteModel.findOne({
    _id: parseObjectId(routeParam(request.params.id)),
    userId: request.user!.sub,
  }).select("-fileData").lean();
  if (!note) throw new HttpError(404, "Note not found", "NOT_FOUND");
  response.json(note);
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
    const signature = file.buffer.subarray(0, 5).toString("ascii");
    if (signature !== "%PDF-") throw new HttpError(400, "The uploaded file is not a valid PDF.", "INVALID_PDF");

    let extractedContent = "";
    let pageCount: number | undefined;
    let contentHash: string | undefined;
    let truncated = false;
    let extractionError: string | undefined;
    let processingStatus: "uploaded" | "failed" = "uploaded";

    try {
      const extracted = await extractPdfText(file.buffer);
      extractedContent = extracted.text;
      pageCount = extracted.pageCount;
      contentHash = extracted.contentHash;
      truncated = extracted.truncated;
    } catch (error) {
      if (error instanceof HttpError && error.code === "SCANNED_OR_EMPTY_PDF") {
        extractionError = error.message;
        processingStatus = "failed";
      } else {
        throw error;
      }
    }

    const note = await NoteModel.create({
      userId: request.user!.sub,
      subjectId,
      title,
      content: extractedContent,
      originalName: basename(file.originalname).replace(/[\r\n"]/g, "_").slice(0, 255),
      storedName: `${randomUUID()}.pdf`,
      fileData: file.buffer,
      mimeType: "application/pdf",
      fileSize: file.size,
      pageCount,
      contentHash,
      truncated,
      extractionError,
      processingStatus,
    });
    response.status(201).json(note);
  } catch (error) {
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
  }).select("+fileData");
  if (!note) throw new HttpError(404, "Note not found", "NOT_FOUND");
  if (note.mimeType !== "application/pdf") throw new HttpError(404, "This note has no attached file.", "FILE_NOT_FOUND");
  response.setHeader("Cache-Control", "private, max-age=3600");
  const storedBuffer = normalizeStoredBuffer(note.fileData);
  if (storedBuffer) {
    response.type("application/pdf").send(storedBuffer);
    return;
  }
  const filePath = await findStoredNotePath(note.storedName);
  if (!filePath) throw new HttpError(404, "The attached file is missing from storage.", "FILE_NOT_FOUND");
  response.type("application/pdf").sendFile(filePath);
}));

function normalizeStoredBuffer(raw: unknown): Buffer | null {
  if (!raw) return null;
  if (Buffer.isBuffer(raw)) return raw.length > 0 ? raw : null;
  if (raw instanceof Uint8Array) return raw.byteLength > 0 ? Buffer.from(raw) : null;
  if (typeof raw === "object" && "buffer" in raw) {
    const inner = (raw as { buffer: unknown }).buffer;
    if (Buffer.isBuffer(inner)) return inner.length > 0 ? inner : null;
    if (inner instanceof Uint8Array) return inner.byteLength > 0 ? Buffer.from(inner) : null;
  }
  return null;
}

async function loadPdfBufferForNote(note: { fileData?: unknown; storedName: string }): Promise<Buffer> {
  const storedBuffer = normalizeStoredBuffer(note.fileData);
  if (storedBuffer) return storedBuffer;
  const filePath = await findStoredNotePath(note.storedName);
  if (!filePath) throw new HttpError(404, "The attached PDF file is missing from storage.", "FILE_NOT_FOUND");
  return readFile(filePath);
}

learningRouter.post("/notes/:id/extract", asyncHandler(async (request, response) => {
  const force = Boolean((request.body as { force?: boolean } | undefined)?.force);
  const note = await NoteModel.findOne({
    _id: parseObjectId(routeParam(request.params.id)),
    userId: request.user!.sub,
  }).select("+fileData");
  if (!note) throw new HttpError(404, "Note not found", "NOT_FOUND");
  if (note.mimeType !== "application/pdf") {
    throw new HttpError(400, "Text extraction is only supported for PDF notes.", "NOT_A_PDF");
  }
  if (!force && note.content?.trim()) {
    response.json({ note: note.toJSON(), cached: true });
    return;
  }

  const buffer = await loadPdfBufferForNote(note);
  try {
    const extracted = await extractPdfText(buffer);
    note.content = extracted.text;
    note.pageCount = extracted.pageCount;
    note.contentHash = extracted.contentHash;
    note.truncated = extracted.truncated;
    note.extractionError = undefined;
    if (note.processingStatus === "failed") note.processingStatus = "uploaded";
    await note.save();
    response.json({ note: note.toJSON(), cached: false });
  } catch (error) {
    if (error instanceof HttpError) {
      note.extractionError = error.message;
      if (!note.summary) note.processingStatus = "failed";
      await note.save();
    }
    throw error;
  }
}));

learningRouter.post("/notes/:id/study-guide", asyncHandler(async (request, response) => {
  const input = z.object({
    regenerate: z.boolean().optional(),
  }).parse(request.body ?? {});

  const userId = request.user!.sub;
  const note = await NoteModel.findOne({
    _id: parseObjectId(routeParam(request.params.id)),
    userId,
  }).select("+fileData");
  if (!note) throw new HttpError(404, "Note not found", "NOT_FOUND");

  if (!input.regenerate && note.summary?.trim() && note.processingStatus === "ready") {
    response.json({ note: note.toJSON(), cached: true });
    return;
  }

  if (note.processingStatus === "processing") {
    throw new HttpError(409, "A study guide is already being generated for this note.", "ALREADY_PROCESSING");
  }

  const previousStatus = note.processingStatus;
  const previousSummary = note.summary;
  note.processingStatus = "processing";
  await note.save();

  try {
    if (note.mimeType === "application/pdf" && !note.content?.trim()) {
      const buffer = await loadPdfBufferForNote(note);
      const extracted = await extractPdfText(buffer);
      note.content = extracted.text;
      note.pageCount = extracted.pageCount;
      note.contentHash = extracted.contentHash;
      note.truncated = extracted.truncated;
      note.extractionError = undefined;
    }

    const sourceText = note.content?.trim() ?? "";
    if (!sourceText) {
      throw new HttpError(422, "This note has no extractable text to generate a study guide.", "EMPTY_CONTENT");
    }

    const subject = note.subjectId
      ? await SubjectModel.findOne({ _id: note.subjectId, userId }).select("name").lean<{ name?: string } | null>()
      : null;

    const { summary } = await generateStructuredStudyGuide({
      title: note.title || note.originalName,
      subjectName: subject?.name ?? "General",
      text: sourceText,
      truncated: Boolean(note.truncated),
      callModel: generateLanguageModelText,
    });

    note.summary = summary;
    note.processingStatus = "ready";
    note.extractionError = undefined;
    await note.save();
    response.json({ note: note.toJSON(), cached: false });
  } catch (error) {
    note.processingStatus = previousSummary?.trim() ? "ready" : (previousStatus === "ready" ? "ready" : "failed");
    if (error instanceof HttpError && error.code === "SCANNED_OR_EMPTY_PDF") {
      note.extractionError = error.message;
    }
    await note.save().catch(() => undefined);
    throw error;
  }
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
  response.json({ data: await listAccounts() });
}));

app.use(errorHandler);

export default app;
