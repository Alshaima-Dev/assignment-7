-- CreateEnum
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'USER',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "user_id" INTEGER NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "replaced_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_replaced_by_id_key" ON "refresh_tokens"("replaced_by_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_id_fkey" FOREIGN KEY ("replaced_by_id") REFERENCES "refresh_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Added by hand: CHECK constraints that Prisma's schema language cannot express.
-- They repeat the API's rules so that rows written outside the API follow them too.

-- Emails are stored normalized (trimmed, lower-case) and are never blank.
ALTER TABLE "users" ADD CONSTRAINT "users_email_normalized"
    CHECK ("email" = lower(btrim("email")) AND length("email") > 0);

-- Password hashes are bcrypt strings ($2a$/$2b$/$2y$ + cost + 53 chars), never plaintext.
ALTER TABLE "users" ADD CONSTRAINT "users_password_hash_bcrypt"
    CHECK ("password_hash" ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$');

-- Token hashes are lower-case hex SHA-256 digests.
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_token_hash_sha256"
    CHECK ("token_hash" ~ '^[0-9a-f]{64}$');

-- A token must expire after it is created, and a token cannot replace itself.
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_expires_after_created"
    CHECK ("expires_at" > "created_at");
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_not_self_replaced"
    CHECK ("replaced_by_id" IS NULL OR "replaced_by_id" <> "id");
