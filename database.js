// Local SQL adapter for the same prepared statements used by the hosted Worker.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
export function openDatabase(file = "daymark.sqlite") {
  const conn = new DatabaseSync(file);
  conn.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS migrations (file TEXT PRIMARY KEY)",
  );
  const tx = (fn) => {
    conn.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      conn.exec("COMMIT");
      return out;
    } catch (e) {
      conn.exec("ROLLBACK");
      throw e;
    }
  };
  tx(() => {
    for (const f of readdirSync("drizzle")
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      if (conn.prepare("SELECT 1 FROM migrations WHERE file=?").get(f))
        continue;
      conn.exec(readFileSync("drizzle/" + f, "utf8"));
      conn.prepare("INSERT INTO migrations VALUES(?)").run(f);
    }
  });
  return {
    prepare: (q) => ({
      bind: (...args) => ({
        run: () => conn.prepare(q).run(...args),
        first: () => conn.prepare(q).get(...args),
        all: () => ({ results: conn.prepare(q).all(...args) }),
      }),
    }),
    batch: (stmts) => tx(() => stmts.map((s) => s.run())),
    close: () => conn.close(),
  };
}
