import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { jwtSecret } from "../config/secrets";

// Encrypts small secrets kept in the database (payment gateway API keys and
// passwords) with AES-256-GCM, so a copy of the database or a backup alone
// doesn't hand anyone the café's payment keys.
//
// The key comes from SETTINGS_ENCRYPTION_KEY when set, else from JWT_SECRET.
// Changing that value makes saved secrets unreadable: the platform admin then
// enters them again (the dashboard says so) — nothing else breaks.

const VERSION = "v1";

function key(): Buffer {
  const base = String(process.env.SETTINGS_ENCRYPTION_KEY ?? "").trim() || jwtSecret();
  return createHash("sha256").update(`qr-cafe:settings:${base}`).digest();
}

/** Encrypt a JSON-serialisable value. Output: "v1:<iv>:<tag>:<data>" (base64). */
export function sealSecret(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), data.toString("base64")].join(":");
}

/** Decrypt sealSecret()'s output. Throws if it was tampered with or the key changed. */
export function openSecret<T = unknown>(sealed: string): T {
  const [version, iv, tag, data] = String(sealed ?? "").split(":");
  if (version !== VERSION || !iv || !tag || !data) throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]);
  return JSON.parse(plain.toString("utf8")) as T;
}
