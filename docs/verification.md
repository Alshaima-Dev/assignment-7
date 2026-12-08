# Verification report

Every result below was produced on 2026-12-08 by running the code against a real PostgreSQL server. Outputs are copied from the terminal. Tokens are shown as `<redacted>`; passwords and secrets are never shown.

## Environment

| Item | Value |
|---|---|
| OS | Windows 11 |
| Node.js / npm | 26.13.0 / 12.2.1 |
| TypeScript | 7 (`strict: true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| Prisma / `@prisma/adapter-pg` | 7.10.1 |
| bcryptjs / jsonwebtoken | 3.0.3 / 9.0.3 |
| Newman | 6.2.3 (run with `npx`) |
| PostgreSQL | 19.0, a new private cluster: `localhost` only, **port 5437**, `scram-sha-256` |
| Database / role | `assignment7_library`, owned by the new role `library_app` |

**Database isolation.** Assignment 6's cluster (port 5436, database `assignment6_library`) was running and was neither used nor changed. A separate cluster was created with `initdb` in `assignment-7/.pgdata` (git-ignored). The superuser password, the `library_app` password and both JWT secrets were generated with `crypto.randomBytes` and are stored only in the git-ignored `.env` and `.pg-admin.env`. No shared or cloud (Neon) database was used.

## 1. Type check, build, Prisma

```text
$ npm run typecheck
(exit 0)

$ npm run build
(exit 0)

$ npx prisma validate
The schema at prisma\schema.prisma is valid 🚀
(exit 0)

$ npx prisma migrate status
Datasource "db": PostgreSQL database "assignment7_library", schema "public" at "localhost:5437"
2 migrations found in prisma/migrations
Database schema is up to date!
(exit 0)

$ npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
No difference detected.
(exit 0)
```

Migrations:

| Migration | Content |
|---|---|
| `20261208165109_init_books` | From Assignment 6, unchanged: `books` table + 3 CHECK constraints |
| `20261208174043_add_auth_users_refresh_tokens` | `Role` enum, `users`, `refresh_tokens`, unique indexes, foreign keys, 5 hand-written CHECK constraints |

`\d refresh_tokens` after the migration:

```text
     Column     |              Type              | Nullable |      Default
----------------+--------------------------------+----------+-------------------
 id             | uuid                           | not null |
 token_hash     | character(64)                  | not null |
 user_id        | integer                        | not null |
 expires_at     | timestamp(3) without time zone | not null |
 revoked_at     | timestamp(3) without time zone |          |
 replaced_by_id | uuid                           |          |
 created_at     | timestamp(3) without time zone | not null | CURRENT_TIMESTAMP
Indexes:
    "refresh_tokens_pkey" PRIMARY KEY, btree (id)
    "refresh_tokens_replaced_by_id_key" UNIQUE, btree (replaced_by_id)
    "refresh_tokens_token_hash_key" UNIQUE, btree (token_hash)
    "refresh_tokens_user_id_idx" btree (user_id)
Check constraints:
    "refresh_tokens_expires_after_created" CHECK (expires_at > created_at)
    "refresh_tokens_not_self_replaced" CHECK (replaced_by_id IS NULL OR replaced_by_id <> id)
    "refresh_tokens_token_hash_sha256" CHECK (token_hash ~ '^[0-9a-f]{64}$'::text)
Foreign-key constraints:
    "refresh_tokens_replaced_by_id_fkey" FOREIGN KEY (replaced_by_id) REFERENCES refresh_tokens(id) ON UPDATE CASCADE ON DELETE SET NULL
    "refresh_tokens_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE
```

`users` constraints, tested directly in `psql` (without the API):

```text
Check constraints:
    "users_email_normalized" CHECK (email = lower(btrim(email)) AND length(email) > 0)
    "users_password_hash_bcrypt" CHECK (password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$'::text)

INSERT INTO users(email,password_hash,updated_at) VALUES ('plain@example.com','secret123',now());
ERROR:  new row for relation "users" violates check constraint "users_password_hash_bcrypt"

INSERT INTO users(email,password_hash,updated_at) VALUES ('Upper@Example.com','$2b$12$abc…',now());
ERROR:  new row for relation "users" violates check constraint "users_email_normalized"
```

## 2. Integration tests

`npm test` runs 4 test files (`auth`, `authorization`, `books`, `persistence`; `helpers.ts` is shared code) against `assignment7_library`. It was run **4 times in a row**, each time with the same result:

```text
ℹ tests 62
ℹ suites 16
ℹ pass 62
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

Test list from the last run:

```text
▶ POST /api/auth/register
  ✔ creates a USER, normalizes the email and returns only public fields
  ✔ stores a bcrypt hash, never the plaintext password
  ✔ rejects a duplicate email with 409, also with different case
  ✔ rejects an invalid email with 400
  ✔ rejects weak or invalid passwords with 400
  ✔ rejects an attempt to self-register as ADMIN and creates no account
  ✔ rejects malformed JSON with 400 Invalid request
▶ POST /api/auth/login
  ✔ returns an access token, a refresh token and the public user
  ✔ returns the same generic 401 for a wrong password and an unknown email
  ✔ does not accept a password that only matches the first 72 bytes
  ✔ validates the body with 400
▶ access tokens (authenticate middleware)
  ✔ a valid access token is accepted
  ✔ a missing token gets 401 with WWW-Authenticate
  ✔ malformed Authorization headers get 401
  ✔ a token signed with another secret gets 401
  ✔ an expired token gets 401
  ✔ a tampered token (role changed to ADMIN) gets 401
  ✔ a token with "alg": "none" gets 401
  ✔ a token with the wrong issuer or audience gets 401
  ✔ a refresh token used as an access token gets 401
▶ POST /api/auth/refresh
  ✔ returns a new token pair and rotates the refresh token
  ✔ reusing a rotated refresh token gets 401 and revokes every session of that user
  ✔ only one of two parallel refreshes with the same token succeeds
  ✔ rejects an access token, a forged token, an expired token and garbage with 401
  ✔ a validly signed refresh token that was never issued gets 401
  ✔ validates the body with 400
▶ POST /api/auth/logout
  ✔ revokes the refresh token; it cannot be used again
  ✔ requires an access token (401 without one)
  ✔ refuses to revoke another user's refresh token
  ✔ rejects an invalid refresh token with 401 and a missing one with 400
▶ unauthenticated requests
  ✔ every book endpoint returns 401 without a token
  ✔ authentication is checked before validation (401, not 400)
  ✔ public endpoints stay public
▶ USER role
  ✔ can list books and read one book
  ✔ cannot create a book (403) and nothing is inserted
  ✔ cannot update a book (403) and the book is unchanged
  ✔ cannot delete a book (403) and the book still exists
  ✔ gets 403 (not 400) for a write with an invalid body
▶ ADMIN role
  ✔ can create, read, list, update and delete a book
▶ role changes
  ✔ a USER promoted to ADMIN gets admin rights after refreshing the token
▶ GET /health
  ✔ returns 200 with status ok (no token needed)
▶ POST /api/books
  ✔ creates a book, trims text, sets Location and stores the row in PostgreSQL
  ✔ rejects a missing field, a blank title, a wrong type and an extra id
  ✔ rejects malformed JSON with 400 Invalid request
  ✔ does not insert anything when validation fails
▶ GET /api/books
  ✔ returns an array ordered by id that contains the created books
▶ GET /api/books/:id
  ✔ returns one book
  ✔ returns 400 for invalid id "abc"
  ✔ returns 400 for invalid id "0"
  ✔ returns 400 for invalid id "-1"
  ✔ returns 400 for invalid id "1.5"
  ✔ returns 400 for invalid id "1e3"
  ✔ returns 404 for an id that does not exist
  ✔ returns 404 (not 500) for a valid id above the INTEGER column range
▶ PATCH /api/books/:id
  ✔ updates only the fields that were sent and saves them in PostgreSQL
  ✔ rejects an empty body, a blank field, a wrong type and an extra field
  ✔ returns 400 for an invalid id and 404 for a missing book
▶ DELETE /api/books/:id
  ✔ deletes a book with 204 and an empty body, then the book is gone
  ✔ does not reuse a deleted id
  ✔ returns 400 for an invalid id
▶ unknown routes
  ✔ return 404 Route not found
✔ users, books and refresh tokens survive a server restart
```

After the first run, the tables held no test data (`users 0 | refresh_tokens 0 | books 0`): every file deletes only the rows it created.

## 3. Administrator script

```text
$ npm run admin:create                      (no variables set)
Cannot create the administrator:
- ADMIN_EMAIL: Invalid input: expected string, received undefined
- ADMIN_PASSWORD: Invalid input: expected string, received undefined
Set ADMIN_EMAIL and ADMIN_PASSWORD in the environment for this command (see the README).
exit 1

$ ADMIN_EMAIL=bad ADMIN_PASSWORD=short npm run admin:create
Cannot create the administrator:
- ADMIN_EMAIL: Invalid email address
- ADMIN_PASSWORD: Password must be at least 8 characters
- ADMIN_PASSWORD: Password must contain at least one letter and one number
exit 1

$ ADMIN_EMAIL=admin@library.local ADMIN_PASSWORD=<random> npm run admin:create
Administrator ready: id=67, email=admin@library.local, role=ADMIN
exit 0

$ ADMIN_EMAIL=" ADMIN@Library.local " ADMIN_PASSWORD=<random> npm run admin:create    (run again)
Administrator ready: id=67, email=admin@library.local, role=ADMIN
exit 0
```

The values are never printed. The second run found the same (normalized) account and did not create a duplicate.

## 4. Manual run against the compiled server

`npm run build`, then `node --env-file-if-exists=.env dist/server.js`, then curl. The status code is in brackets.

```text
$ POST /api/auth/register (email in upper case with spaces)
{"user":{"id":73,"email":"manual-1796752731@example.com","role":"USER","createdAt":"2026-12-08T17:58:52.508Z","updatedAt":"2026-12-08T17:58:52.508Z"}} [201]

$ POST /api/auth/register with role ADMIN
{"error":{"message":"Invalid input","details":[{"path":[],"message":"Unrecognized key: \"role\""}]}} [400]

$ POST /api/auth/login (USER)
{"tokenType":"Bearer","accessToken":"<redacted>","expiresIn":900,"refreshToken":"<redacted>","user":{"id":73,"email":"manual-1796752731@example.com","role":"USER","createdAt":"2026-12-08T17:58:52.508Z","updatedAt":"2026-12-08T17:58:52.508Z"}} [200]

$ POST /api/auth/login wrong password
{"error":{"message":"Invalid email or password"}} [401]

$ POST /api/books (ADMIN)
HTTP/1.1 201 Created
Location: /api/books/29
{"id":29,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":true}

$ GET /api/books (no token)
{"error":{"message":"Authentication required"}} [401]

$ GET /api/books/29 (USER)
{"id":29,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":true} [200]

$ PATCH /api/books/29 (USER)
{"error":{"message":"Insufficient permissions"}} [403]

$ DELETE /api/books/29 (USER)
{"error":{"message":"Insufficient permissions"}} [403]

$ GET /api/books with the refresh token as Bearer
{"error":{"message":"Invalid or expired access token"}} [401]

$ POST /api/auth/refresh
{"tokenType":"Bearer","accessToken":"<redacted>","expiresIn":900,"refreshToken":"<redacted>"} [200]

$ POST /api/auth/refresh with the OLD (rotated) token
{"error":{"message":"Invalid or expired refresh token"}} [401]

$ POST /api/auth/refresh with the newest token after reuse was detected
{"error":{"message":"Invalid or expired refresh token"}} [401]

$ PATCH /api/books/29 (ADMIN)
{"id":29,"title":"The Hobbit","author":"J. R. R. Tolkien","genre":"Fantasy","available":false} [200]

$ DELETE /api/books/29 (ADMIN)
 [204]

$ POST /api/auth/logout
 [204]

$ POST /api/auth/refresh after logout
{"error":{"message":"Invalid or expired refresh token"}} [401]
```

What PostgreSQL stored for that user (`psql`, values truncated):

```text
 id |             email             | role  |    password_hash
----+-------------------------------+-------+----------------------
 67 | admin@library.local           | ADMIN | $2b$12$...(60 chars)
 73 | manual-1796752731@example.com | USER  | $2b$12$...(60 chars)

     id      |   token_hash    | user_id | revoked | rotated
-------------+-----------------+---------+---------+---------
 111d90ab... | 92e77e036719... |      73 | t       | t        ← first login, rotated by /refresh
 c1d86319... | aa94f327041c... |      73 | t       | f        ← its replacement, revoked by reuse detection
 861384bd... | c31986626112... |      73 | t       | f        ← second login, revoked by /logout
```

## 5. Data persistence after a server restart

Automated (`tests/persistence.test.ts`, passed): a real `src/server.ts` process is started, a user registers, an admin logs in and creates a book; the process is killed and `GET /health` then fails to connect; a new process starts on the same port; the user logs in, reads the same book, and the refresh token issued by the first process is accepted by the second.

Manual, with the compiled server:

```text
after stop: 000                                  (connection refused)
login after restart: manual-1796752731@example.com USER tokenType=Bearer
GET /api/books → [] [200]                        (book 29 had been deleted before the restart)
```

## 6. Startup with a weak secret

```text
$ JWT_ACCESS_SECRET=short node --env-file-if-exists=.env dist/server.js
Error: Invalid authentication configuration:
- JWT_ACCESS_SECRET must be at least 32 characters long. Generate one with: node -e "..."
exit 1
```

Only the variable name is printed.

## 7. Postman collection (Newman)

`npm run postman:test` (Newman 6.2.3) against the compiled server, with `adminEmail`, `adminPassword` and an expired token from `npm run token:expired` passed as `--env-var`:

```text
│                requests │                 49 │                 0 │
│            test-scripts │                 49 │                 0 │
│      prerequest-scripts │                  3 │                 0 │
│              assertions │                101 │                 0 │
```

It was run 3 times (once without `expiredAccessToken`, to check the fallback); all runs had 0 failures. The full output is in [newman-output.md](newman-output.md).

## 8. npm audit

```text
$ npm audit
effect  <=3.22.0
Severity: high
Effect: ReDoS in Schema.TemplateLiteral compiled regex - https://github.com/advisories/GHSA-7589-6fvf-x4pw
fix available via `npm audit fix --force`
Will install prisma@6.12.0, which is a breaking change
node_modules/effect
  @prisma/config  >=6.13.0-dev.1
    prisma  >=6.13.0-dev.1

3 high severity vulnerabilities
```

| Finding | Assessment | Action |
|---|---|---|
| `effect` ReDoS via `@prisma/config` → `prisma` (3 entries, one chain) | Used by the Prisma CLI to load `prisma.config.ts`. Not reachable from HTTP requests. Same 3 findings as in Assignment 6. | Not fixed: the only fix is a downgrade to Prisma 6.12 (breaking). Documented. |
| Newman 6.2.3 dependencies (19 advisories incl. 1 critical, e.g. `@faker-js/faker`, `lodash`, `node-forge`) | Newman was first installed as a dev dependency; `npm audit` then reported 22 findings. All extra ones came from Newman. | Newman was removed from `package.json`. `npm run postman:test` runs it with `npx`, only against the local server. |
| `bcryptjs`, `jsonwebtoken`, `@types/jsonwebtoken` | No advisories | — |
