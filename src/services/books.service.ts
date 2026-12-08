import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../db/prisma.js";
import type { Book, CreateBook, UpdateBook } from "../models/book.js";

// The books.id column is a PostgreSQL INTEGER (SERIAL). The API accepts any
// safe positive integer, so a larger ID cannot exist: treat it as "not found"
// instead of sending an out-of-range value to the database.
const MAX_DB_ID = 2_147_483_647;

const isStorableId = (id: number): boolean => id <= MAX_DB_ID;

const isRecordNotFound = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";

export async function listBooks(): Promise<Book[]> {
  return prisma.book.findMany({ orderBy: { id: "asc" } });
}

export async function getBook(id: number): Promise<Book | undefined> {
  if (!isStorableId(id)) return undefined;

  const book = await prisma.book.findUnique({ where: { id } });
  return book ?? undefined;
}

export async function createBook(input: CreateBook): Promise<Book> {
  return prisma.book.create({ data: input });
}

export async function updateBook(id: number, input: UpdateBook): Promise<Book | undefined> {
  if (!isStorableId(id)) return undefined;

  // Copy only the fields that were sent, so PATCH keeps the others as they are.
  const data: Prisma.BookUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.author !== undefined) data.author = input.author;
  if (input.genre !== undefined) data.genre = input.genre;
  if (input.available !== undefined) data.available = input.available;

  try {
    return await prisma.book.update({ where: { id }, data });
  } catch (error) {
    if (isRecordNotFound(error)) return undefined;
    throw error;
  }
}

export async function deleteBook(id: number): Promise<boolean> {
  if (!isStorableId(id)) return false;

  const { count } = await prisma.book.deleteMany({ where: { id } });
  return count > 0;
}
