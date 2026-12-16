import dotenv from "dotenv";
import { resolve } from "node:path";
import { z } from "zod";

dotenv.config({
  path: [
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "../../.env"),
  ],
});

const developmentJwtSecret = "local-development-secret-change-me-32-characters";
const configSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().trim().url().default("http://localhost:5173"),
  MONGODB_URI: z.string().trim().min(1).default("mongodb://127.0.0.1:27017/studysync"),
  JWT_SECRET: z.string().trim().min(32).default(developmentJwtSecret),
  JWT_EXPIRES_IN: z
    .string()
    .trim()
    .transform((value) => (value || "24h").toLowerCase())
    .refine((value): value is `${number}${"s" | "m" | "h" | "d"}` => /^\d+(s|m|h|d)$/.test(value), {
      message: "JWT_EXPIRES_IN must be a duration such as 15m, 1h, or 24h.",
    })
    .default("24h"),
  UPLOAD_DIR: z.string().trim().default("uploads"),
  GEMINI_API_KEY: z.string().trim().default(""),
  GEMINI_MODEL: z.string().trim().transform((value) => value || "gemini-2.5-flash"),
  LLM_API_BASE_URL: z.string().trim().default(""),
  LLM_API_KEY: z.string().trim().default(""),
  LLM_MODEL: z.string().trim().default(""),
}).superRefine((value, context) => {
  if (value.NODE_ENV === "production") {
    if (value.JWT_SECRET === developmentJwtSecret) {
      context.addIssue({
        code: "custom",
        path: ["JWT_SECRET"],
        message: "Set a unique JWT_SECRET of at least 32 characters in production.",
      });
    }
    if (/^mongodb:\/\/(127\.0\.0\.1|localhost)(:|\/)/i.test(value.MONGODB_URI)) {
      context.addIssue({
        code: "custom",
        path: ["MONGODB_URI"],
        message: "Set MONGODB_URI to the MongoDB Atlas connection string in production.",
      });
    }
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/i.test(value.WEB_ORIGIN)) {
      context.addIssue({
        code: "custom",
        path: ["WEB_ORIGIN"],
        message: "Set WEB_ORIGIN to the deployed frontend origin in production.",
      });
    }
  }

  const llmSettings = [value.LLM_API_BASE_URL, value.LLM_API_KEY, value.LLM_MODEL];
  if (!value.GEMINI_API_KEY && llmSettings.some(Boolean) && !llmSettings.every(Boolean)) {
    context.addIssue({
      code: "custom",
      path: ["LLM_API_BASE_URL"],
      message: "Set LLM_API_BASE_URL, LLM_API_KEY, and LLM_MODEL together, or leave all three empty.",
    });
  }
  if (value.LLM_API_BASE_URL) {
    try {
      new URL(value.LLM_API_BASE_URL);
    } catch {
      context.addIssue({
        code: "custom",
        path: ["LLM_API_BASE_URL"],
        message: "LLM_API_BASE_URL must be a valid URL.",
      });
    }
  }
});

const parsedConfig = configSchema.safeParse(process.env);
if (!parsedConfig.success) {
  console.error("Invalid backend environment configuration:", parsedConfig.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  })));
  throw new Error(`Invalid backend environment configuration: ${parsedConfig.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
}

export const config = parsedConfig.data;
