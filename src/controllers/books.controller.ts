import type { RequestHandler } from "express";
import { ApiError } from "../middleware/error-handler.js";
import { bookIdSchema, createBookSchema, updateBookSchema } from "../models/book.js";
import * as booksService from "../services/books.service.js";

// Express 5 forwards rejected promises from async handlers to the error
// middleware, so validation and database errors reach errorHandler.

export const listBooks: RequestHandler = async (_request, response) => {
  response.json(await booksService.listBooks());
};

export const getBook: RequestHandler = async (request, response) => {
  const id = bookIdSchema.parse(request.params.id);
  const book = await booksService.getBook(id);
  if (!book) throw new ApiError(404, "Book not found");

  response.json(book);
};

export const createBook: RequestHandler = async (request, response) => {
  const input = createBookSchema.parse(request.body);
  const book = await booksService.createBook(input);
  response.location(`/api/books/${book.id}`).status(201).json(book);
};

export const updateBook: RequestHandler = async (request, response) => {
  const id = bookIdSchema.parse(request.params.id);
  const input = updateBookSchema.parse(request.body);
  const book = await booksService.updateBook(id, input);
  if (!book) throw new ApiError(404, "Book not found");

  response.json(book);
};

export const deleteBook: RequestHandler = async (request, response) => {
  const id = bookIdSchema.parse(request.params.id);
  if (!(await booksService.deleteBook(id))) throw new ApiError(404, "Book not found");

  response.status(204).end();
};
