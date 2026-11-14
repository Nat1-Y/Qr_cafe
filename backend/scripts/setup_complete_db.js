const { Client } = require('pg');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { generatePassword } = require('./password-gen');
const { randomInt } = require('crypto');

async function init() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  console.log('1. Connected to PostgreSQL.');

  console.log('2. Resetting public schema...');
  await client.query('DROP SCHEMA IF EXISTS public CASCADE;');
  await client.query('CREATE SCHEMA public;');
  await client.query('GRANT ALL ON SCHEMA public TO postgres;');
  await client.query('GRANT ALL ON SCHEMA public TO public;');

  console.log('3. Applying complete DDL schema from schema.sql...');
  const schemaPath = path.join(__dirname, 'schema.sql');
  const ddl = fs.readFileSync(schemaPath, 'utf8');
  await client.query(ddl);
  console.log('   Schema applied successfully.');

  await seedDefaults(client);

  await client.end();
}

/**
 * Default tenant + one login per role. Shared with docker-entrypoint.js, which
 * runs it once on a brand-new database.
 */
async function seedDefaults(client) {
  console.log('4. Seeding default tenant...');
  const BIZ_ID = '00000000-0000-0000-0000-000000000001';
  const BRANCH_ID = '00000000-0000-0000-0000-000000000002';
  await client.query(`
    INSERT INTO businesses (id, name, slug)
    VALUES ('${BIZ_ID}', 'Default Business', 'default-business')
    ON CONFLICT (id) DO NOTHING;
  `);
  await client.query(`
    INSERT INTO branches (id, business_id, name, slug)
    VALUES ('${BRANCH_ID}', '${BIZ_ID}', 'Main Branch', 'main-branch')
    ON CONFLICT (id) DO NOTHING;
  `);

  console.log('5. Seeding users...');
  // Super admin login comes from SUPERADMIN_USERNAME / SUPERADMIN_PASSWORD; with
  // no password set, a strong one is generated and printed once below.
  const superUsername = process.env.SUPERADMIN_USERNAME || 'platformadmin';
  const superPassword = process.env.SUPERADMIN_PASSWORD || generatePassword();
  const superHash = await bcrypt.hash(superPassword, 10);
  // Every first-boot login gets its own random password and PIN, printed once
  // below. There are no well-known demo passwords to forget to change.
  const ownerPassword = generatePassword();
  const adminPassword = generatePassword();
  const staffPassword = generatePassword();
  const staffPin = String(randomInt(0, 10000)).padStart(4, '0');
  const ownerHash = await bcrypt.hash(ownerPassword, 10);
  const adminHash = await bcrypt.hash(adminPassword, 10);
  const staffHash = await bcrypt.hash(staffPassword, 10);
  const pinHash = await bcrypt.hash(staffPin, 10);

  // Platform Super Admin
  await client.query(`
    INSERT INTO users (id, username, name, password_hash, role, is_active)
    VALUES ('00000000-0000-0000-0000-0000000000a1', $2, 'Platform Super Admin', $1, 'super_admin', true)
    ON CONFLICT DO NOTHING;
  `, [superHash, superUsername]);

  // Business Owner
  await client.query(`
    INSERT INTO users (id, business_id, username, name, password_hash, role, is_active)
    VALUES ('00000000-0000-0000-0000-0000000000b1', '${BIZ_ID}', 'owner', 'Business Owner', $1, 'owner', true)
    ON CONFLICT DO NOTHING;
  `, [ownerHash]);

  // Branch Admin
  await client.query(`
    INSERT INTO users (id, business_id, branch_id, username, name, password_hash, pin_hash, role, is_active)
    VALUES ('00000000-0000-0000-0000-0000000000c1', '${BIZ_ID}', '${BRANCH_ID}', 'admin', 'Branch Admin', $1, $2, 'admin', true)
    ON CONFLICT DO NOTHING;
  `, [adminHash, pinHash]);

  // Cashier
  await client.query(`
    INSERT INTO users (id, business_id, branch_id, username, name, password_hash, pin_hash, role, is_active)
    VALUES ('00000000-0000-0000-0000-0000000000d1', '${BIZ_ID}', '${BRANCH_ID}', 'cashier1', 'Mike Cashier', $1, $2, 'cashier', true)
    ON CONFLICT DO NOTHING;
  `, [staffHash, pinHash]);

  // Waiter
  await client.query(`
    INSERT INTO users (id, business_id, branch_id, username, name, password_hash, pin_hash, role, is_active)
    VALUES ('00000000-0000-0000-0000-0000000000e1', '${BIZ_ID}', '${BRANCH_ID}', 'waiter1', 'Sarah Waiter', $1, $2, 'cafe_waiter', true)
    ON CONFLICT DO NOTHING;
  `, [staffHash, pinHash]);

  console.log('\n=========================================');
  console.log('  DATABASE INITIALIZED SUCCESSFULLY!');
  console.log('=========================================');
  console.log('Credentials:');
  console.log(`  Super Admin: ${superUsername} / ${process.env.SUPERADMIN_PASSWORD ? '(SUPERADMIN_PASSWORD)' : superPassword + '  <- save this now'}`);
  console.log(`  Owner:       owner      / ${ownerPassword}`);
  console.log(`  Admin:       admin      / ${adminPassword}    (PIN: ${staffPin})`);
  console.log(`  Cashier:     cashier1   / ${staffPassword} (PIN: ${staffPin})`);
  console.log(`  Waiter:      waiter1    / ${staffPassword} (PIN: ${staffPin})`);
  console.log('  Save these now: they are shown only this once.');
  console.log('=========================================\n');
}

module.exports = { seedDefaults };

if (require.main === module) {
  init().catch(err => {
    console.error('Fatal initialization error:', err);
    process.exit(1);
  });
}
