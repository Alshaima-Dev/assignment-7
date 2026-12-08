import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

function readDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    // The message names the variable only, never its value.
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  }
  return url;
}

/**
 * One PrismaClient for the whole process. It owns a pg connection pool,
 * so creating a client per request would open new connections every time.
 */
export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: readDatabaseUrl() }),
});

/** Opens the pool early so a bad DATABASE_URL fails at startup, not on the first request. */
export async function connectDatabase(): Promise<void> {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
}

/** Closes every pooled connection. Call it once, when the server shuts down. */
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}
