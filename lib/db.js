// Postgres access. Uses DATABASE_URL (Neon or any Postgres) when set,
// otherwise an embedded Postgres (PGlite) stored in dataDir/pg so the app runs locally with no setup.
import fs from 'node:fs';
import path from 'node:path';
import SCHEMA from '../db/schema.js';

export async function openDb({ url = process.env.DATABASE_URL, dataDir }) {
  let db;
  if (url) {
    const { default: pg } = await import('pg');
    const local = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
    // TLS is set explicitly below (verify-full), so drop sslmode from the URL to avoid pg's alias warning.
    const cs = new URL(url); cs.searchParams.delete('sslmode');
    const pool = new pg.Pool({ connectionString: cs.toString(), max: 5, idleTimeoutMillis: 30_000, ssl: local || /sslmode=disable/.test(url) ? undefined : { rejectUnauthorized: true } });
    pool.on('error', e => console.error('Postgres pool error:', e.message));
    if (process.env.VERCEL) {
      // Lets Vercel close idle connections cleanly before an instance is suspended.
      const { attachDatabasePool } = await import('@vercel/functions');
      attachDatabasePool(pool);
    }
    db = {
      kind: 'postgres',
      label: `${cs.hostname}/${cs.pathname.slice(1)}`,
      query: (sql, params) => pool.query(sql, params),
      exec: sql => pool.query(sql),
      async tx(fn) {
        const c = await pool.connect();
        try { await c.query('BEGIN'); const r = await fn({ query: (s, p) => c.query(s, p) }); await c.query('COMMIT'); return r; }
        catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
        finally { c.release(); }
      },
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = path.join(dataDir, 'pg');
    fs.mkdirSync(dir, { recursive: true });
    const pg = new PGlite(dir);
    await pg.waitReady;
    db = {
      kind: 'pglite',
      label: `embedded Postgres (${dir})`,
      query: (sql, params) => pg.query(sql, params),
      exec: sql => pg.exec(sql),
      // PGlite has a single connection, so a real transaction would block the payment queries made
      // inside it. Locally the server already runs one change at a time, so run the steps directly.
      tx: fn => fn({ query: (s, p) => pg.query(s, p) }),
      close: () => pg.close(),
    };
  }
  await db.exec(SCHEMA);
  return db;
}
