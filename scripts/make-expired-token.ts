// Prints an access token that is signed with the local JWT_ACCESS_SECRET but
// expired 100 seconds ago. Use it to test the "expired token" case in Postman:
//
//   npm run token:expired --silent
//
// The token is useless to an attacker (it is already expired), but it is still
// tied to your local secret: do not commit it.

import jwt from "jsonwebtoken";
import { authConfig } from "../src/config/auth.js";

const now = Math.floor(Date.now() / 1000);
const token = jwt.sign({ role: "USER", typ: "access", iat: now - 1000, exp: now - 100 }, authConfig.accessSecret, {
  algorithm: "HS256",
  subject: "1",
  issuer: authConfig.issuer,
  audience: authConfig.audience,
});
console.log(token);
