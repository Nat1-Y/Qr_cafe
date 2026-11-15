import { Injectable } from "@nestjs/common";
import db from "../../db/drizzle";
import { platformAuditLogs } from "../../db/tables";
import { sendMail } from "../../common/mail/mailer";

/**
 * After a platform admin signs in (at /admin, with username and password):
 * the sign-in is written to the platform's activity list, and — when
 * ADMIN_ALERT_EMAIL and SMTP_HOST are set — emailed to the team.
 */
@Injectable()
export class AdminSignInService {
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
        "If this was NOT you, change the admin password now:",
        "  node scripts/set-superadmin.js --password-only",
      ].join("\n"),
    });
  }
}
