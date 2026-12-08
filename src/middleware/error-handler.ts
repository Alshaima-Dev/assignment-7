import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { Prisma } from "../generated/prisma/client.js";

/** Server-side log line. Prisma errors are reduced to their class and code. */
function describeForLog(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return `Database error ${error.code} (${error.name})`;
  }
  if (
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientRustPanicError ||
    error instanceof Prisma.PrismaClientUnknownRequestError ||
    error instanceof Prisma.PrismaClientValidationError
  ) {
    return `Database error (${error.name})`;
  }
  return error;
}

/**
 * An error with a known HTTP status and a message that is safe to show the client.
 * 401: not authenticated, 403: authenticated but not allowed, 409: conflict.
 */
export class ApiError extends Error {
  constructor(public readonly status: 400 | 401 | 403 | 404 | 409, message: string) {
    super(message);
  }
}

export const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiError) {
    response.status(error.status).json({ error: { message: error.message } });
    return;
  }

  if (error instanceof ZodError) {
    response.status(400).json({
      error: {
        message: "Invalid input",
        details: error.issues.map(({ path, message }) => ({ path, message })),
      },
    });
    return;
  }

  // Express and its JSON parser mark malformed requests with a 4xx status.
  if (
    error instanceof Error &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status >= 400 &&
    error.status < 500
  ) {
    response.status(400).json({ error: { message: "Invalid request" } });
    return;
  }

  // Database errors (connection lost, constraint violated, timeout) and any other
  // unexpected error get the same general 500 response. Details such as SQL,
  // host names or credentials are never sent to the client.
  console.error(describeForLog(error));
  response.status(500).json({ error: { message: "Internal server error" } });
};
