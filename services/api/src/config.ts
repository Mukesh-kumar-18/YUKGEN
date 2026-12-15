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
  AUTH_DATABASE_PATH: z.string().default(""),
  JWT_SECRET: z.string().min(32).default(developmentJwtSecret),
  AI_SERVICE_URL: z.string().url().default("http://127.0.0.1:8000"),
  AI_SERVICE_TOKEN: z.string().min(16).default("local-development-ai-token"),
  UPLOAD_DIR: z.string().default("uploads"),
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
}).superRefine((config, context) => {
  if (config.NODE_ENV === "production" && config.JWT_SECRET === developmentJwtSecret) {
    context.addIssue({
      code: "custom",
      path: ["JWT_SECRET"],
      message: "Set a unique JWT_SECRET of at least 32 characters in production.",
    });
  }
});

export const config = configSchema.parse(process.env);
