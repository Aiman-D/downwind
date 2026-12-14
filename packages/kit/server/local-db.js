// The small part of Cloudflare D1's interface that the neighbour server uses, over Node's
// own SQLite, so local runs and tests use the same SQL as production.

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

class Statement {
  constructor(db, sql, values = []) { this.db = db; this.sql = sql; this.values = values; }
  bind(...values) { return new Statement(this.db, this.sql, values); }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.values) }; }
  async run() { return { meta: { changes: Number(this.db.prepare(this.sql).run(...this.values).changes) } }; }
}

export function localDb(file = ":memory:") {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  return {
    prepare: (sql) => new Statement(db, sql),
    batch: async (statements) => { const out = []; for (const one of statements) out.push(await one.run()); return out; },
    close: () => db.close(),
  };
}
