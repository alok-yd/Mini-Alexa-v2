import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import pg from 'pg';

const { Pool } = pg;
let pool;
let schemaPromise;

export function isDatabaseConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

export function getPool() {
  if (!process.env.DATABASE_URL) {
    const error = new Error('Persistent storage is not configured. Add DATABASE_URL to the Render environment.');
    error.statusCode = 503;
    throw error;
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.PG_POOL_MAX || 5),
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30_000,
      ...(process.env.PG_SSL === 'true' ? { ssl: { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false' } } : {}),
    });
    pool.on('error', (error) => console.error('Unexpected PostgreSQL pool error:', error));
  }
  return pool;
}

export async function ensureDatabase() {
  const connection = getPool();
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await connection.query(
        'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
      );
      const currentFile = fileURLToPath(import.meta.url);
      const migrationDirectory = resolve(dirname(currentFile), 'migrations');
      const migrations = (await readdir(migrationDirectory))
        .filter((name) => /^\\d+_[a-z0-9_-]+\\.sql$/i.test(name))
        .sort();

      for (const name of migrations) {
        const client = await connection.connect();
        try {
          await client.query('BEGIN');
          const existing = await client.query('SELECT name FROM schema_migrations WHERE name = $1', [name]);
          if (!existing.rowCount) {
            const sql = await readFile(resolve(migrationDirectory, name), 'utf8');
            await client.query(sql);
            await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      }
      return connection;
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

export async function closeDatabase() {
  if (!pool) return;
  const current = pool;
  pool = null;
  schemaPromise = null;
  await current.end();
}
