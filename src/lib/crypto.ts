import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * Small, boring crypto helpers. Secrets come from the environment and are never logged.
 *  - tokens: random, URL-safe, stored only as hashes
 *  - encryption: AES-256-GCM with a key derived from DATA_ENCRYPTION_KEY (phones, QR copies, TOTP secrets)
 *  - lookups: HMAC-SHA256 with a pepper so equal inputs can be matched without storing them
 */

/** A random URL-safe token with the given number of random bytes (default 32 = 256 bits). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** SHA-256 hex of a token, for storing single-use tokens (invitations, receipt links). */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function deriveKey(secret: string, purpose: string): Buffer {
  return createHmac("sha256", secret).update(`kaleva:${purpose}`).digest();
}

function requireSecret(value: string | undefined, name: string): string {
  if (!value || value.length < 32) {
    throw new Error(
      `${name} is missing or too short. Run \`pnpm secrets:generate\` to create it in .env.local.`,
    );
  }
  return value;
}

export type Keys = { dataEncryptionKey?: string | undefined; pepper?: string | undefined };

/** Encrypts text. Output is `v1.<iv>.<tag>.<ciphertext>` in base64url. */
export function encrypt(plain: string, secret: string | undefined, purpose = "data"): string {
  const key = deriveKey(requireSecret(secret, "DATA_ENCRYPTION_KEY"), purpose);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    body.toString("base64url"),
  ].join(".");
}

export function decrypt(payload: string, secret: string | undefined, purpose = "data"): string {
  const [version, iv, tag, body] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !body) throw new Error("Unsupported ciphertext");
  const key = deriveKey(requireSecret(secret, "DATA_ENCRYPTION_KEY"), purpose);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/** Keyed hash for equality lookups (for example matching a phone number without storing it in clear). */
export function lookupHash(value: string, pepper: string | undefined, purpose: string): string {
  const key = deriveKey(requireSecret(pepper, "QR_PEPPER"), `lookup:${purpose}`);
  return createHmac("sha256", key).update(value).digest("hex");
}
