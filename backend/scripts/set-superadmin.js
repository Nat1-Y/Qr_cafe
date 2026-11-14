#!/usr/bin/env node
// Change the platform super admin's sign-in name and/or password.
//
//   pnpm superadmin:set --username platformadmin            (new random password)
//   pnpm superadmin:set --username platformadmin --password "my pass"
//   pnpm superadmin:set --password-only                      (keep name, new random password)
//   pnpm superadmin:set --reset-two-step                     (lost phone: set the sign-in code up again)
//
// --reset-two-step works alone or with the others. The next sign-in at /admin
// then shows a new QR code for the authenticator app.
//
// In Docker:  docker compose exec backend node scripts/set-superadmin.js --username ...
//
// Uses DATABASE_URL (from the environment or backend/.env). A generated
// password is printed once and never stored anywhere but as a bcrypt hash.
const path = require('path');
try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
} catch {
  // dotenv is optional (env may already be set, e.g. in Docker)
}
const { Client } = require('pg');
const bcrypt = require('bcryptjs');
const { generatePassword } = require('./password-gen');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const username = arg('username')?.trim();
  const passwordOnly = process.argv.includes('--password-only');
  const resetTwoStep = process.argv.includes('--reset-two-step');
  let password = arg('password');
  // --reset-two-step alone leaves the name and password as they are.
  const changeLogin = !!username || passwordOnly || password !== undefined;

  if (!changeLogin && !resetTwoStep) {
    console.error(
      'Usage: set-superadmin --username <name> [--password <pass>]  |  --password-only  |  --reset-two-step',
    );
    process.exit(1);
  }
  if (username && !/^[a-zA-Z0-9._-]{3,50}$/.test(username)) {
    console.error('Username: 3-50 letters, numbers, dot, dash or underscore.');
    process.exit(1);
  }
  if (password !== undefined && password.length < 10) {
    console.error('Password must be at least 10 characters.');
    process.exit(1);
  }
  const generated = changeLogin && password === undefined;
  if (generated) password = generatePassword();

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows: admins } = await client.query(
      "SELECT id, username FROM users WHERE role = 'super_admin' ORDER BY created_at",
    );
    if (admins.length !== 1) {
      throw new Error(
        `Expected exactly one super admin, found ${admins.length}. Change it from the platform Users page instead.`,
      );
    }
    const admin = admins[0];

    if (username && username !== admin.username) {
      const { rows: taken } = await client.query(
        'SELECT 1 FROM users WHERE lower(username) = lower($1) AND id <> $2 LIMIT 1',
        [username, admin.id],
      );
      if (taken.length) throw new Error(`The username "${username}" is already used by another account.`);
    }

    if (changeLogin) {
      const rounds = parseInt(process.env.BCRYPT_SALT_ROUNDS || '10', 10);
      const hash = await bcrypt.hash(password, rounds);
      await client.query(
        'UPDATE users SET username = $1, password_hash = $2, updated_at = now() WHERE id = $3',
        [username || admin.username, hash, admin.id],
      );
    }
    if (resetTwoStep) {
      await client.query('DELETE FROM user_two_step WHERE user_id = $1', [admin.id]);
    }

    console.log('\nSuper admin updated.');
    console.log(`  Username: ${username || admin.username}${username && username !== admin.username ? `   (was ${admin.username})` : ''}`);
    if (changeLogin) {
      console.log(`  Password: ${generated ? password + '   <- save this now, it is not shown again' : '(the one you gave)'}`);
    }
    if (resetTwoStep) {
      console.log('  Sign-in code: cleared. Sign in at /admin now and scan the new QR code.');
    }
    console.log('');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
