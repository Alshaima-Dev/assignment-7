// Creates an ADMIN account, or promotes an existing account to ADMIN.
// This is the only way to get an ADMIN: public registration always creates USER.
//
// The credentials come from environment variables that are set only for this
// one command, so they never end up in the repository or in .env:
//
//   PowerShell:  $env:ADMIN_EMAIL="admin@example.com"; $env:ADMIN_PASSWORD="<strong password>"; npm run admin:create
//                Remove-Item Env:ADMIN_PASSWORD
//   bash:        ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='<strong password>' npm run admin:create
//
// The password must meet the same rules as registration. It is hashed with
// bcrypt and is never printed. If the account already exists, its password is
// replaced and all its refresh tokens are revoked.

import { z } from "zod";
import { disconnectDatabase, prisma } from "../src/db/prisma.js";
import { emailSchema, newPasswordSchema, publicUserSelect } from "../src/models/user.js";
import { hashPassword } from "../src/utils/password.js";

const input = z.object({
  ADMIN_EMAIL: emailSchema,
  ADMIN_PASSWORD: newPasswordSchema,
}).safeParse({ ADMIN_EMAIL: process.env.ADMIN_EMAIL, ADMIN_PASSWORD: process.env.ADMIN_PASSWORD });

if (!input.success) {
  // Only the field names and rule messages are printed, never the values.
  console.error("Cannot create the administrator:");
  for (const issue of input.error.issues) console.error(`- ${issue.path.join(".")}: ${issue.message}`);
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD in the environment for this command (see the README).");
  process.exit(1);
}

const email = input.data.ADMIN_EMAIL;
const passwordHash = await hashPassword(input.data.ADMIN_PASSWORD);

try {
  const admin = await prisma.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      await tx.refreshToken.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return tx.user.upsert({
      where: { email },
      create: { email, passwordHash, role: "ADMIN" },
      update: { passwordHash, role: "ADMIN" },
      select: publicUserSelect,
    });
  });
  console.log(`Administrator ready: id=${admin.id}, email=${admin.email}, role=${admin.role}`);
} catch {
  console.error("Could not save the administrator. Check DATABASE_URL and that the migrations are applied.");
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
