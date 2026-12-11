import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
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
    const migrationPath = fileURLToPath(new URL('./migrations/001_initial.sql', import.meta.url));
    schemaPromise = readFile(migrationPath, 'utf8')
      .then((sql) => connection.query(sql))
      .catch((error) => {
        schemaPromise = null;
        throw error;
      });
  }
  await schemaPromise;
  return connection;
}

export async function closeDatabase() {
  if (!pool) return;
  const current = pool;
  pool = null;
  schemaPromise = null;
  await current.end();
}
