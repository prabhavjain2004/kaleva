import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { decrypt, encrypt, hashToken } from "@/lib/crypto";
import { serverEnv } from "@/lib/env";

/**
 * QR credentials (Tech_2.4.2, Tech_2.4.3). The token is 16 random bytes in base64url, generated on the server. Lookup is by
 * the SHA-256 hash. An AES-256-GCM copy lets an Admin download the same QR again without rotating it. The QR identifies a
 * place, not a person: it carries no identity and no administrative power (HLD_2.4.1).
 */
export type NewQrToken = { token: string; hash: string; encrypted: string };

export function newQrToken(): NewQrToken {
  const token = randomBytes(16).toString("base64url");
  return { token, hash: hashToken(token), encrypted: encrypt(token, serverEnv().DATA_ENCRYPTION_KEY, "qr") };
}

export function openQrToken(encrypted: string): string {
  return decrypt(encrypted, serverEnv().DATA_ENCRYPTION_KEY, "qr");
}

export function qrUrl(token: string, appUrl: string = serverEnv().APP_URL): string {
  return `${appUrl.replace(/\/$/, "")}/t/${token}`;
}

/** Error correction M with a proper quiet zone of 4 modules, so it scans reliably when printed. */
export async function renderQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 4 });
}

export async function renderQrPng(url: string, widthPx = 800): Promise<Buffer> {
  return QRCode.toBuffer(url, { type: "png", errorCorrectionLevel: "M", margin: 4, width: widthPx });
}
