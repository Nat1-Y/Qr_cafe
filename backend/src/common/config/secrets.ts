import * as dotenv from "dotenv";

// Loaded here (not only in main.ts) because modules read secrets while Nest
// is still wiring itself up. dotenv never overrides a variable already set.
dotenv.config();

// Values that have shipped in examples, docs or old code. Anyone can read
// them, so a server signed with one of them is as good as unsigned.
const KNOWN_PLACEHOLDERS = new Set([
  "change_this_secret",
  "change-me",
  "change-me-to-a-long-random-string",
  "your-jwt-secret-key-here",
  "secret",
  "jwt_secret",
  "password",
]);

export const JWT_SECRET_MIN_LENGTH = 32;

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * The key every sign-in token is signed with. There is no fallback: with a
 * guessable key anyone can make their own platform-admin token, so the server
 * refuses to start instead.
 */
export function jwtSecret(): string {
  const secret = String(process.env.JWT_SECRET ?? "").trim();
  if (!secret) {
    throw new Error(
      "JWT_SECRET is not set. Set it to a long random value (for example: openssl rand -hex 32) and start again.",
    );
  }
  if (KNOWN_PLACEHOLDERS.has(secret.toLowerCase())) {
    throw new Error(
      "JWT_SECRET is still an example value. Set it to a long random value (for example: openssl rand -hex 32) and start again.",
    );
  }
  if (isProduction() && secret.length < JWT_SECRET_MIN_LENGTH) {
    throw new Error(
      `JWT_SECRET is too short. Use at least ${JWT_SECRET_MIN_LENGTH} characters (for example: openssl rand -hex 32) and start again.`,
    );
  }
  return secret;
}
