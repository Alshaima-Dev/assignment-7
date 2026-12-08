// Integration tests for registration, login, JWT access/refresh tokens and logout.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import jwt from "jsonwebtoken";
import { prisma } from "../src/db/prisma.js";
import { hashToken } from "../src/utils/jwt.js";
import { errorMessage, TEST_PASSWORD, TestContext } from "./helpers.js";

const ctx = new TestContext();
before(() => ctx.start());
after(() => ctx.stop());

const BCRYPT_HASH = /^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/;
const PUBLIC_USER_KEYS = ["createdAt", "email", "id", "role", "updatedAt"];

// The tests read the same .env as the server, so they can build tokens the way
// an attacker could NOT (with the real secret) to test expiry and token types.
const accessSecret = process.env.JWT_ACCESS_SECRET!;
const issuer = process.env.JWT_ISSUER ?? "library-api";
const audience = process.env.JWT_AUDIENCE ?? "library-api-clients";

describe("POST /api/auth/register", () => {
  test("creates a USER, normalizes the email and returns only public fields", async () => {
    const email = ctx.uniqueEmail("register");
    const result = await ctx.request("POST", "/api/auth/register", {
      body: { email: `  ${email.toUpperCase()}  `, password: TEST_PASSWORD },
    });
    assert.equal(result.status, 201, result.text);
    const { user } = result.json as { user: Record<string, unknown> & { id: number } };
    ctx.userIds.add(user.id);

    assert.deepEqual(Object.keys(user).sort(), PUBLIC_USER_KEYS);
    assert.equal(user.email, email);
    assert.equal(user.role, "USER");
    assert.ok(!result.text.includes("passwordHash") && !result.text.includes("$2"), "no hash in the response");
    assert.ok(!result.text.includes(TEST_PASSWORD), "no password in the response");
  });

  test("stores a bcrypt hash, never the plaintext password", async () => {
    const user = await ctx.registerUser("hash");
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.match(row.passwordHash, BCRYPT_HASH);
    assert.notEqual(row.passwordHash, TEST_PASSWORD);
    assert.ok(!row.passwordHash.includes(TEST_PASSWORD));

    // Two users with the same password get different hashes (random salt).
    const other = await ctx.registerUser("hash2");
    const otherRow = await prisma.user.findUniqueOrThrow({ where: { id: other.id } });
    assert.notEqual(otherRow.passwordHash, row.passwordHash);
  });

  test("rejects a duplicate email with 409, also with different case", async () => {
    const user = await ctx.registerUser("dup");
    const result = await ctx.request("POST", "/api/auth/register", {
      body: { email: user.email.toUpperCase(), password: "Another-pass-9" },
    });
    assert.equal(result.status, 409);
    assert.deepEqual(result.json, { error: { message: "Email is already registered" } });
    assert.equal(await prisma.user.count({ where: { email: user.email } }), 1);
  });

  test("rejects an invalid email with 400", async () => {
    for (const email of ["not-an-email", "", "a@b", 42]) {
      const result = await ctx.request("POST", "/api/auth/register", { body: { email, password: TEST_PASSWORD } });
      assert.equal(result.status, 400, JSON.stringify(email));
      assert.equal(errorMessage(result), "Invalid input");
    }
  });

  test("rejects weak or invalid passwords with 400", async () => {
    const cases = ["short1", "onlyletters", "1234567890", "x1".repeat(37), "", 12345678];
    for (const password of cases) {
      const email = ctx.uniqueEmail("weak");
      const result = await ctx.request("POST", "/api/auth/register", { body: { email, password } });
      assert.equal(result.status, 400, JSON.stringify(password));
      assert.equal(errorMessage(result), "Invalid input");
      assert.equal(await prisma.user.count({ where: { email } }), 0);
    }
  });

  test("rejects an attempt to self-register as ADMIN and creates no account", async () => {
    const email = ctx.uniqueEmail("sneaky");
    for (const extra of [{ role: "ADMIN" }, { role: "USER" }, { isAdmin: true }]) {
      const result = await ctx.request("POST", "/api/auth/register", {
        body: { email, password: TEST_PASSWORD, ...extra },
      });
      assert.equal(result.status, 400, JSON.stringify(extra));
      assert.equal(errorMessage(result), "Invalid input");
    }
    assert.equal(await prisma.user.count({ where: { email } }), 0);
  });

  test("rejects malformed JSON with 400 Invalid request", async () => {
    const result = await ctx.request("POST", "/api/auth/register", { rawBody: '{"email":' });
    assert.equal(result.status, 400);
    assert.deepEqual(result.json, { error: { message: "Invalid request" } });
  });
});

describe("POST /api/auth/login", () => {
  test("returns an access token, a refresh token and the public user", async () => {
    const user = await ctx.registerUser("login");
    const result = await ctx.request("POST", "/api/auth/login", {
      body: { email: `  ${user.email.toUpperCase()} `, password: user.password },
    });
    assert.equal(result.status, 200, result.text);
    assert.equal(result.headers.get("cache-control"), "no-store");

    const body = result.json as {
      tokenType: string; accessToken: string; refreshToken: string; expiresIn: number; user: Record<string, unknown>;
    };
    assert.equal(body.tokenType, "Bearer");
    assert.equal(body.expiresIn, 900);
    assert.deepEqual(Object.keys(body.user).sort(), PUBLIC_USER_KEYS);
    assert.equal(body.user.id, user.id);
    assert.ok(!result.text.includes("passwordHash"));

    const access = jwt.decode(body.accessToken, { complete: true });
    const refresh = jwt.decode(body.refreshToken, { complete: true });
    assert.ok(access && refresh);
    assert.equal(access.header.alg, "HS256");
    assert.deepEqual(
      { sub: access.payload.sub, role: (access.payload as jwt.JwtPayload).role, typ: (access.payload as jwt.JwtPayload).typ },
      { sub: String(user.id), role: "USER", typ: "access" },
    );
    const accessPayload = access.payload as jwt.JwtPayload;
    const refreshPayload = refresh.payload as jwt.JwtPayload;
    assert.equal(accessPayload.iss, issuer);
    assert.equal(accessPayload.aud, audience);
    assert.equal(accessPayload.exp! - accessPayload.iat!, 15 * 60, "access token lives 15 minutes");
    assert.equal(refreshPayload.typ, "refresh");
    assert.equal(refreshPayload.exp! - refreshPayload.iat!, 7 * 24 * 60 * 60, "refresh token lives 7 days");

    // Only the SHA-256 hash of the refresh token is stored.
    const stored = await prisma.refreshToken.findUniqueOrThrow({ where: { id: refreshPayload.jti! } });
    assert.equal(stored.userId, user.id);
    assert.equal(stored.tokenHash, hashToken(body.refreshToken));
    assert.notEqual(stored.tokenHash, body.refreshToken);
    assert.equal(stored.revokedAt, null);
  });

  test("returns the same generic 401 for a wrong password and an unknown email", async () => {
    const user = await ctx.registerUser("badlogin");
    const wrongPassword = await ctx.request("POST", "/api/auth/login", {
      body: { email: user.email, password: "Wrong-password-1" },
    });
    const unknownEmail = await ctx.request("POST", "/api/auth/login", {
      body: { email: ctx.uniqueEmail("nobody"), password: TEST_PASSWORD },
    });
    for (const result of [wrongPassword, unknownEmail]) {
      assert.equal(result.status, 401);
      assert.deepEqual(result.json, { error: { message: "Invalid email or password" } });
    }
  });

  test("does not accept a password that only matches the first 72 bytes", async () => {
    const user = await ctx.registerUser("long");
    const result = await ctx.request("POST", "/api/auth/login", {
      body: { email: user.email, password: user.password.padEnd(73, "x") },
    });
    assert.equal(result.status, 401);
  });

  test("validates the body with 400", async () => {
    const result = await ctx.request("POST", "/api/auth/login", { body: { email: "nope" } });
    assert.equal(result.status, 400);
    assert.equal(errorMessage(result), "Invalid input");
  });
});

describe("access tokens (authenticate middleware)", () => {
  test("a valid access token is accepted", async () => {
    const tokens = await ctx.login(await ctx.registerUser("valid"));
    const result = await ctx.request("GET", "/api/books", { token: tokens.accessToken });
    assert.equal(result.status, 200);
  });

  test("a missing token gets 401 with WWW-Authenticate", async () => {
    const result = await ctx.request("GET", "/api/books");
    assert.equal(result.status, 401);
    assert.deepEqual(result.json, { error: { message: "Authentication required" } });
    assert.match(result.headers.get("www-authenticate") ?? "", /^Bearer/);
  });

  test("malformed Authorization headers get 401", async () => {
    const tokens = await ctx.login(await ctx.registerUser("malformed"));
    for (const authorization of [
      "Bearer",
      "Bearer ",
      "Basic dXNlcjpwYXNz",
      tokens.accessToken,
      `Bearer ${tokens.accessToken} extra`,
      "Bearer not.a.jwt",
      "Bearer abc",
    ]) {
      const result = await ctx.request("GET", "/api/books", { authorization });
      assert.equal(result.status, 401, authorization.slice(0, 20));
      assert.deepEqual(result.json, { error: { message: "Invalid or expired access token" } });
    }
  });

  test("a token signed with another secret gets 401", async () => {
    const user = await ctx.registerUser("forged");
    const forged = jwt.sign({ role: "ADMIN", typ: "access" }, "x".repeat(64), {
      algorithm: "HS256", subject: String(user.id), issuer, audience, expiresIn: 900,
    });
    assert.equal((await ctx.request("GET", "/api/books", { token: forged })).status, 401);
  });

  test("an expired token gets 401", async () => {
    const user = await ctx.registerUser("expired");
    const now = Math.floor(Date.now() / 1000);
    const expired = jwt.sign(
      { role: "USER", typ: "access", iat: now - 1000, exp: now - 100 },
      accessSecret,
      { algorithm: "HS256", subject: String(user.id), issuer, audience },
    );
    const result = await ctx.request("GET", "/api/books", { token: expired });
    assert.equal(result.status, 401);
    assert.match(result.headers.get("www-authenticate") ?? "", /error="invalid_token"/);
  });

  test("a tampered token (role changed to ADMIN) gets 401", async () => {
    const tokens = await ctx.login(await ctx.registerUser("tamper"));
    const [header, payload, signature] = tokens.accessToken.split(".");
    const claims = JSON.parse(Buffer.from(payload!, "base64url").toString());
    claims.role = "ADMIN";
    const tampered = `${header}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.${signature}`;

    const result = await ctx.request("POST", "/api/books", {
      token: tampered,
      body: { title: "Hack", author: "Eve", genre: "Crime", available: true },
    });
    assert.equal(result.status, 401);
  });

  test('a token with "alg": "none" gets 401', async () => {
    const user = await ctx.registerUser("none");
    const unsigned = jwt.sign({ role: "ADMIN", typ: "access" }, "", {
      algorithm: "none", subject: String(user.id), issuer, audience, expiresIn: 900,
    });
    assert.equal((await ctx.request("GET", "/api/books", { token: unsigned })).status, 401);
  });

  test("a token with the wrong issuer or audience gets 401", async () => {
    const user = await ctx.registerUser("issuer");
    for (const options of [{ issuer: "someone-else", audience }, { issuer, audience: "another-api" }]) {
      const token = jwt.sign({ role: "USER", typ: "access" }, accessSecret, {
        algorithm: "HS256", subject: String(user.id), expiresIn: 900, ...options,
      });
      assert.equal((await ctx.request("GET", "/api/books", { token })).status, 401);
    }
  });

  test("a refresh token used as an access token gets 401", async () => {
    const tokens = await ctx.login(await ctx.registerUser("wrongtype"));
    const result = await ctx.request("GET", "/api/books", { token: tokens.refreshToken });
    assert.equal(result.status, 401);

    // Even signed with the access secret, a token with typ "refresh" is refused.
    const user = await ctx.registerUser("wrongtype2");
    const typed = jwt.sign({ role: "USER", typ: "refresh" }, accessSecret, {
      algorithm: "HS256", subject: String(user.id), issuer, audience, expiresIn: 900,
    });
    assert.equal((await ctx.request("GET", "/api/books", { token: typed })).status, 401);
  });
});

describe("POST /api/auth/refresh", () => {
  test("returns a new token pair and rotates the refresh token", async () => {
    const user = await ctx.registerUser("refresh");
    const first = await ctx.login(user);

    const result = await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: first.refreshToken } });
    assert.equal(result.status, 200, result.text);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const second = result.json as { accessToken: string; refreshToken: string; tokenType: string; expiresIn: number };
    assert.equal(second.tokenType, "Bearer");
    assert.equal(second.expiresIn, 900);
    assert.notEqual(second.refreshToken, first.refreshToken);

    // The new access token works.
    assert.equal((await ctx.request("GET", "/api/books", { token: second.accessToken })).status, 200);

    // The old row is revoked and points to its replacement.
    const oldId = (jwt.decode(first.refreshToken) as jwt.JwtPayload).jti!;
    const newId = (jwt.decode(second.refreshToken) as jwt.JwtPayload).jti!;
    const oldRow = await prisma.refreshToken.findUniqueOrThrow({ where: { id: oldId } });
    const newRow = await prisma.refreshToken.findUniqueOrThrow({ where: { id: newId } });
    assert.ok(oldRow.revokedAt instanceof Date);
    assert.equal(oldRow.replacedById, newId);
    assert.equal(newRow.revokedAt, null);
  });

  test("reusing a rotated refresh token gets 401 and revokes every session of that user", async () => {
    const user = await ctx.registerUser("reuse");
    const otherSession = await ctx.login(user);
    const first = await ctx.login(user);
    const rotated = await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: first.refreshToken } });
    assert.equal(rotated.status, 200);
    const second = rotated.json as { refreshToken: string };

    const reuse = await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: first.refreshToken } });
    assert.equal(reuse.status, 401);
    assert.deepEqual(reuse.json, { error: { message: "Invalid or expired refresh token" } });

    // Reuse detection revoked the newest token and the other session too.
    for (const token of [second.refreshToken, otherSession.refreshToken]) {
      const result = await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: token } });
      assert.equal(result.status, 401);
    }
    assert.equal(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } }), 0);
  });

  test("only one of two parallel refreshes with the same token succeeds", async () => {
    const tokens = await ctx.login(await ctx.registerUser("race"));
    const results = await Promise.all([
      ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: tokens.refreshToken } }),
      ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: tokens.refreshToken } }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
  });

  test("rejects an access token, a forged token, an expired token and garbage with 401", async () => {
    const user = await ctx.registerUser("badrefresh");
    const tokens = await ctx.login(user);
    const now = Math.floor(Date.now() / 1000);
    const expired = jwt.sign({ typ: "refresh", iat: now - 1000, exp: now - 10 }, process.env.JWT_REFRESH_SECRET!, {
      algorithm: "HS256", subject: String(user.id), issuer, audience, jwtid: crypto.randomUUID(),
    });
    const forged = jwt.sign({ typ: "refresh" }, "y".repeat(64), {
      algorithm: "HS256", subject: String(user.id), issuer, audience, jwtid: crypto.randomUUID(), expiresIn: 600,
    });
    for (const refreshToken of [tokens.accessToken, expired, forged, "garbage"]) {
      const result = await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken } });
      assert.equal(result.status, 401);
    }
  });

  test("a validly signed refresh token that was never issued gets 401", async () => {
    const user = await ctx.registerUser("unissued");
    const token = jwt.sign({ typ: "refresh" }, process.env.JWT_REFRESH_SECRET!, {
      algorithm: "HS256", subject: String(user.id), issuer, audience, jwtid: crypto.randomUUID(), expiresIn: 600,
    });
    assert.equal((await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: token } })).status, 401);
  });

  test("validates the body with 400", async () => {
    const result = await ctx.request("POST", "/api/auth/refresh", { body: {} });
    assert.equal(result.status, 400);
    assert.equal(errorMessage(result), "Invalid input");
  });
});

describe("POST /api/auth/logout", () => {
  test("revokes the refresh token; it cannot be used again", async () => {
    const tokens = await ctx.login(await ctx.registerUser("logout"));
    const result = await ctx.request("POST", "/api/auth/logout", {
      token: tokens.accessToken,
      body: { refreshToken: tokens.refreshToken },
    });
    assert.equal(result.status, 204);
    assert.equal(result.text, "");

    const jti = (jwt.decode(tokens.refreshToken) as jwt.JwtPayload).jti!;
    const row = await prisma.refreshToken.findUniqueOrThrow({ where: { id: jti } });
    assert.ok(row.revokedAt instanceof Date);

    const reuse = await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: tokens.refreshToken } });
    assert.equal(reuse.status, 401);
  });

  test("requires an access token (401 without one)", async () => {
    const tokens = await ctx.login(await ctx.registerUser("logoutnoauth"));
    const result = await ctx.request("POST", "/api/auth/logout", { body: { refreshToken: tokens.refreshToken } });
    assert.equal(result.status, 401);
    const jti = (jwt.decode(tokens.refreshToken) as jwt.JwtPayload).jti!;
    assert.equal((await prisma.refreshToken.findUniqueOrThrow({ where: { id: jti } })).revokedAt, null);
  });

  test("refuses to revoke another user's refresh token", async () => {
    const alice = await ctx.login(await ctx.registerUser("alice"));
    const bob = await ctx.login(await ctx.registerUser("bob"));
    const result = await ctx.request("POST", "/api/auth/logout", {
      token: alice.accessToken,
      body: { refreshToken: bob.refreshToken },
    });
    assert.equal(result.status, 401);
    const jti = (jwt.decode(bob.refreshToken) as jwt.JwtPayload).jti!;
    assert.equal((await prisma.refreshToken.findUniqueOrThrow({ where: { id: jti } })).revokedAt, null);
    // Bob's session still works.
    assert.equal((await ctx.request("POST", "/api/auth/refresh", { body: { refreshToken: bob.refreshToken } })).status, 200);
  });

  test("rejects an invalid refresh token with 401 and a missing one with 400", async () => {
    const tokens = await ctx.login(await ctx.registerUser("logoutbad"));
    const invalid = await ctx.request("POST", "/api/auth/logout", {
      token: tokens.accessToken,
      body: { refreshToken: tokens.accessToken },
    });
    assert.equal(invalid.status, 401);
    const missing = await ctx.request("POST", "/api/auth/logout", { token: tokens.accessToken, body: {} });
    assert.equal(missing.status, 400);
  });
});
