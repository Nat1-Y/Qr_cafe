import { Injectable, Logger } from "@nestjs/common";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import db from "../../db/drizzle";
import { platformAuditLogs, userTwoStep } from "../../db/tables";
import {
  matchTotp,
  newTotpSecret,
  openSecret,
  otpauthUrl,
  sealSecret,
} from "../../common/security/totp";
import { sendMail } from "../../common/mail/mailer";

/** The name authenticator apps show next to the code. */
const ISSUER = "QR Cafe Admin";

export type TwoStepState =
  /** The app is set up: a code is needed to get in. */
  | { state: "ready" }
  /** Not set up yet: show this secret (as a QR code) and ask for the first code. */
  | { state: "setup"; secret: string; otpauth_url: string };

/**
 * The second sign-in step for platform admins: a 6-digit code from an
 * authenticator app, on top of the password. Every platform admin must have
 * it; the first sign-in sets it up.
 */
@Injectable()
export class AdminSignInService {
  private readonly logger = new Logger(AdminSignInService.name);

  private async row(userId: string) {
    const [row] = await db.select().from(userTwoStep).where(eq(userTwoStep.user_id, userId)).limit(1);
    return row ?? null;
  }

  /** Where this admin stands. Call only after the password was right. */
  async state(user: { id: string; username?: string | null }): Promise<TwoStepState> {
    const row = await this.row(user.id);
    if (row?.enabled_at) return { state: "ready" };

    // Keep the same secret until it is confirmed, so reloading the page does
    // not undo a QR code that was already scanned.
    let secret = row ? openSecret(row.secret) : null;
    if (!secret) {
      secret = newTotpSecret();
      await db
        .insert(userTwoStep)
        .values({ user_id: user.id, secret: sealSecret(secret) })
        .onConflictDoUpdate({
          target: userTwoStep.user_id,
          set: { secret: sealSecret(secret), enabled_at: null, last_step: null, updated_at: new Date() },
        });
    }
    return { state: "setup", secret, otpauth_url: otpauthUrl(secret, user.username || "admin", ISSUER) };
  }

  /**
   * Is this code right, and not used before? A right first code also finishes
   * the set-up. Each code is accepted once, even if two requests race.
   */
  async checkCode(userId: string, code: unknown): Promise<boolean> {
    const row = await this.row(userId);
    if (!row) return false;
    const secret = openSecret(row.secret);
    if (!secret) {
      this.logger.error(
        "A saved two-step secret can't be read (was JWT_SECRET changed?). Run: node scripts/set-superadmin.js --reset-two-step",
      );
      return false;
    }
    const step = matchTotp(secret, code, row.last_step ?? null);
    if (step === null) return false;
    const claimed = await db
      .update(userTwoStep)
      .set({ last_step: step, enabled_at: row.enabled_at ?? new Date(), updated_at: new Date() })
      .where(
        and(
          eq(userTwoStep.user_id, userId),
          or(isNull(userTwoStep.last_step), lt(userTwoStep.last_step, step)),
        ),
      )
      .returning({ user_id: userTwoStep.user_id });
    return claimed.length > 0;
  }

  /** Writes the sign-in to the platform's activity list and emails the team. */
  async recordSignIn(
    user: { id: string; username?: string | null; name?: string | null },
    from: { ip?: string; userAgent?: string },
  ) {
    const who = user.username || user.name || "admin";
    const ip = from.ip || "unknown";
    const device = (from.userAgent || "unknown").slice(0, 300);
    try {
      await db.insert(platformAuditLogs).values({
        actor_user_id: user.id,
        actor_username: who,
        action: "admin.sign_in",
        target_type: "user",
        target_id: user.id,
        target_label: who,
        metadata: { ip, user_agent: device },
      });
    } catch {
      // The activity list must not block a sign-in.
    }

    const to = String(process.env.ADMIN_ALERT_EMAIL ?? "").trim();
    if (!to) return;
    const when = new Date().toISOString().replace("T", " ").slice(0, 19);
    // Not awaited by the caller's response: see AuthController.adminLogin.
    await sendMail({
      to,
      subject: `QR Café: platform admin "${who}" signed in`,
      text: [
        `The platform admin account "${who}" just signed in.`,
        "",
        `Time: ${when} UTC`,
        `Network address: ${ip}`,
        `Browser: ${device}`,
        "",
        "If this was you, you don't need to do anything.",
        "If this was NOT you, change the admin password now and set the sign-in code up again:",
        "  node scripts/set-superadmin.js --password-only --reset-two-step",
      ].join("\n"),
    });
  }
}
