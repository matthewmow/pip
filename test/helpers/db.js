// A D1 lookalike over Node's built-in SQLite, running every real migration, so the tests
// exercise the same SQL the Worker runs. `raw` is the SQLite database, for checking rows directly.
import { readFile, readdir } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS = new URL('../../migrations/', import.meta.url);
const plain = r => (r ? { ...r } : null);

class Stmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...args) { this.args = args; return this; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.args).map(plain) }; }
  async first() { return plain(this.db.prepare(this.sql).get(...this.args)); }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  // Inside a batch: rows for a SELECT or RETURNING, otherwise run it.
  async exec() { return /^\s*select|returning/i.test(this.sql) ? this.all() : { results: [], ...(await this.run()) }; }
}

export async function makeDB() {
  const db = new DatabaseSync(':memory:');
  let queue = Promise.resolve();
  for (const f of (await readdir(MIGRATIONS)).filter(n => n.endsWith('.sql')).sort()) db.exec(await readFile(new URL(f, MIGRATIONS), 'utf8'));
  return {
    raw: db,
    prepare: sql => new Stmt(db, sql),
    batch(stmts) { // all or nothing, like D1; one at a time, since the Worker runs several at once
      const run = async () => {
        db.exec('BEGIN');
        try { const out = []; for (const s of stmts) out.push(await s.exec()); db.exec('COMMIT'); return out; }
        catch (e) { db.exec('ROLLBACK'); throw e; }
      };
      return (queue = queue.then(run, run));
    },
  };
}
