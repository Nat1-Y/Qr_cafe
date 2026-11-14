import { Logger } from "@nestjs/common";
import { createTransport, type Transporter } from "nodemailer";

// Outgoing email, used for security notices to the platform team. It is
// switched on by setting SMTP_HOST (plus SMTP_USER / SMTP_PASS for most
// providers). With no SMTP_HOST nothing is sent and nothing breaks.

const logger = new Logger("Mailer");
let transport: Transporter | null | undefined;

function getTransport(): Transporter | null {
  if (transport !== undefined) return transport;
  const host = String(process.env.SMTP_HOST ?? "").trim();
  if (!host) return (transport = null);
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = String(process.env.SMTP_USER ?? "").trim();
  transport = createTransport({
    host,
    port,
    secure: port === 465,
    auth: user ? { user, pass: process.env.SMTP_PASS ?? "" } : undefined,
    // A slow mail server must never hold anything up for long.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transport;
}

/** Tests put their own transport here; `undefined` goes back to the environment's. */
export function setMailTransport(next: Transporter | null | undefined) {
  transport = next;
}

export function mailIsSetUp(): boolean {
  return getTransport() !== null;
}

/**
 * Sends one plain-text email. Never throws: a notice that can't be sent is
 * logged, and the action it was about carries on. Returns whether it was sent.
 */
export async function sendMail(message: { to: string; subject: string; text: string }): Promise<boolean> {
  const t = getTransport();
  if (!t || !message.to) return false;
  try {
    await t.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || "no-reply@localhost",
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
    return true;
  } catch (err: any) {
    logger.warn(`Couldn't send "${message.subject}": ${err?.message ?? err}`);
    return false;
  }
}
