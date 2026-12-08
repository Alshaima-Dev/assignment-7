// Integration tests for role-based authorization on the book endpoints.
//
// Policy:  GET /api/books, GET /api/books/:id         USER, ADMIN
//          POST, PATCH /:id, DELETE /:id             ADMIN only
//          no or invalid token                       401
//          valid token, role not allowed             403

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { prisma } from "../src/db/prisma.js";
import { TestContext, type Tokens } from "./helpers.js";

const ctx = new TestContext();
let user: Tokens;
let admin: Tokens;
let bookId: number;

const newBook = { title: "Authz Book", author: "Tester", genre: "Test", available: true };

before(async () => {
  await ctx.start();
  user = await ctx.login(await ctx.registerUser("authz-user"));
  admin = await ctx.login(await ctx.createAdmin());
  bookId = (await ctx.createBook(admin.accessToken, newBook)).id;
});
after(() => ctx.stop());

describe("unauthenticated requests", () => {
  test("every book endpoint returns 401 without a token", async () => {
    const calls: [string, string, unknown?][] = [
      ["GET", "/api/books"],
      ["GET", `/api/books/${bookId}`],
      ["POST", "/api/books", newBook],
      ["PATCH", `/api/books/${bookId}`, { available: false }],
      ["DELETE", `/api/books/${bookId}`],
    ];
    for (const [method, path, body] of calls) {
      const result = await ctx.request(method, path, body === undefined ? {} : { body });
      assert.equal(result.status, 401, `${method} ${path}`);
      assert.deepEqual(result.json, { error: { message: "Authentication required" } });
    }
    // Nothing changed.
    const row = await prisma.book.findUniqueOrThrow({ where: { id: bookId } });
    assert.equal(row.available, true);
  });

  test("authentication is checked before validation (401, not 400)", async () => {
    assert.equal((await ctx.request("GET", "/api/books/abc")).status, 401);
    assert.equal((await ctx.request("POST", "/api/books", { body: {} })).status, 401);
  });

  test("public endpoints stay public", async () => {
    assert.equal((await ctx.request("GET", "/health")).status, 200);
    // Register, login and refresh answer without a token (here: 400 for an empty body, not 401).
    for (const path of ["/api/auth/register", "/api/auth/login", "/api/auth/refresh"]) {
      assert.equal((await ctx.request("POST", path, { body: {} })).status, 400, path);
    }
  });
});

describe("USER role", () => {
  test("can list books and read one book", async () => {
    const list = await ctx.request("GET", "/api/books", { token: user.accessToken });
    assert.equal(list.status, 200);
    assert.ok((list.json as { id: number }[]).some((book) => book.id === bookId));

    const one = await ctx.request("GET", `/api/books/${bookId}`, { token: user.accessToken });
    assert.equal(one.status, 200);
    assert.deepEqual(one.json, { id: bookId, ...newBook });
  });

  test("cannot create a book (403) and nothing is inserted", async () => {
    const before = await prisma.book.count();
    const result = await ctx.request("POST", "/api/books", { token: user.accessToken, body: newBook });
    assert.equal(result.status, 403);
    assert.deepEqual(result.json, { error: { message: "Insufficient permissions" } });
    assert.equal(await prisma.book.count(), before);
  });

  test("cannot update a book (403) and the book is unchanged", async () => {
    const result = await ctx.request("PATCH", `/api/books/${bookId}`, {
      token: user.accessToken,
      body: { available: false },
    });
    assert.equal(result.status, 403);
    assert.deepEqual(result.json, { error: { message: "Insufficient permissions" } });
    assert.equal((await prisma.book.findUniqueOrThrow({ where: { id: bookId } })).available, true);
  });

  test("cannot delete a book (403) and the book still exists", async () => {
    const result = await ctx.request("DELETE", `/api/books/${bookId}`, { token: user.accessToken });
    assert.equal(result.status, 403);
    assert.deepEqual(result.json, { error: { message: "Insufficient permissions" } });
    assert.ok(await prisma.book.findUnique({ where: { id: bookId } }));
  });

  test("gets 403 (not 400) for a write with an invalid body", async () => {
    const result = await ctx.request("POST", "/api/books", { token: user.accessToken, body: {} });
    assert.equal(result.status, 403);
  });
});

describe("ADMIN role", () => {
  test("can create, read, list, update and delete a book", async () => {
    const created = await ctx.request("POST", "/api/books", {
      token: admin.accessToken,
      body: { title: "Admin CRUD", author: "Root", genre: "Ops", available: true },
    });
    assert.equal(created.status, 201);
    const book = created.json as { id: number };
    ctx.bookIds.add(book.id);
    assert.equal(created.headers.get("location"), `/api/books/${book.id}`);

    assert.equal((await ctx.request("GET", `/api/books/${book.id}`, { token: admin.accessToken })).status, 200);
    assert.equal((await ctx.request("GET", "/api/books", { token: admin.accessToken })).status, 200);

    const updated = await ctx.request("PATCH", `/api/books/${book.id}`, {
      token: admin.accessToken,
      body: { available: false },
    });
    assert.equal(updated.status, 200);
    assert.deepEqual(updated.json, { id: book.id, title: "Admin CRUD", author: "Root", genre: "Ops", available: false });

    const deleted = await ctx.request("DELETE", `/api/books/${book.id}`, { token: admin.accessToken });
    assert.equal(deleted.status, 204);
    assert.equal(await prisma.book.findUnique({ where: { id: book.id } }), null);
  });
});

describe("role changes", () => {
  test("a USER promoted to ADMIN gets admin rights after refreshing the token", async () => {
    const promoted = await ctx.registerUser("promoted");
    const tokens = await ctx.login(promoted);
    await prisma.user.update({ where: { id: promoted.id }, data: { role: "ADMIN" } });

    // The old access token still carries role USER.
    const before = await ctx.request("DELETE", `/api/books/${bookId}`, { token: tokens.accessToken });
    assert.equal(before.status, 403);

    const refreshed = await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: tokens.refreshToken } });
    assert.equal(refreshed.status, 200);
    const { accessToken } = refreshed.json as { accessToken: string };
    const created = await ctx.request("POST", "/api/books", {
      token: accessToken,
      body: { title: "Promoted", author: "New Admin", genre: "Test", available: true },
    });
    assert.equal(created.status, 201);
    ctx.bookIds.add((created.json as { id: number }).id);
  });
});
