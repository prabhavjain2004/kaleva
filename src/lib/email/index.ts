import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createTransport, type Transporter } from "nodemailer";
import { serverEnv } from "../env";
import { uuidv7 } from "../id";
import { logger } from "../observability/logger";
import { maskEmail } from "../observability/redact";

/**
 * Email behind an interface (Tech_1.1.2, PRD_0.7.4). SMTP (for example Gmail with an app
 * password) is used when SMTP_USER and SMTP_PASS are set, else Resend when RESEND_API_KEY is set.
 * Without either, a local stand-in writes each message to `.dev-emails/`
 * (git-ignored) so the whole product works with no account. Sending never blocks or breaks the
 * request that triggered it: failures are logged. Mail that must arrive goes through the email job queue (Tech_7.6).
 */
export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Used in file names and logs. Never contains personal data. */
  tag: string;
  /** Consumers send once per dedupe key even if an event is delivered twice (Tech_7.6.1). */
  dedupeKey?: string;
};

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<{ id: string }>;
}

class ResendProvider implements EmailProvider {
  readonly name = "resend";
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}
  async send(message: EmailMessage): Promise<{ id: string }> {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        "content-type": "application/json",
        ...(message.dedupeKey ? { "idempotency-key": message.dedupeKey.slice(0, 256) } : {}),
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        tags: [{ name: "kind", value: message.tag.replace(/[^A-Za-z0-9_-]/g, "_") }],
      }),
    });
    if (!res.ok) throw new Error(`Email provider answered ${res.status}`);
    const body = (await res.json()) as { id?: string };
    return { id: body.id ?? "unknown" };
  }
}

/**
 * Plain SMTP. Defaults suit Gmail with an app password (smtp.gmail.com, port 465 over TLS).
 * Gmail caps a normal account at about 500 messages a day and rewrites the From address to the
 * signed-in account, so it is a stop-gap until a domain-based provider is set up.
 */
class SmtpProvider implements EmailProvider {
  readonly name = "smtp";
  private readonly transport: Transporter;
  constructor(
    host: string,
    port: number,
    user: string,
    pass: string,
    private readonly from: string,
  ) {
    this.transport = createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  async send(message: EmailMessage): Promise<{ id: string }> {
    const info = await this.transport.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    return { id: info.messageId ?? "unknown" };
  }
}

/** Writes messages to a folder. Used locally and by the end-to-end tests to read links. */
class FileProvider implements EmailProvider {
  readonly name = "file";
  constructor(private readonly dir: string) {}
  async send(message: EmailMessage): Promise<{ id: string }> {
    const id = uuidv7();
    try {
      await mkdir(this.dir, { recursive: true });
      await writeFile(
        join(this.dir, `${Date.now()}-${message.tag}-${id.slice(0, 8)}.json`),
        JSON.stringify({ id, ...message, at: new Date().toISOString() }, null, 2),
      );
    } catch {
      // Read-only file system (a serverless host with no email provider): note it and move on.
      logger.warn("email not delivered: no provider configured", {
        tag: message.tag,
        to: maskEmail(message.to),
      });
    }
    return { id };
  }
}

let provider: EmailProvider | undefined;

export function getEmailProvider(): EmailProvider {
  if (provider) return provider;
  const env = serverEnv();
  if (env.SMTP_USER && env.SMTP_PASS) {
    provider = new SmtpProvider(
      env.SMTP_HOST ?? "smtp.gmail.com",
      env.SMTP_PORT ?? 465,
      env.SMTP_USER,
      // Google shows app passwords in four groups separated by spaces. The spaces are not part of it.
      env.SMTP_PASS.replace(/\s+/g, ""),
      env.EMAIL_FROM ?? `Kaleva <${env.SMTP_USER}>`,
    );
  } else if (env.RESEND_API_KEY) {
    provider = new ResendProvider(env.RESEND_API_KEY, env.EMAIL_FROM ?? "Kaleva <no-reply@kaleva.example>");
  } else {
    provider = new FileProvider(env.EMAIL_DIR ?? join(process.cwd(), ".dev-emails"));
  }
  return provider;
}

/** Tests replace the provider to capture messages. Pass undefined to restore. */
export function setEmailProvider(next: EmailProvider | undefined): void {
  provider = next;
}

/**
 * Best effort: used by flows where a mail failure must not break the request (sign-up, invitations).
 * Accepts a message or a promise of one, because templates render asynchronously. Failures are
 * logged, never thrown. Mail that must be retried goes through the email job queue instead.
 */
export async function sendEmail(message: EmailMessage | Promise<EmailMessage>): Promise<void> {
  let resolved: EmailMessage | undefined;
  try {
    resolved = await message;
    await getEmailProvider().send(resolved);
    logger.info("email sent", { tag: resolved.tag, to: maskEmail(resolved.to) });
  } catch (error) {
    logger.error("email failed", {
      tag: resolved?.tag ?? "unknown",
      to: resolved ? maskEmail(resolved.to) : "unknown",
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Sends once and throws on failure, so the job queue can retry with backoff (Tech_7.6.1). */
export async function deliverEmail(message: EmailMessage): Promise<{ id: string }> {
  const result = await getEmailProvider().send(message);
  logger.info("email sent", { tag: message.tag, to: maskEmail(message.to) });
  return result;
}

/** Collects messages in memory. For tests. */
export class MemoryEmailProvider implements EmailProvider {
  readonly name = "memory";
  readonly sent: EmailMessage[] = [];
  async send(message: EmailMessage): Promise<{ id: string }> {
    this.sent.push(message);
    return { id: uuidv7() };
  }
}
