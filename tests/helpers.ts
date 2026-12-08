// Shared helpers for the integration tests. The tests use the real Express app,
// the real Prisma Client and the PostgreSQL database named in DATABASE_URL.
//
// Safety: nothing is truncated or reset. Every test file remembers the users
// and books it creates and deletes only those rows at the end.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import app from "../src/app.js";
import { disconnectDatabase, prisma } from "../src/db/prisma.js";
import type { Role } from "../src/generated/prisma/enums.js";
import { hashPassword } from "../src/utils/password.js";

export type JsonBody = Record<string, unknown> | unknown[] | null;

export interface TestResponse {
  status: number;
  headers: Headers;
  text: string;
  json: JsonBody;
}

export interface TestUser {
  id: number;
  email: string;
  password: string;
  role: Role;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export const TEST_PASSWORD = "Correct-horse-42";

export class TestContext {
  private server: Server | undefined;
  baseUrl = "";
  readonly userIds = new Set<number>();
  readonly bookIds = new Set<number>();

  async start(): Promise<void> {
    await prisma.$connect();
    this.server = app.listen(0);
    await new Promise<void>((resolve) => this.server!.once("listening", resolve));
    this.baseUrl = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await prisma.book.deleteMany({ where: { id: { in: [...this.bookIds] } } });
    // Refresh tokens are deleted with their user (ON DELETE CASCADE).
    await prisma.user.deleteMany({ where: { id: { in: [...this.userIds] } } });
    // fetch keeps sockets alive; close them so server.close() does not wait for them.
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()) ?? resolve());
    await disconnectDatabase();
  }

  async request(
    method: string,
    path: string,
    options: { body?: unknown; rawBody?: string; token?: string; authorization?: string } = {},
  ): Promise<TestResponse> {
    const headers: Record<string, string> = {};
    const init: RequestInit = { method, headers };
    if (options.body !== undefined || options.rawBody !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = options.rawBody ?? JSON.stringify(options.body);
    }
    if (options.token !== undefined) headers.Authorization = `Bearer ${options.token}`;
    if (options.authorization !== undefined) headers.Authorization = options.authorization;

    const response = await fetch(`${this.baseUrl}${path}`, init);
    const text = await response.text();
    const json = (text ? JSON.parse(text) : null) as JsonBody;
    return { status: response.status, headers: response.headers, text, json };
  }

  /** A unique email for one test, so tests never collide with each other or with real data. */
  uniqueEmail(label = "user"): string {
    return `test-${label}-${randomUUID()}@example.com`;
  }

  /** Registers a USER through the public API. */
  async registerUser(label = "user"): Promise<TestUser> {
    const email = this.uniqueEmail(label);
    const result = await this.request("POST", "/api/auth/register", { body: { email, password: TEST_PASSWORD } });
    assert.equal(result.status, 201, result.text);
    const { user } = result.json as { user: { id: number; role: Role } };
    this.userIds.add(user.id);
    return { id: user.id, email, password: TEST_PASSWORD, role: user.role };
  }

  /**
   * Creates an ADMIN directly in the database, the way scripts/create-admin.ts
   * does. The public API cannot create admins.
   */
  async createAdmin(): Promise<TestUser> {
    const email = this.uniqueEmail("admin");
    const admin = await prisma.user.create({
      data: { email, passwordHash: await hashPassword(TEST_PASSWORD), role: "ADMIN" },
    });
    this.userIds.add(admin.id);
    return { id: admin.id, email, password: TEST_PASSWORD, role: "ADMIN" };
  }

  async login(user: { email: string; password: string }): Promise<Tokens> {
    const result = await this.request("POST", "/api/auth/login", { body: { email: user.email, password: user.password } });
    assert.equal(result.status, 200, result.text);
    return result.json as unknown as Tokens;
  }

  /** Creates a book as an admin and remembers it for cleanup. */
  async createBook(adminToken: string, fields: Record<string, unknown>): Promise<{ id: number } & Record<string, unknown>> {
    const result = await this.request("POST", "/api/books", { body: fields, token: adminToken });
    assert.equal(result.status, 201, result.text);
    const book = result.json as { id: number };
    this.bookIds.add(book.id);
    return book;
  }
}

export const errorMessage = (result: TestResponse): string =>
  (result.json as { error: { message: string } }).error.message;
