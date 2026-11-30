// Creates the database (if needed), applies src/schema.sql, and adds columns
// introduced after the first release to existing databases. Safe to re-run.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const schema = await fs.readFile(path.join(here, '../src/schema.sql'), 'utf8');
const { database, ...conn } = config.db;

const connection = await mysql.createConnection({ ...conn, multipleStatements: true });
try {
  await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
} catch (err) {
  // A login limited to one database (recommended on shared hosts) may not be allowed to run
  // CREATE DATABASE even when the database exists; carry on if USE succeeds.
  console.log(`Note: could not create "${database}" (${err.code}); using it if it already exists.`);
}
await connection.query(`USE \`${database}\``);
await connection.query(schema);

const ADDED_COLUMNS = [
  ['users', 'password_changed_at', 'DATETIME(3) NULL AFTER plan_expires_at'],
  ['listings', 'reminder_sent_at', 'DATETIME NULL AFTER last_confirmed_at'],
  ['users', 'status', "ENUM('active','suspended') NOT NULL DEFAULT 'active' AFTER password_changed_at"],
  ['users', 'suspended_reason', 'VARCHAR(255) NULL AFTER status'],
  ['users', 'suspended_at', 'DATETIME NULL AFTER suspended_reason'],
  ['users', 'sessions_revoked_at', 'DATETIME(3) NULL AFTER suspended_at'],
  ['users', 'whatsapp', 'TINYINT(1) NOT NULL DEFAULT 1 AFTER phone'],
  ['listings', 'lat', 'DECIMAL(9,6) NULL AFTER address'],
  ['listings', 'lng', 'DECIMAL(9,6) NULL AFTER lat'],
  ['listing_images', 'hash', 'CHAR(64) NULL AFTER position'],
  ['users', 'totp_secret', 'VARCHAR(255) NULL AFTER sessions_revoked_at'],
  ['users', 'totp_enabled_at', 'DATETIME NULL AFTER totp_secret'],
  ['users', 'totp_last_step', 'BIGINT NULL AFTER totp_enabled_at'],
  ['listings', 'furnishing', "ENUM('unfurnished','semi_furnished','furnished') NULL AFTER bathrooms"],
];

for (const [table, column, definition] of ADDED_COLUMNS) {
  const [rows] = await connection.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [database, table, column],
  );
  if (!rows.length) {
    await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    console.log(`Added ${table}.${column}`);
  }
}

// Columns whose type changed after they were first created: [table, column, new definition, check].
// `check` reads information_schema.COLUMNS and returns true when the column is already up to date.
const CHANGED_COLUMNS = [
  // Millisecond precision so a revocation can't round down to before a token issued in the same second.
  ['users', 'password_changed_at', 'DATETIME(3) NULL', (c) => Number(c.DATETIME_PRECISION) >= 3],
  ['users', 'sessions_revoked_at', 'DATETIME(3) NULL', (c) => Number(c.DATETIME_PRECISION) >= 3],
];

for (const [table, column, definition, isCurrent] of CHANGED_COLUMNS) {
  const [[col]] = await connection.query(
    'SELECT DATETIME_PRECISION FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [database, table, column],
  );
  if (col && !isCurrent(col)) {
    await connection.query(`ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` ${definition}`);
    console.log(`Updated ${table}.${column} to ${definition}`);
  }
}

// Indexes added after a table was first created (CREATE TABLE IF NOT EXISTS won't add them).
const ADDED_INDEXES = [
  ['listing_images', 'idx_images_hash', '(hash)'],
];

for (const [table, index, columns] of ADDED_INDEXES) {
  const [rows] = await connection.query(
    'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?',
    [database, table, index],
  );
  if (!rows.length) {
    await connection.query(`ALTER TABLE \`${table}\` ADD INDEX \`${index}\` ${columns}`);
    console.log(`Added index ${table}.${index}`);
  }
}

await connection.end();
console.log(`Database "${database}" is ready.`);
