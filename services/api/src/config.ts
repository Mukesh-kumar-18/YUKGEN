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
  WEB_ORIGIN: z.string().url().default("http://localhost:5173"),
  MONGODB_URI: z.string().min(1).default("mongodb://127.0.0.1:27017/studysync"),
  JWT_SECRET: z.string().min(32).default(developmentJwtSecret),
  JWT_EXPIRES_IN: z.enum(["15m", "1h", "24h"]).default("24h"),
  UPLOAD_DIR: z.string().default("uploads"),
  GEMINI_API_KEY: z.string().trim().default(""),
  GEMINI_MODEL: z.string().trim().transform((value) => value || "gemini-2.5-flash"),
  LLM_API_BASE_URL: z.string().default(""),
  LLM_API_KEY: z.string().default(""),
  LLM_MODEL: z.string().default(""),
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
  if (llmSettings.some(Boolean) && !llmSettings.every(Boolean)) {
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

export const config = configSchema.parse(process.env);
