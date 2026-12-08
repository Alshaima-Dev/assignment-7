import bcrypt from "bcryptjs";

/**
 * bcrypt cost factor. 12 means 2^12 rounds of key expansion: slow enough to
 * make guessing stolen hashes expensive, fast enough for a login request.
 */
export const BCRYPT_COST = 12;

/** bcrypt only reads the first 72 bytes of a password. Longer ones are rejected. */
export const MAX_PASSWORD_BYTES = 72;

export const passwordByteLength = (password: string): number => Buffer.byteLength(password, "utf8");

/** Hashes a password with a new random salt. The salt is stored inside the hash string. */
export async function hashPassword(password: string): Promise<string> {
  if (passwordByteLength(password) > MAX_PASSWORD_BYTES) {
    throw new RangeError(`Password is longer than ${MAX_PASSWORD_BYTES} bytes`);
  }
  return bcrypt.hash(password, BCRYPT_COST);
}

/**
 * Compares a password with a stored hash. bcrypt.compare re-hashes the password
 * with the stored salt and compares the results in constant time.
 * Passwords over 72 bytes never match: bcrypt would silently ignore the extra bytes.
 */
export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  if (passwordByteLength(password) > MAX_PASSWORD_BYTES) return false;
  return bcrypt.compare(password, passwordHash);
}

/**
 * A valid bcrypt hash of a random value nobody knows. Login compares against it
 * when the email does not exist, so a missing account takes as long as a wrong
 * password and response times do not reveal which emails are registered.
 */
const DUMMY_HASH = bcrypt.hashSync(crypto.randomUUID(), BCRYPT_COST);

export async function simulatePasswordCheck(password: string): Promise<false> {
  await bcrypt.compare(password.slice(0, MAX_PASSWORD_BYTES), DUMMY_HASH);
  return false;
}
