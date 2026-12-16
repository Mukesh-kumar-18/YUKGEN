import mongoose from "mongoose";
import { config } from "./config.js";

let connectionPromise: Promise<typeof mongoose> | undefined;

mongoose.connection.on("disconnected", () => {
  connectionPromise = undefined;
});

export function connectToDatabase(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) return Promise.resolve(mongoose);
  if (connectionPromise) return connectionPromise;

  const uri = config.MONGODB_URI;

  console.log("MONGODB_URI diagnostic:", {
    length: uri.length,
    startsWithMongo: uri.startsWith("mongodb://"),
    startsWithSrv: uri.startsWith("mongodb+srv://"),
    startsWithWhitespace: /^\s/.test(uri),
    startsWithQuote: /^["']/.test(uri),
    startsWithVariableName: /^MONGODB_URI\s*=/.test(uri),
  });

  connectionPromise = mongoose.connect(config.MONGODB_URI, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10_000,
  }).catch((error: unknown) => {
    connectionPromise = undefined;
    throw error;
  });

  return connectionPromise;
}
