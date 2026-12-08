-- CreateTable
CREATE TABLE "books" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "genre" TEXT NOT NULL,
    "available" BOOLEAN NOT NULL,

    CONSTRAINT "books_pkey" PRIMARY KEY ("id")
);

-- Extra integrity rules that Prisma's schema language cannot express.
-- They mirror the Zod rules: text fields are trimmed and must not be blank.
ALTER TABLE "books"
    ADD CONSTRAINT "books_title_not_blank"  CHECK (length(btrim("title"))  > 0),
    ADD CONSTRAINT "books_author_not_blank" CHECK (length(btrim("author")) > 0),
    ADD CONSTRAINT "books_genre_not_blank"  CHECK (length(btrim("genre"))  > 0);
