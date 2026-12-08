# Newman run output

Actual output of `npm run postman:test` (Newman 6.2.3) against the compiled server (`npm start`) and the `assignment7_library` database on 2026-12-08. Admin credentials and the expired test token were passed with `--env-var` and are not shown. Book IDs depend on the database state.

```text
newman

Assignment 7 - Secure Library API (JWT + roles)

□ 1. Health (public)
└ Health check
  GET http://localhost:3000/health [200 OK, 226B, 66ms]
  √  Status is 200
  √  Body is {status:'ok'}

□ 2. Register (public)
└ Register a USER
  POST http://localhost:3000/api/auth/register [201 Created, 377B, 779ms]
  √  Status is 201
  √  User has only public fields
  √  No password hash in the response
  √  Role is USER
  √  Email is stored lower-case

└ Register: duplicate email (409)
  POST http://localhost:3000/api/auth/register [409 Conflict, 269B, 723ms]
  √  Status is 409
  √  Error message is 'Email is already registered'

└ Register: invalid email (400)
  POST http://localhost:3000/api/auth/register [400 Bad Request, 324B, 6ms]
  √  Status is 400
  √  Error message is 'Invalid input'

└ Register: weak password (400)
  POST http://localhost:3000/api/auth/register [400 Bad Request, 435B, 5ms]
  √  Status is 400
  √  Error message is 'Invalid input'

└ Register: ADMIN self-registration rejected (400)
  POST http://localhost:3000/api/auth/register [400 Bad Request, 322B, 5ms]
  √  Status is 400
  √  Error message is 'Invalid input'

□ 3. Login (public)
└ Login as USER
  POST http://localhost:3000/api/auth/login [200 OK, 1.02kB, 705ms]
  √  Status is 200
  √  Returns a Bearer token pair
  √  Response is not cacheable
  √  No password hash in the response

└ Login: wrong password (401)
  POST http://localhost:3000/api/auth/login [401 Unauthorized, 314B, 592ms]
  √  Status is 401
  √  Error message is 'Invalid email or password'

└ Login: unknown email (401, same message)
  POST http://localhost:3000/api/auth/login [401 Unauthorized, 314B, 598ms]
  √  Status is 401
  √  Error message is 'Invalid email or password'

└ Login as ADMIN
  POST http://localhost:3000/api/auth/login [200 OK, 1kB, 653ms]
  √  Status is 200
  √  Role is ADMIN

□ 4. ADMIN: book CRUD
└ ADMIN creates a book (201)
  POST http://localhost:3000/api/books [201 Created, 335B, 13ms]
  √  Status is 201
  √  Title is trimmed
  √  Location header points to the new book

└ ADMIN lists books (200)
  GET http://localhost:3000/api/books [200 OK, 307B, 8ms]
  √  Status is 200
  √  Body is an array

└ ADMIN gets the book (200)
  GET http://localhost:3000/api/books/30 [200 OK, 305B, 7ms]
  √  Status is 200
  √  Same id

└ ADMIN updates the book (200)
  PATCH http://localhost:3000/api/books/30 [200 OK, 306B, 17ms]
  √  Status is 200
  √  available is false

└ ADMIN: invalid body (400)
  POST http://localhost:3000/api/books [400 Bad Request, 569B, 6ms]
  √  Status is 400
  √  Error message is 'Invalid input'
  √  Has details

└ ADMIN: malformed JSON (400)
  POST http://localhost:3000/api/books [400 Bad Request, 260B, 3ms]
  √  Status is 400
  √  Error message is 'Invalid request'

└ ADMIN: invalid id (400)
  GET http://localhost:3000/api/books/abc [400 Bad Request, 326B, 3ms]
  √  Status is 400
  √  Error message is 'Invalid input'

└ ADMIN: empty PATCH body (400)
  PATCH http://localhost:3000/api/books/30 [400 Bad Request, 332B, 4ms]
  √  Status is 400
  √  Error message is 'Invalid input'

└ ADMIN: missing book (404)
  GET http://localhost:3000/api/books/2147483647 [404 Not Found, 257B, 5ms]
  √  Status is 404
  √  Error message is 'Book not found'

□ 5. USER: read only
└ USER lists books (200)
  GET http://localhost:3000/api/books [200 OK, 308B, 5ms]
  √  Status is 200
  √  Body is an array

└ USER gets a book (200)
  GET http://localhost:3000/api/books/30 [200 OK, 306B, 4ms]
  √  Status is 200

└ USER cannot create a book (403)
  POST http://localhost:3000/api/books [403 Forbidden, 267B, 3ms]
  √  Status is 403
  √  Error message is 'Insufficient permissions'

└ USER cannot update a book (403)
  PATCH http://localhost:3000/api/books/30 [403 Forbidden, 267B, 3ms]
  √  Status is 403
  √  Error message is 'Insufficient permissions'

└ USER cannot delete a book (403)
  DELETE http://localhost:3000/api/books/30 [403 Forbidden, 267B, 3ms]
  √  Status is 403
  √  Error message is 'Insufficient permissions'

□ 6. Missing and invalid tokens
└ No token: list books (401)
  GET http://localhost:3000/api/books [401 Unauthorized, 315B, 2ms]
  √  Status is 401
  √  Error message is 'Authentication required'
  √  WWW-Authenticate: Bearer

└ No token: get book (401)
  GET http://localhost:3000/api/books/30 [401 Unauthorized, 315B, 2ms]
  √  Status is 401
  √  Error message is 'Authentication required'

└ No token: create book (401)
  POST http://localhost:3000/api/books [401 Unauthorized, 315B, 3ms]
  √  Status is 401
  √  Error message is 'Authentication required'

└ No token: update book (401)
  PATCH http://localhost:3000/api/books/30 [401 Unauthorized, 315B, 2ms]
  √  Status is 401

└ No token: delete book (401)
  DELETE http://localhost:3000/api/books/30 [401 Unauthorized, 315B, 2ms]
  √  Status is 401

└ Malformed Authorization header (401)
  GET http://localhost:3000/api/books [401 Unauthorized, 346B, 3ms]
  √  Status is 401
  √  Error message is 'Invalid or expired access token'

└ Invalid token (401)
  GET http://localhost:3000/api/books [401 Unauthorized, 346B, 3ms]
  √  Status is 401
  √  Error message is 'Invalid or expired access token'

└ Expired token (401)
  GET http://localhost:3000/api/books [401 Unauthorized, 346B, 3ms]
  √  Status is 401
  √  Error message is 'Invalid or expired access token'
  √  WWW-Authenticate says invalid_token

└ Tampered token: role changed to ADMIN (401)
  ┌
  │ `Using "CryptoJS" is deprecated. Use "require('crypto-
  │ js')" instead.`
  └
  POST http://localhost:3000/api/books [401 Unauthorized, 346B, 3ms]
  √  Status is 401
  √  Error message is 'Invalid or expired access token'

└ Refresh token used as access token (401)
  GET http://localhost:3000/api/books [401 Unauthorized, 346B, 3ms]
  √  Status is 401
  √  Error message is 'Invalid or expired access token'

□ 7. Refresh-token rotation (public)
└ Refresh tokens (200, rotated)
  POST http://localhost:3000/api/auth/refresh [200 OK, 863B, 43ms]
  √  Status is 200
  √  New refresh token is different
  √  Returns a new access token

└ New access token works (200)
  GET http://localhost:3000/api/books [200 OK, 308B, 5ms]
  √  Status is 200

└ Reuse of the old refresh token (401)
  POST http://localhost:3000/api/auth/refresh [401 Unauthorized, 321B, 13ms]
  √  Status is 401
  √  Error message is 'Invalid or expired refresh token'

└ After reuse, the newest refresh token is revoked too (401)
  POST http://localhost:3000/api/auth/refresh [401 Unauthorized, 321B, 10ms]
  √  Status is 401
  √  Error message is 'Invalid or expired refresh token'

└ Access token used as refresh token (401)
  POST http://localhost:3000/api/auth/refresh [401 Unauthorized, 321B, 3ms]
  √  Status is 401

└ Refresh: missing refreshToken (400)
  POST http://localhost:3000/api/auth/refresh [400 Bad Request, 360B, 3ms]
  √  Status is 400
  √  Error message is 'Invalid input'

□ 8. Logout
└ Login as USER again
  POST http://localhost:3000/api/auth/login [200 OK, 1.02kB, 724ms]
  √  Status is 200

└ Logout without access token (401)
  POST http://localhost:3000/api/auth/logout [401 Unauthorized, 315B, 4ms]
  √  Status is 401
  √  Error message is 'Authentication required'

└ Logout with another user's refresh token (401)
  POST http://localhost:3000/api/auth/logout [401 Unauthorized, 278B, 4ms]
  √  Status is 401
  √  Error message is 'Invalid or expired refresh token'

└ Logout (204)
  POST http://localhost:3000/api/auth/logout [204 No Content, 111B, 11ms]
  √  Status is 204
  √  Empty body

└ Refresh with the logged-out token (401)
  POST http://localhost:3000/api/auth/refresh [401 Unauthorized, 321B, 12ms]
  √  Status is 401
  √  Error message is 'Invalid or expired refresh token'

□ 9. ADMIN: delete and logout
└ ADMIN deletes the book (204)
  DELETE http://localhost:3000/api/books/30 [204 No Content, 111B, 9ms]
  √  Status is 204
  √  Empty body

└ Deleted book is gone (404)
  GET http://localhost:3000/api/books/30 [404 Not Found, 257B, 6ms]
  √  Status is 404
  √  Error message is 'Book not found'

└ ADMIN logout (204)
  POST http://localhost:3000/api/auth/logout [204 No Content, 111B, 9ms]
  √  Status is 204

└ Unknown route (404)
  GET http://localhost:3000/api/unknown [404 Not Found, 258B, 3ms]
  √  Status is 404
  √  Error message is 'Route not found'

┌─────────────────────────┬────────────────────┬───────────────────┐
│                         │           executed │            failed │
├─────────────────────────┼────────────────────┼───────────────────┤
│              iterations │                  1 │                 0 │
├─────────────────────────┼────────────────────┼───────────────────┤
│                requests │                 49 │                 0 │
├─────────────────────────┼────────────────────┼───────────────────┤
│            test-scripts │                 49 │                 0 │
├─────────────────────────┼────────────────────┼───────────────────┤
│      prerequest-scripts │                  3 │                 0 │
├─────────────────────────┼────────────────────┼───────────────────┤
│              assertions │                101 │                 0 │
├─────────────────────────┴────────────────────┴───────────────────┤
│ total run duration: 9.4s                                         │
├──────────────────────────────────────────────────────────────────┤
│ total data received: 6.11kB (approx)                             │
├──────────────────────────────────────────────────────────────────┤
│ average response time: 104ms [min: 2ms, max: 779ms, s.d.: 237ms] │
└──────────────────────────────────────────────────────────────────┘
```
