import mongoose from "mongoose";
import { app } from "./app.js";
import { config } from "./config.js";
import { connectToDatabase } from "./database.js";

async function start() {
  await connectToDatabase();
  const server = app.listen(config.API_PORT, () => {
    console.log(`StudySync API listening on http://localhost:${config.API_PORT}`);
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => {
      void mongoose.disconnect().then(() => process.exit(0)).catch((error: unknown) => {
        console.error("Failed to close the MongoDB connection", error);
        process.exitCode = 1;
      });
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error: unknown) => {
  console.error("Failed to start StudySync API", error);
  process.exitCode = 1;
});
