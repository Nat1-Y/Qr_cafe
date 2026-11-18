# Platform admin sign-in

Platform admins (NYT) have their own sign-in page: **`/admin`**, for example
https://qrcafe.fikrekunspagna22.com/admin. It is not linked from any other page.

- **Only platform admins get in there.** Owners and staff are refused, and
  platform admins are refused on `/login`, `/<business>` and `/branch`.
  Both get the usual "Wrong username or password", so nothing shows that the
  account exists elsewhere.
- **Username and password.** Wrong passwords are counted: after 8 wrong tries
  in 15 minutes the account waits.
- **Short session.** A platform admin is signed in for 2 hours, then signs in
  again at `/admin`. (Owners and managers stay at 8 hours.)
- **Written down and emailed.** Every platform admin sign-in is added to the
  platform's activity list ("Platform admin signed in", with the network
  address and browser). If `ADMIN_ALERT_EMAIL` and `SMTP_HOST` are set,
  an email goes to that address too.

## Forgot the password, or someone else may know it

On the server (Coolify: backend service, then Terminal):

```
node scripts/set-superadmin.js --password-only
```

It prints a new strong password once. Save it.

## Email settings (backend)

| Setting | Example |
|---|---|
| `ADMIN_ALERT_EMAIL` | `team@example.com` (where notices go) |
| `SMTP_HOST` | `smtp.gmail.com` (empty = no email) |
| `SMTP_PORT` | `587` (465 = SSL) |
| `SMTP_USER`, `SMTP_PASS` | the mail account (for Gmail, an app password) |
| `SMTP_FROM` | `QR Cafe <no-reply@example.com>` |

## API

`POST /api/auth/admin/login` with `{ username, password }` answers with the
user and a sign-in token. `POST /api/auth/login` does not accept platform
admins.
