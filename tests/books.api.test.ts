// Regression tests for the Book API from Assignment 6. The assertions are the
// same as before (validation, response bodies, status codes, Location header,
// database rows); the only change is that every request now sends an ADMIN
// access token, because the book endpoints require authentication.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { prisma } from "../src/db/prisma.js";
import { TestContext } from "./helpers.js";

const ctx = new TestContext();
let token: string;

const request = (method: string, path: string, body?: unknown, rawBody?: string) =>
  ctx.request(method, path, {
    token,
    ...(body !== undefined ? { body } : {}),
    ...(rawBody !== undefined ? { rawBody } : {}),
  });

const createBook = (fields: Record<string, unknown>) => ctx.createBook(token, fields);

before(async () => {
  await ctx.start();
  token = (await ctx.login(await ctx.createAdmin())).accessToken;
});
after(() => ctx.stop());

describe("GET /health", () => {
  test("returns 200 with status ok (no token needed)", async () => {
    const result = await ctx.request("GET", "/health");
    assert.equal(result.status, 200);
    assert.deepEqual(result.json, { status: "ok" });
  });
});

describe("POST /api/books", () => {
  test("creates a book, trims text, sets Location and stores the row in PostgreSQL", async () => {
    const result = await request("POST", "/api/books", {
      title: "  The Pragmatic Programmer  ",
      author: "Andrew Hunt",
      genre: "Software",
      available: true,
    });
    assert.equal(result.status, 201);
    const book = result.json as { id: number };
    ctx.bookIds.add(book.id);

    assert.ok(Number.isInteger(book.id) && book.id > 0);
    assert.deepEqual(result.json, {
      id: book.id,
      title: "The Pragmatic Programmer",
      author: "Andrew Hunt",
      genre: "Software",
      available: true,
    });
    assert.equal(result.headers.get("location"), `/api/books/${book.id}`);

    // Read the row straight from the database, not through the API.
    const row = await prisma.book.findUnique({ where: { id: book.id } });
    assert.deepEqual(row, result.json);
  });

  test("rejects a missing field, a blank title, a wrong type and an extra id", async () => {
    const result = await request("POST", "/api/books", {
      title: "   ",
      genre: "Fantasy",
      available: "yes",
      id: 99,
    });
    assert.equal(result.status, 400);
    const body = result.json as { error: { message: string; details: { path: unknown[] }[] } };
    assert.equal(body.error.message, "Invalid input");
    const paths = body.error.details.map((detail) => detail.path.join("."));
    assert.ok(paths.includes("title"));
    assert.ok(paths.includes("author"));
    assert.ok(paths.includes("available"));
    assert.ok(paths.includes(""), "unknown key id is reported at the root");
  });

  test("rejects malformed JSON with 400 Invalid request", async () => {
    const result = await request("POST", "/api/books", undefined, '{"title":');
    assert.equal(result.status, 400);
    assert.deepEqual(result.json, { error: { message: "Invalid request" } });
  });

  test("does not insert anything when validation fails", async () => {
    const before = await prisma.book.count();
    await request("POST", "/api/books", { title: "Only a title" });
    assert.equal(await prisma.book.count(), before);
  });
});

describe("GET /api/books", () => {
  test("returns an array ordered by id that contains the created books", async () => {
    const first = await createBook({ title: "List A", author: "Tester", genre: "Test", available: true });
    const second = await createBook({ title: "List B", author: "Tester", genre: "Test", available: false });

    const result = await request("GET", "/api/books");
    assert.equal(result.status, 200);
    assert.ok(Array.isArray(result.json));
    const books = result.json as { id: number }[];
    const ids = books.map((book) => book.id);
    assert.ok(ids.includes(first.id) && ids.includes(second.id));
    assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
  });
});

describe("GET /api/books/:id", () => {
  test("returns one book", async () => {
    const book = await createBook({ title: "Dune", author: "Frank Herbert", genre: "Sci-Fi", available: true });
    const result = await request("GET", `/api/books/${book.id}`);
    assert.equal(result.status, 200);
    assert.deepEqual(result.json, book);
  });

  for (const badId of ["abc", "0", "-1", "1.5", "1e3"]) {
    test(`returns 400 for invalid id "${badId}"`, async () => {
      const result = await request("GET", `/api/books/${badId}`);
      assert.equal(result.status, 400);
      assert.equal((result.json as { error: { message: string } }).error.message, "Invalid input");
    });
  }

  test("returns 404 for an id that does not exist", async () => {
    const result = await request("GET", "/api/books/2147483647");
    assert.equal(result.status, 404);
    assert.deepEqual(result.json, { error: { message: "Book not found" } });
  });

  test("returns 404 (not 500) for a valid id above the INTEGER column range", async () => {
    const result = await request("GET", "/api/books/9007199254740991");
    assert.equal(result.status, 404);
    assert.deepEqual(result.json, { error: { message: "Book not found" } });
  });
});

describe("PATCH /api/books/:id", () => {
  test("updates only the fields that were sent and saves them in PostgreSQL", async () => {
    const book = await createBook({ title: "Emma", author: "Jane Austen", genre: "Classic", available: true });
    const result = await request("PATCH", `/api/books/${book.id}`, { available: false, genre: " Romance " });
    assert.equal(result.status, 200);
    assert.deepEqual(result.json, { ...book, available: false, genre: "Romance" });

    const row = await prisma.book.findUnique({ where: { id: book.id } });
    assert.deepEqual(row, result.json);
  });

  test("rejects an empty body, a blank field, a wrong type and an extra field", async () => {
    const book = await createBook({ title: "Patch Me", author: "Tester", genre: "Test", available: true });
    for (const body of [{}, { title: "" }, { available: "no" }, { id: 5 }]) {
      const result = await request("PATCH", `/api/books/${book.id}`, body);
      assert.equal(result.status, 400, JSON.stringify(body));
      assert.equal((result.json as { error: { message: string } }).error.message, "Invalid input");
    }
    const row = await prisma.book.findUnique({ where: { id: book.id } });
    assert.deepEqual(row, book, "the stored book did not change");
  });

  test("returns 400 for an invalid id and 404 for a missing book", async () => {
    assert.equal((await request("PATCH", "/api/books/abc", { available: true })).status, 400);
    const missing = await request("PATCH", "/api/books/2147483647", { available: true });
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.json, { error: { message: "Book not found" } });
  });
});

describe("DELETE /api/books/:id", () => {
  test("deletes a book with 204 and an empty body, then the book is gone", async () => {
    const book = await createBook({ title: "Delete Me", author: "Tester", genre: "Test", available: true });

    const result = await request("DELETE", `/api/books/${book.id}`);
    assert.equal(result.status, 204);
    assert.equal(result.text, "");
    assert.equal(await prisma.book.findUnique({ where: { id: book.id } }), null);

    const again = await request("DELETE", `/api/books/${book.id}`);
    assert.equal(again.status, 404);
    assert.equal((await request("GET", `/api/books/${book.id}`)).status, 404);
  });

  test("does not reuse a deleted id", async () => {
    const first = await createBook({ title: "Id A", author: "Tester", genre: "Test", available: true });
    await request("DELETE", `/api/books/${first.id}`);
    const second = await createBook({ title: "Id B", author: "Tester", genre: "Test", available: true });
    assert.ok(second.id > first.id);
  });

  test("returns 400 for an invalid id", async () => {
    assert.equal((await request("DELETE", "/api/books/0")).status, 400);
  });
});

describe("unknown routes", () => {
  test("return 404 Route not found", async () => {
    const result = await ctx.request("GET", "/api/unknown");
    assert.equal(result.status, 404);
    assert.deepEqual(result.json, { error: { message: "Route not found" } });
  });
});
