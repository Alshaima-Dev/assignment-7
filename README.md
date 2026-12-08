# Secure Library API: JWT Authentication and Role-Based Authorization

**Core Istanbul: Assignment 7**

This REST API manages a library's books. It extends the [Assignment 6 API](https://github.com/Alshaima-Dev/assignment-6) (Express + TypeScript + PostgreSQL + Prisma) with **user accounts, bcrypt password hashing, JWT access and refresh tokens, authentication middleware and USER/ADMIN roles**. Everyone must sign in to see the catalogue, and only administrators can change it.

The Book endpoints, request bodies, validation rules, response bodies and status codes from Assignment 6 have not changed. The only change is that they now require an access token, and that writes require the ADMIN role.

---

## Contents

1. [Assignment requirements](#assignment-requirements)
2. [Technologies](#technologies)
3. [Architecture](#architecture)
4. [Database models and relationships](#database-models-and-relationships)
5. [Installation and setup](#installation-and-setup)
6. [Environment variables](#environment-variables)
7. [Prisma migration commands](#prisma-migration-commands)
8. [Creating an administrator](#creating-an-administrator)
9. [npm scripts](#npm-scripts)
10. [Authentication endpoints](#authentication-endpoints)
11. [Token lifecycle](#token-lifecycle)
12. [Password hashing](#password-hashing)
13. [Permission matrix](#permission-matrix)
14. [API examples](#api-examples)
15. [Postman collection](#postman-collection)
16. [Test and verification results](#test-and-verification-results)
17. [Security decisions](#security-decisions)
18. [Known limitations](#known-limitations)
19. [AI usage](#ai-usage)

---

## Assignment requirements

| # | Requirement | Status | Where |
|---|---|---|---|
| 1 | **User registration and login** | ✅ Done | `POST /api/auth/register`, `POST /api/auth/login`: [`auth.routes.ts`](src/routes/auth.routes.ts), [`auth.controller.ts`](src/controllers/auth.controller.ts), [`auth.service.ts`](src/services/auth.service.ts) |
| 2 | **Secure password storage with hashing** | ✅ Done | bcrypt, cost 12: [`utils/password.ts`](src/utils/password.ts). A database `CHECK` constraint only accepts bcrypt hashes. |
| 3 | **JWT access and refresh tokens** | ✅ Done | 15-minute access tokens, 7-day refresh tokens with rotation, reuse detection and revocation: [`utils/jwt.ts`](src/utils/jwt.ts), `POST /api/auth/refresh`, `POST /api/auth/logout` |
| 4 | **Authentication middleware** | ✅ Done | [`middleware/authenticate.ts`](src/middleware/authenticate.ts), typed `request.user` in [`types/express.d.ts`](src/types/express.d.ts) |
| 5 | **USER and ADMIN roles** | ✅ Done | `Role` enum in [`schema.prisma`](prisma/schema.prisma), default `USER`. Admins are created only with [`scripts/create-admin.ts`](scripts/create-admin.ts). |
| 6 | **Role-based authorization on endpoints** | ✅ Done | [`middleware/authorize.ts`](src/middleware/authorize.ts), applied in [`books.routes.ts`](src/routes/books.routes.ts). `401` without valid authentication, `403` for the wrong role. |
| 7 | **Test the authentication and authorization flows** | ✅ Done | 62 integration tests against PostgreSQL in [`tests/`](tests), plus Newman and manual curl runs: [`docs/verification.md`](docs/verification.md) |
| 8 | **Update the README and the Postman collection** | ✅ Done | This file and [`postman/library-api.postman_collection.json`](postman/library-api.postman_collection.json) (49 requests, 101 assertions) |

## Technologies

| Technology | Role |
|---|---|
| Node.js (≥ 22.18) and npm | Runtime and package manager |
| Express 5 | Routes and middleware. Errors thrown in `async` handlers reach the error middleware. |
| TypeScript 7 | Strict mode (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ES modules |
| PostgreSQL 19 | Stores books, users and refresh tokens (works with PostgreSQL 14+) |
| Prisma ORM 7.10.1 + `@prisma/adapter-pg` | Schema, migrations, type-safe database client |
| Zod 4 | Validates request bodies, IDs and environment variables |
| **bcryptjs 3** | Password hashing (pure JavaScript bcrypt, so no native build tools are needed on Windows) |
| **jsonwebtoken 9** | Signs and verifies JWTs (HS256) |
| `node:test` + `fetch` | Integration tests (built into Node) |
| Newman 6.2.3 | Runs the Postman collection from the command line (via `npx`, not installed in the project) |

## Architecture

The layers are the same as in Assignment 6: **Route → (Middleware) → Controller → Service → Prisma → PostgreSQL**. Authentication was added as new files next to the existing ones.

```text
assignment-7/
├── prisma/
│   ├── schema.prisma                         Book, User, RefreshToken models + Role enum
│   └── migrations/
│       ├── 20261208165109_init_books/        (from Assignment 6, unchanged)
│       └── 20261208174043_add_auth_users_refresh_tokens/
├── prisma.config.ts
├── scripts/
│   ├── create-admin.ts                       NEW  Creates/promotes an ADMIN from env variables
│   └── make-expired-token.ts                 NEW  Prints an expired token for the Postman "expired" test
├── src/
│   ├── app.ts                                CHANGED  mounts /api/auth, hides X-Powered-By
│   ├── server.ts
│   ├── config/auth.ts                        NEW  Reads and validates JWT settings at startup
│   ├── db/prisma.ts
│   ├── routes/
│   │   ├── auth.routes.ts                    NEW
│   │   └── books.routes.ts                   CHANGED  authenticate + authorize on every route
│   ├── controllers/
│   │   ├── auth.controller.ts                NEW
│   │   └── books.controller.ts
│   ├── services/
│   │   ├── auth.service.ts                   NEW  register, login, refresh (rotation), logout
│   │   └── books.service.ts
│   ├── models/
│   │   ├── book.ts
│   │   └── user.ts                           NEW  Zod schemas, PublicUser type
│   ├── middleware/
│   │   ├── authenticate.ts                   NEW  Bearer access token → request.user (401)
│   │   ├── authorize.ts                      NEW  Role check (403)
│   │   └── error-handler.ts                  CHANGED  ApiError also allows 401, 403, 409
│   ├── utils/
│   │   ├── password.ts                       NEW  bcrypt hash/verify
│   │   └── jwt.ts                            NEW  sign/verify access and refresh tokens
│   ├── types/express.d.ts                    NEW  request.user type
│   └── generated/prisma/                     generated, not committed
├── tests/
│   ├── helpers.ts                            NEW  test server, users, tokens, cleanup
│   ├── auth.api.test.ts                      NEW  registration, login, JWT, refresh, logout
│   ├── authorization.api.test.ts             NEW  USER/ADMIN/anonymous permission matrix
│   ├── books.api.test.ts                     CHANGED  Assignment 6 regression tests, now as ADMIN
│   └── persistence.test.ts                   NEW  restarts the server process
├── postman/library-api.postman_collection.json   REWRITTEN
├── docs/verification.md, docs/newman-output.md   actual results
└── .env.example
```

## Database models and relationships

```prisma
enum Role { USER  ADMIN }

model User {
  id           Int      @id @default(autoincrement())
  email        String   @unique
  passwordHash String   @map("password_hash")
  role         Role     @default(USER)
  createdAt    DateTime @default(now()) @map("created_at")
  updatedAt    DateTime @updatedAt @map("updated_at")
  refreshTokens RefreshToken[]
  @@map("users")
}

model RefreshToken {
  id           String    @id @db.Uuid                       // the token's "jti"
  tokenHash    String    @unique @map("token_hash") @db.Char(64)  // SHA-256, never the raw token
  userId       Int       @map("user_id")
  expiresAt    DateTime  @map("expires_at")
  revokedAt    DateTime? @map("revoked_at")
  replacedById String?   @unique @map("replaced_by_id") @db.Uuid
  createdAt    DateTime  @default(now()) @map("created_at")
  user       User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  replacedBy RefreshToken? @relation("TokenRotation", fields: [replacedById], references: [id], onDelete: SetNull)
  replaces   RefreshToken? @relation("TokenRotation")
  @@index([userId])
  @@map("refresh_tokens")
}
```

The `Book` model (`books` table) is unchanged from Assignment 6.

```text
users 1 ──── * refresh_tokens          (ON DELETE CASCADE: deleting a user deletes their tokens)
refresh_tokens 0..1 ──── 0..1 refresh_tokens   (replaced_by_id: which token replaced this one)
books                                   (independent, as before)
```

**Constraints in PostgreSQL.** The migration was created with `--create-only`, and CHECK constraints that Prisma cannot express were added by hand. Data written outside the API must follow the same rules.

| Constraint | Rule |
|---|---|
| `users_email_key` | `UNIQUE (email)`: no duplicate accounts, even with parallel requests |
| `users_email_normalized` | `email = lower(btrim(email))` and not empty |
| `users_password_hash_bcrypt` | `password_hash` must look like a bcrypt hash (`$2a/b/y$NN$` + 53 chars), so plaintext cannot be stored by mistake |
| `refresh_tokens_token_hash_key` + `_sha256` | Unique, 64 lower-case hex characters |
| `refresh_tokens_expires_after_created` | `expires_at > created_at` |
| `refresh_tokens_not_self_replaced` | `replaced_by_id <> id` |
| Foreign keys | `user_id → users.id ON DELETE CASCADE`, `replaced_by_id → refresh_tokens.id ON DELETE SET NULL` |
| `refresh_tokens_user_id_idx` | Index for "all tokens of a user" (reuse detection, logout) |

## Installation and setup

### 1. Requirements

- Node.js 22.18 or newer, and npm
- A PostgreSQL server (14 or newer) on which you can create a database

### 2. Create a dedicated database

Use a new, empty database. Do not reuse the Assignment 6 database or a shared one.

```sh
psql -U postgres -c "CREATE ROLE library_app LOGIN CREATEDB PASSWORD 'choose-a-password';"
psql -U postgres -c "CREATE DATABASE assignment7_library OWNER library_app ENCODING 'UTF8';"
```

`CREATEDB` is only needed for `prisma migrate dev` (it uses a temporary shadow database). `migrate deploy` does not need it.

### 3. Configure and install

```sh
cp .env.example .env     # then fill in DATABASE_URL and two different JWT secrets
npm install              # also runs "prisma generate" if your npm allows install scripts
npm run prisma:generate  # run it yourself if npm blocked the postinstall script
```

Generate each JWT secret with:

```sh
node -e "console.log(require('crypto').randomBytes(64).toString('base64url'))"
```

### 4. Migrate, create an admin, start

```sh
npm run prisma:migrate:deploy        # creates books, users, refresh_tokens
# create an administrator: see "Creating an administrator" below
npm run dev                          # development server with reload
# or
npm run build && npm start           # compiled server
```

The server listens on `http://localhost:3000`. `GET /health` needs no token.

## Environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes | | PostgreSQL connection string |
| `PORT` | No | `3000` | HTTP port |
| `JWT_ACCESS_SECRET` | Yes | | HMAC secret for access tokens, at least 32 characters |
| `JWT_REFRESH_SECRET` | Yes | | HMAC secret for refresh tokens, at least 32 characters, **different** from the access secret |
| `JWT_ISSUER` | No | `library-api` | `iss` claim, checked on every token |
| `JWT_AUDIENCE` | No | `library-api-clients` | `aud` claim, checked on every token |
| `JWT_ACCESS_TTL_SECONDS` | No | `900` (15 min) | Access token lifetime |
| `JWT_REFRESH_TTL_SECONDS` | No | `604800` (7 days) | Refresh token lifetime |

The settings are validated with Zod when the server starts. A missing, short or reused secret stops the server with a message that names the variable but never prints its value. The placeholders in [`.env.example`](.env.example) are deliberately too short, so the server does not start with them. `.env` is git-ignored.

## Prisma migration commands

| Command | When to use it |
|---|---|
| `npm run prisma:validate` | Check that `schema.prisma` is valid |
| `npm run prisma:migrate:deploy` | Apply the committed migrations (setup, CI, production) |
| `npm run prisma:migrate:status` | Show which migrations have been applied |
| `npm run prisma:migrate:dev -- --name <name>` | Development only: create a new migration after changing the schema |
| `npm run prisma:generate` | Regenerate Prisma Client into `src/generated/prisma` |
| `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` | Check for drift between the database and the schema (exit 0 = none) |

## Creating an administrator

Public registration **always** creates `USER` accounts. A `role` field in the request is rejected with `400`. The only way to get an `ADMIN` is the local script [`scripts/create-admin.ts`](scripts/create-admin.ts). It reads the credentials from environment variables that you set only for that one command, so they are never written to a file in the repository:

```powershell
# PowerShell
$env:ADMIN_EMAIL = "admin@example.com"
$env:ADMIN_PASSWORD = "<a strong password>"
npm run admin:create
Remove-Item Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD
```

```sh
# bash
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='<a strong password>' npm run admin:create
```

```text
Administrator ready: id=67, email=admin@library.local, role=ADMIN
```

- The password must follow the same rules as registration. It is hashed with bcrypt and never printed.
- If the email already exists, the account is promoted to `ADMIN`, its password is replaced, and all its refresh tokens are revoked.
- With missing or weak values the script prints which rule failed (not the value) and exits with code 1.
- No default administrator or credentials exist anywhere in the repository.

## npm scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server with `tsx watch` |
| `npm run typecheck` | Type-checks `src/`, `tests/` and `scripts/` |
| `npm run build` / `npm start` | Compile to `dist/` / run the compiled server |
| `npm test` | All integration tests against the database in `DATABASE_URL` |
| `npm run admin:create` | Create or promote an administrator (see above) |
| `npm run token:expired` | Print an already-expired access token for the Postman test |
| `npm run postman:test` | Run the Postman collection with Newman (`npx newman@6.2.3`) |

## Authentication endpoints

| Method | Path | Auth | Body | Success | Errors |
|---|---|---|---|---|---|
| POST | `/api/auth/register` | Public | `{ email, password }` | `201 { user }` | `400` invalid input or extra field (e.g. `role`), `409` email taken |
| POST | `/api/auth/login` | Public | `{ email, password }` | `200 { tokenType, accessToken, expiresIn, refreshToken, user }` | `400`, `401` "Invalid email or password" |
| POST | `/api/auth/refresh` | Public (the refresh token is the credential) | `{ refreshToken }` | `200 { tokenType, accessToken, expiresIn, refreshToken }` | `400`, `401` "Invalid or expired refresh token" |
| POST | `/api/auth/logout` | Access token (USER or ADMIN) | `{ refreshToken }` (must belong to the caller) | `204`, empty body | `400`, `401` |

**Validation rules**

- `email`: trimmed and lower-cased, then validated as an email address (max 254 characters). `Alice@Example.com` and `alice@example.com` are the same account.
- `password` (registration): at least 8 characters, at least one letter and one digit, and at most 72 bytes (bcrypt reads only the first 72 bytes, so longer passwords are rejected instead of silently cut).
- All auth bodies are strict objects: unknown fields are rejected with `400`.

## Token lifecycle

```text
 register ──► login ──► { accessToken (15 min), refreshToken (7 days) }
                              │                         │
           Authorization: Bearer <access>               │  POST /api/auth/refresh
                              │                         ▼
                     protected endpoints     old refresh token revoked,
                              │              new access + refresh token issued
                      access expires (401)  ──► refresh again
                                                        │
                                        POST /api/auth/logout ─► refresh token revoked
```

| | Access token | Refresh token |
|---|---|---|
| Purpose | Calls protected endpoints | Gets a new token pair |
| Lifetime | 15 minutes | 7 days |
| Secret | `JWT_ACCESS_SECRET` | `JWT_REFRESH_SECRET` |
| Claims | `sub` (user id), `role`, `typ: "access"`, `iss`, `aud`, `iat`, `exp` | `sub`, `typ: "refresh"`, `jti` (random UUID), `iss`, `aud`, `iat`, `exp` |
| Stored on the server | No (stateless) | Yes, only its SHA-256 hash, in `refresh_tokens` |
| Sent as | `Authorization: Bearer <token>` header | JSON body `{ "refreshToken": "..." }` |

**Verification.** Every token is checked for: signature (HS256 only; the algorithm list is pinned, so `alg: none` and other algorithms are rejected), expiry, issuer, audience, and the `typ` claim. The payload is then validated with Zod. A refresh token can never be used as an access token: it has a different secret *and* a different `typ`.

**Rotation.** `POST /api/auth/refresh` runs in one database transaction:

1. Verify the JWT (signature, expiry, issuer, audience, `typ: "refresh"`).
2. Revoke the stored token with a conditional update: `UPDATE ... SET revoked_at = now() WHERE id = jti AND token_hash = sha256(token) AND user_id = sub AND revoked_at IS NULL AND expires_at > now()`. Only one request can succeed for a given token, even when two are sent at the same time (tested).
3. Read the user's **current** role from the database, issue a new access token and a new refresh token, store the new hash, and link the old row to the new one (`replaced_by_id`).

**Reuse detection.** If a refresh token with a valid signature is presented after it was already revoked, it was used twice, so it may have been stolen. The API then revokes **all** active refresh tokens of that user, and every session must log in again.

**Logout** revokes the presented refresh token. The caller must send a valid access token, and the refresh token must belong to the same user. Otherwise the response is `401` and nothing is revoked. The access token stays valid until it expires (at most 15 minutes); see [Known limitations](#known-limitations).

**Token transport decision.** Tokens are returned in the JSON response body and sent back in the `Authorization` header (access token) or the JSON body (refresh token). There are no cookies. This API has no browser frontend, and header-based tokens are not sent automatically by browsers, so CSRF does not apply. Token responses use `Cache-Control: no-store`. A future browser frontend should keep the refresh token in an `HttpOnly; Secure; SameSite=Strict` cookie instead of in JavaScript-readable storage.

## Password hashing

- **Algorithm:** bcrypt via `bcryptjs`, **cost factor 12** (2¹² rounds), with a random 16-byte salt per password. The salt is stored inside the 60-character hash string.
- **Never stored or returned:** the API stores only `password_hash`. Every Prisma query that returns a user uses an explicit `select` without `passwordHash`. Tests check that no response contains `passwordHash` or a `$2…` string, and the database rejects any value that is not a bcrypt hash.
- **Login comparison:** `bcrypt.compare` (constant-time comparison of the hashes). If the email does not exist, the API still runs a bcrypt comparison against a dummy hash, so the response time does not reveal which emails are registered. A wrong password and an unknown email get the same `401 "Invalid email or password"`.
- **72-byte limit:** bcrypt ignores bytes after the 72nd. Registration rejects longer passwords, and login treats them as wrong, so a password cannot match only by its first 72 bytes (tested).

Example of what is stored (from `psql`, truncated):

```text
 id |             email             | role  |    password_hash
----+-------------------------------+-------+----------------------
 67 | admin@library.local           | ADMIN | $2b$12$...(60 chars)
 73 | manual-1796752731@example.com | USER  | $2b$12$...(60 chars)
```

## Permission matrix

| Endpoint | Anonymous | USER | ADMIN |
|---|---|---|---|
| `GET /health` | ✅ 200 | ✅ 200 | ✅ 200 |
| `POST /api/auth/register` | ✅ 201 | ✅ 201 | ✅ 201 |
| `POST /api/auth/login` | ✅ 200 | ✅ 200 | ✅ 200 |
| `POST /api/auth/refresh` | ✅ 200 (with a valid refresh token) | ✅ | ✅ |
| `POST /api/auth/logout` | ❌ 401 | ✅ 204 (own refresh token only) | ✅ 204 (own refresh token only) |
| `GET /api/books` | ❌ 401 | ✅ 200 | ✅ 200 |
| `GET /api/books/:id` | ❌ 401 | ✅ 200 | ✅ 200 |
| `POST /api/books` | ❌ 401 | ❌ 403 | ✅ 201 |
| `PATCH /api/books/:id` | ❌ 401 | ❌ 403 | ✅ 200 |
| `DELETE /api/books/:id` | ❌ 401 | ❌ 403 | ✅ 204 |

- **401 Unauthorized:** no token, a malformed `Authorization` header, or a token that is invalid, expired, tampered, signed with another secret, has the wrong issuer/audience, or is a refresh token. The response includes a `WWW-Authenticate: Bearer ...` header.
- **403 Forbidden:** a valid token whose role is not allowed.
- Authentication and authorization run **before** validation: an anonymous `POST /api/books` with an invalid body gets `401`, and a USER gets `403`, not `400`.
- The role inside an access token is used until that token expires. A role change in the database applies at the next refresh (tested).

### Error responses

The format is the same as in Assignment 6: `{ "error": { "message": "..." } }` (plus `details` for validation errors).

| Status | Message |
|---|---|
| 400 | `Invalid input` (with `details`), `Invalid request` (malformed JSON) |
| 401 | `Authentication required`, `Invalid or expired access token`, `Invalid email or password`, `Invalid or expired refresh token` |
| 403 | `Insufficient permissions` |
| 404 | `Book not found`, `Route not found` |
| 409 | `Email is already registered` |
| 500 | `Internal server error` (no details are ever sent to the client) |

## API examples

Tokens are shortened as `eyJ...`.

**Register**

```http
POST /api/auth/register
Content-Type: application/json

{ "email": "  Reader@Example.com ", "password": "Reader-pass-1" }
```

```http
HTTP/1.1 201 Created

{ "user": { "id": 73, "email": "reader@example.com", "role": "USER",
            "createdAt": "2026-12-08T17:58:52.508Z", "updatedAt": "2026-12-08T17:58:52.508Z" } }
```

**Trying to register as ADMIN**

```http
POST /api/auth/register
Content-Type: application/json

{ "email": "eve@example.com", "password": "Reader-pass-1", "role": "ADMIN" }
```

```http
HTTP/1.1 400 Bad Request

{ "error": { "message": "Invalid input", "details": [ { "path": [], "message": "Unrecognized key: \"role\"" } ] } }
```

**Login**

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "reader@example.com", "password": "Reader-pass-1" }
```

```http
HTTP/1.1 200 OK
Cache-Control: no-store

{ "tokenType": "Bearer", "accessToken": "eyJ...", "expiresIn": 900, "refreshToken": "eyJ...",
  "user": { "id": 73, "email": "reader@example.com", "role": "USER", "createdAt": "...", "updatedAt": "..." } }
```

**Call a protected endpoint**

```http
GET /api/books/29
Authorization: Bearer eyJ...
```

```http
HTTP/1.1 200 OK

{ "id": 29, "title": "The Hobbit", "author": "J. R. R. Tolkien", "genre": "Fantasy", "available": true }
```

**USER tries to delete a book**

```http
DELETE /api/books/29
Authorization: Bearer eyJ...(USER)
```

```http
HTTP/1.1 403 Forbidden

{ "error": { "message": "Insufficient permissions" } }
```

**ADMIN creates a book** (same body, response and `Location` header as Assignment 6)

```http
POST /api/books
Authorization: Bearer eyJ...(ADMIN)
Content-Type: application/json

{ "title": "  The Hobbit ", "author": "J. R. R. Tolkien", "genre": "Fantasy", "available": true }
```

```http
HTTP/1.1 201 Created
Location: /api/books/29

{ "id": 29, "title": "The Hobbit", "author": "J. R. R. Tolkien", "genre": "Fantasy", "available": true }
```

**Refresh, then reuse the old refresh token**

```http
POST /api/auth/refresh
Content-Type: application/json

{ "refreshToken": "eyJ...(old)" }
```

```http
HTTP/1.1 200 OK
{ "tokenType": "Bearer", "accessToken": "eyJ...", "expiresIn": 900, "refreshToken": "eyJ...(new)" }
```

Sending `eyJ...(old)` again returns `401 { "error": { "message": "Invalid or expired refresh token" } }` and also revokes `eyJ...(new)`.

**Logout**

```http
POST /api/auth/logout
Authorization: Bearer eyJ...
Content-Type: application/json

{ "refreshToken": "eyJ..." }
```

```http
HTTP/1.1 204 No Content
```

**curl**

```sh
curl -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" \
     -d '{"email":"reader@example.com","password":"Reader-pass-1"}'
curl http://localhost:3000/api/books -H "Authorization: Bearer <accessToken>"
```

## Postman collection

Import [`postman/library-api.postman_collection.json`](postman/library-api.postman_collection.json). It has **49 requests in 9 folders** with **101 `pm.test` assertions** on status codes, error messages, headers and token handling:

1. Health · 2. Register (success, duplicate 409, invalid email, weak password, ADMIN self-registration) · 3. Login (USER, wrong password, unknown email, ADMIN) · 4. ADMIN book CRUD and validation · 5. USER read-only (200 for reads, 403 for writes) · 6. Missing and invalid tokens (no token on every book route, malformed header, invalid, expired, tampered, refresh-as-access) · 7. Refresh rotation and reuse detection · 8. Logout · 9. ADMIN delete and logout

**Variables.** `baseUrl`, `userPassword`, `adminEmail`, `adminPassword`, plus variables that the test scripts fill: `userEmail` (new on every run), `userAccessToken`, `userRefreshToken`, `previousRefreshToken`, `adminAccessToken`, `adminRefreshToken`, `expiredAccessToken`, `bookId`. The exported file contains **no credentials and no tokens**: `adminEmail` and `adminPassword` are empty.

**In Postman:** start the API, create an administrator, set `adminEmail` and `adminPassword` as *current values* of the collection variables (current values are not exported), and click **Run collection**. Run the folders in order.

**With Newman:**

```sh
npm run build && npm start            # in a first terminal
# in a second terminal (bash):
npm run postman:test -- \
  --env-var "adminEmail=$ADMIN_EMAIL" --env-var "adminPassword=$ADMIN_PASSWORD" \
  --env-var "expiredAccessToken=$(npm run token:expired --silent)"
```

`expiredAccessToken` is optional. Without it, the "Expired token" request builds an expired token with a fake signature. That still returns `401`, but then the signature check rejects it, not the expiry check. With `npm run token:expired` the token is correctly signed and only its expiry is wrong.

## Test and verification results

All results come from real runs against the isolated `assignment7_library` database on 2026-12-08. Full outputs: **[docs/verification.md](docs/verification.md)** and **[docs/newman-output.md](docs/newman-output.md)**.

| Check | Result |
|---|---|
| `npm run typecheck` (src, tests, scripts; strict mode) | ✅ exit 0 |
| `npm run build` | ✅ exit 0 |
| `npx prisma validate` | ✅ "The schema at prisma\schema.prisma is valid" |
| `npx prisma migrate status` | ✅ "2 migrations found … Database schema is up to date!" |
| `prisma migrate diff` (database vs. schema) | ✅ "No difference detected." (exit 0) |
| `npm test`: 62 integration tests in 4 files | ✅ 62 passed, 0 failed, in 4 consecutive runs |
| Newman: 49 requests, 101 assertions | ✅ 0 failed |
| Manual curl run against the compiled server | ✅ all 17 requests returned the expected status |
| Server restart (automated and manual) | ✅ users, books and refresh tokens persist |
| CHECK constraints tested in `psql` | ✅ plaintext password and un-normalized email rejected |
| `npm audit` | ⚠️ 3 high, all in Prisma's CLI tooling (same as Assignment 6). See [Security decisions](#security-decisions). |

**What the 62 tests cover**

| Area | Tests |
|---|---|
| Registration (7) | success with email normalization and only public fields; bcrypt hash stored (and different salts); duplicate email 409 (also different case); invalid emails 400; weak/too-long/non-string passwords 400; `role: "ADMIN"` and other extra fields rejected with no account created; malformed JSON |
| Login (4) | token pair + public user, claims (`sub`, `role`, `typ`, `iss`, `aud`, HS256), 15-min/7-day lifetimes, refresh token stored only as SHA-256; wrong password and unknown email give the same 401; 72-byte truncation attack; body validation |
| Access tokens (9) | valid; missing (401 + `WWW-Authenticate`); 7 malformed headers; wrong secret; expired; tampered role; `alg: none`; wrong issuer/audience; refresh token as access token (both by secret and by `typ`) |
| Refresh (6) | rotation (old revoked and linked to new); reuse → 401 and every session revoked; two parallel refreshes → exactly one 200; access/forged/expired/garbage tokens → 401; signed but never issued → 401; body validation |
| Logout (4) | revokes and blocks later refresh; requires access token; cannot revoke another user's token; invalid 401 / missing 400 |
| Authorization (10) | anonymous → 401 on all 5 book routes and nothing changes; 401 before 400; public routes stay public; USER reads 200; USER create/update/delete → 403 and the database is unchanged; USER 403 before 400; ADMIN full CRUD; promoted user gets ADMIN rights after refresh |
| Book regression (21) | all Assignment 6 book tests (validation, trimming, `Location`, ordering, 400/404, INTEGER range, ID reuse, 404 route) with the same assertions, as ADMIN; `/health` without a token |
| Persistence (1) | starts the real server process, registers a user and creates a book, kills the process, starts a new one: login, the book and the old refresh token still work |

The tests never truncate or reset tables. Each test file deletes only the users and books it created (refresh tokens go with their user through `ON DELETE CASCADE`). After the runs, the tables contained no test rows.

## Security decisions

| Topic | Decision |
|---|---|
| Password storage | bcrypt cost 12, per-password salt; 72-byte limit enforced; DB constraint accepts only bcrypt hashes |
| User enumeration on login | Same message and comparable timing (dummy bcrypt compare) for unknown email and wrong password |
| Role assignment | Never read from the request. Registration is a strict schema; admins only through the local script |
| JWT algorithm | HS256 only, pinned in `verify` (no `alg: none`, no algorithm confusion) |
| Separate secrets | Different secrets for access and refresh tokens, each ≥ 32 characters, checked at startup |
| Claims | `iss`, `aud`, `exp` and `typ` checked on every token; payload validated with Zod |
| Refresh token storage | Only the SHA-256 hash is stored. A fast hash is fine here because tokens are long and random, unlike passwords |
| Rotation and reuse | Single-use refresh tokens, atomic conditional revoke in a transaction, family-wide revocation on reuse |
| Logout | Requires the access token and ownership of the refresh token |
| Responses | No `passwordHash` ever selected for responses; token responses `Cache-Control: no-store`; `X-Powered-By` removed; generic 500 messages |
| Logging | Tokens, passwords and secrets are never logged. Startup errors name variables, not values |
| Secrets in git | `.env`, `.env.*` (except `.env.example`), `.pg-admin.env`, database files and Postman environments are git-ignored |

**npm audit.** `npm audit` reports 3 high-severity advisories, all in one chain: `prisma` → `@prisma/config` → `effect` ([GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw), a ReDoS in `effect`'s `Schema.TemplateLiteral`). `effect` is used by the Prisma CLI to read its configuration file. It does not handle HTTP requests or user input in this API. The only fix npm offers is `npm audit fix --force`, which would downgrade Prisma from 7 to 6.12 (a breaking change), so it was not applied. The same 3 findings exist in Assignment 6. `bcryptjs` and `jsonwebtoken` add no advisories. Newman (6.2.3) brings 19 more advisories (including one critical) through its own dependencies, so it is **not** installed in the project: `npm run postman:test` runs it on demand with `npx`, only against the local server.

## Known limitations

- **Access tokens cannot be revoked before they expire.** They are stateless. After logout, a role change or a user deletion, an existing access token works for at most 15 minutes. A token denylist or a per-user "token version" checked on every request would close this gap at the cost of a database lookup per request.
- **No rate limiting or account lockout** on login and registration. A production deployment should add rate limiting (for example `express-rate-limit` or a reverse proxy) to slow down password guessing.
- **Registration reveals whether an email exists** (`409`). This is usual for sign-up forms. Hiding it would need email verification, which is out of scope.
- **No email verification, password reset, or "log out everywhere" endpoint.**
- **Expired and revoked refresh-token rows are kept** (for the audit trail and reuse detection). A scheduled job could delete rows that expired long ago.
- **Parallel refreshes with the same token:** one wins and the other is treated as reuse, which logs the user out everywhere. This is strict on purpose. A client must not send two refreshes at the same time.
- **HTTPS** is required in production so tokens cannot be read in transit. TLS is not part of this local setup.
- **Postman's expired-token test** is only a true expiry test when `expiredAccessToken` is supplied (see [Postman collection](#postman-collection)).

## AI usage

This assignment was completed with **Claude Code** (Anthropic, model Claude Opus 5.5) as an AI coding assistant. The student set the requirements and the rules (work only in Assignment 7, never touch other assignments or their databases, never use the shared Neon database, never commit secrets, never force-push, do not weaken security to make tests pass). The student is responsible for the result.

| Area | What Claude Code did |
|---|---|
| **Preparation** | Checked that the Assignment 7 folder was empty and that the GitHub repository had no commits. Copied Assignment 6 without `.git`, `node_modules`, `dist`, `.env`, database files or generated code. Confirmed afterwards that Assignment 6 had no changes. |
| **Database isolation** | Saw that Assignment 6's PostgreSQL cluster runs on port 5436 and left it alone. Created a new localhost-only PostgreSQL 19 cluster on port 5437 with `scram-sha-256` auth, a dedicated `library_app` role and the `assignment7_library` database. All passwords and JWT secrets were generated randomly and stored only in git-ignored files. |
| **Design** | Chose bcryptjs (no native build on Windows) and jsonwebtoken; designed the `User`/`RefreshToken` models, hashed refresh-token storage, atomic rotation with reuse detection, and the permission policy given in the assignment. |
| **Implementation** | Wrote the auth config, utilities, middleware, service, controller, routes, Express type extension, migration (with hand-written CHECK constraints) and the admin script, keeping the Assignment 6 layers and response formats. |
| **Testing** | Wrote 62 integration tests (including attack cases: tampered, forged, `alg: none`, wrong type, token reuse, parallel refresh), adapted the Assignment 6 tests to authenticate, ran them four times, ran manual curl checks, a server restart and direct `psql` checks. |
| **Security review** | Ran `npm audit`, traced each finding, decided not to apply the breaking Prisma downgrade, and removed Newman from the dependencies because of its own advisories. Made the `.env.example` placeholders too short to boot the server. |
| **Postman and docs** | Rebuilt the Postman collection, ran it with Newman, and wrote this README and the verification report from the actual outputs. |

**Limits of the AI work.** Every result in this repository comes from commands that were actually run; nothing was estimated or invented. The Postman collection was run with Newman, not with the Postman desktop app.
