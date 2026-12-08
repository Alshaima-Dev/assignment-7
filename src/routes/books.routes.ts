import { Router } from "express";
import * as booksController from "../controllers/books.controller.js";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authorize.js";

const booksRouter = Router();

// Every book route needs a valid access token (401 otherwise).
booksRouter.use(authenticate);

// USER and ADMIN can read.
booksRouter.get("/", authorize("USER", "ADMIN"), booksController.listBooks);
booksRouter.get("/:id", authorize("USER", "ADMIN"), booksController.getBook);

// Only ADMIN can change the catalogue (403 for USER).
booksRouter.post("/", authorize("ADMIN"), booksController.createBook);
booksRouter.patch("/:id", authorize("ADMIN"), booksController.updateBook);
booksRouter.delete("/:id", authorize("ADMIN"), booksController.deleteBook);

export default booksRouter;
