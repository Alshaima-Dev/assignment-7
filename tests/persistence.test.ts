// Restarts the real server process and checks that users, books and refresh
// tokens are still there: everything lives in PostgreSQL, not in memory.

import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { after, test } from "node:test";
import { disconnectDatabase, prisma } from "../src/db/prisma.js";
import { hashPassword } from "../src/utils/password.js";

const PASSWORD = "Persist-pass-7";
let child: ChildProcess | undefined;
const created = { userIds: [] as number[], bookIds: [] as number[] };

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as { port: number };
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

/** Starts `src/server.ts` in a new Node process and waits for "Server listening". */
async function startServer(port: number): Promise<ChildProcess> {
  const proc = spawn(process.execPath, ["--env-file-if-exists=.env", "--import", "tsx", "src/server.ts"], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start")), 20_000);
    proc.stdout!.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("Server listening")) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.once("exit", (code) => reject(new Error(`server exited with code ${code}`)));
  });
  return proc;
}

async function stopServer(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null) return;
  const exited = new Promise<void>((resolve) => proc.once("exit", () => resolve()));
  proc.kill();
  await exited;
}

async function call(port: number, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

after(async () => {
  if (child) await stopServer(child);
  await prisma.book.deleteMany({ where: { id: { in: created.bookIds } } });
  await prisma.user.deleteMany({ where: { id: { in: created.userIds } } });
  await disconnectDatabase();
});

test("users, books and refresh tokens survive a server restart", async () => {
  const port = await freePort();
  const adminEmail = `test-persist-admin-${randomUUID()}@example.com`;
  const admin = await prisma.user.create({
    data: { email: adminEmail, passwordHash: await hashPassword(PASSWORD), role: "ADMIN" },
  });
  created.userIds.push(admin.id);

  // First server process: register a user, log in as admin, create a book.
  child = await startServer(port);
  const userEmail = `test-persist-user-${randomUUID()}@example.com`;
  const registered = await call(port, "POST", "/api/auth/register", { email: userEmail, password: PASSWORD });
  assert.equal(registered.status, 201);
  created.userIds.push(registered.json.user.id);

  const adminLogin = await call(port, "POST", "/api/auth/login", { email: adminEmail, password: PASSWORD });
  assert.equal(adminLogin.status, 200);
  const book = await call(port, "POST", "/api/books", {
    title: "Persistence Check", author: "Tester", genre: "Test", available: true,
  }, adminLogin.json.accessToken);
  assert.equal(book.status, 201);
  created.bookIds.push(book.json.id);

  await stopServer(child);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/health`), "the first server is really down");

  // Second server process: the same data is still there.
  child = await startServer(port);
  const userLogin = await call(port, "POST", "/api/auth/login", { email: userEmail, password: PASSWORD });
  assert.equal(userLogin.status, 200, "the registered user can still log in");

  const read = await call(port, "GET", `/api/books/${book.json.id}`, undefined, userLogin.json.accessToken);
  assert.equal(read.status, 200);
  assert.deepEqual(read.json, book.json);

  // A refresh token issued by the first process works in the second one,
  // and an access token from before the restart is still valid until it expires.
  const refreshed = await call(port, "POST", "/api/auth/refresh", { refreshToken: adminLogin.json.refreshToken });
  assert.equal(refreshed.status, 200);
  const oldAccess = await call(port, "GET", "/api/books", undefined, adminLogin.json.accessToken);
  assert.equal(oldAccess.status, 200);
});
