import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { Client } from 'pg';
import { databaseName, serverUrl, testDatabaseUrl } from './database';

/** Recreates the test database and applies the real migration files. */
export default async () => {
  const admin = new Client({ connectionString: serverUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${databaseName}`);
  await admin.end();

  const db = new Client({ connectionString: testDatabaseUrl });
  await db.connect();
  const dir = path.join(__dirname, '../prisma/migrations');
  for (const entry of readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()) {
    await db.query(readFileSync(path.join(dir, entry, 'migration.sql'), 'utf8'));
  }
  await db.end();
};
