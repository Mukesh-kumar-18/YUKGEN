import mongoose from "mongoose";
import { migrateMongoAccountsToSqlite } from "./accounts.js";
import { app } from "./app.js";
import { config } from "./config.js";

async function start() {
  await mongoose.connect(config.MONGODB_URI);
  await migrateMongoAccountsToSqlite();
  const server = app.listen(config.API_PORT, () => {
    console.log(`StudySync API listening on http://localhost:${config.API_PORT}`);
  });

  async function shutdown() {
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error: unknown) => {
  console.error("Failed to start StudySync API", error);
  process.exit(1);
});
