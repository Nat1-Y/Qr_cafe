# Platform admin sign-in

Platform admins (NYT) have their own sign-in page: **`/admin`**, for example
https://qrcafe.e-ticketoffice.com/admin. It is not linked from any other page.

- **Only platform admins get in there.** Owners and staff are refused, and
  platform admins are refused on `/login`, `/<business>` and `/branch`.
  Both get the usual "Wrong username or password", so nothing shows that the
  account exists elsewhere.
- **Two steps.** First the password, then a 6-digit code from an authenticator
  app (Google Authenticator, Microsoft Authenticator, Authy). Every platform
  admin must use it.
- **First sign-in sets it up.** After the right password the page shows a QR
  code (and the same key as text). Scan it, type the code, and you are in.
  Until the first right code, the same QR code is shown again on every try.
- **Each code works once.** A wrong code counts like a wrong password: after 8
  wrong tries in 15 minutes the account waits.
- **Short session.** A platform admin is signed in for 2 hours, then signs in
  again at `/admin`. (Owners and managers stay at 8 hours.)
- **Written down and emailed.** Every platform admin sign-in is added to the
  platform's activity list ("Platform admin signed in", with the network
  address and browser). If `ADMIN_ALERT_EMAIL` and `SMTP_HOST` are set,
  an email goes to that address too.

## Lost phone, or a new phone

On the server (Coolify: backend service, then Terminal):

```
node scripts/set-superadmin.js --reset-two-step
```

The next sign-in at `/admin` shows a new QR code. If you think someone else
knows the password, change both at once:

```
node scripts/set-superadmin.js --password-only --reset-two-step
```

The saved key is encrypted with `JWT_SECRET`. If `JWT_SECRET` is ever
changed, the old key can't be read and you must run `--reset-two-step`.

## Email settings (backend)

| Setting | Example |
|---|---|
| `ADMIN_ALERT_EMAIL` | `team@example.com` (where notices go) |
| `SMTP_HOST` | `smtp.gmail.com` (empty = no email) |
| `SMTP_PORT` | `587` (465 = SSL) |
| `SMTP_USER`, `SMTP_PASS` | the mail account (for Gmail, an app password) |
| `SMTP_FROM` | `QR Cafe <no-reply@example.com>` |

## API

`POST /api/auth/admin/login` with `{ username, password }` answers
`{ status: "code_required" }`, or the first time
`{ status: "setup_required", secret, otpauth_url }`. Send it again with
`code` to sign in. `POST /api/auth/login` no longer accepts platform admins.
