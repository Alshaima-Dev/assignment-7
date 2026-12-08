import app from "./app.js";
import { connectDatabase, disconnectDatabase } from "./db/prisma.js";

const port = Number(process.env.PORT ?? 3000);

try {
  await connectDatabase();
} catch {
  // Do not print the error: a connection error can include the host or user name.
  console.error("Could not connect to PostgreSQL. Check DATABASE_URL and that the server is running.");
  process.exit(1);
}

const server = app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, closing the server`);

  server.close(async () => {
    await disconnectDatabase();
    console.log("Database connections closed");
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
