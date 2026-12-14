export async function fingerprint(rows) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(rows)),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export function differences(base, rows) {
  const before = new Map(base),
    after = new Map(rows);
  if (base.some(([k]) => !after.has(k))) throw Error("Truncated release");
  return {
    added: rows.filter(([k]) => !before.has(k)).length,
    revisions: rows.filter(([k, v]) => before.has(k) && before.get(k) !== v)
      .length,
  };
}
export async function history(db, id) {
  if (!db) return [];
  const { results } = await db
    .prepare(
      "SELECT r.checked,r.digest,r.revisions,r.added,v.period,v.count,v.value FROM refreshes r JOIN releases v ON v.series=r.series AND v.digest=r.digest WHERE r.series=? ORDER BY r.slot DESC LIMIT 25",
    )
    .bind(id)
    .all();
  return results;
}
export async function latestFeed(db, id) {
  if (!db) return null;
  const row = await db
    .prepare(
      "SELECT r.checked,v.payload,r.digest FROM refreshes r JOIN releases v ON v.series=r.series AND v.digest=r.digest WHERE r.series=? ORDER BY r.slot DESC LIMIT 1",
    )
    .bind(id)
    .first();
  let details = null;
  if (row)
    try {
      details = await db
        .prepare(
          "SELECT provider,verified FROM feed_state WHERE series=? AND digest=? AND ok=1",
        )
        .bind(id, row.digest)
        .first();
    } catch {}
  return row
    ? {
        via: details?.provider,
        verified: details?.verified,
        checked: row.checked,
        digest: row.digest,
        rows: JSON.parse(row.payload),
        live: true,
      }
    : null;
}
export async function archive(db, id, checked, rows, baseline) {
  const digest = await fingerprint(rows),
    changes = differences(baseline, rows);
  const slot = Math.floor(Date.parse(checked) / 21600000);
  if (db)
    await db.batch([
      db
        .prepare(
          "INSERT OR IGNORE INTO releases (series,digest,observed,period,count,value,payload) VALUES (?,?,?,?,?,?,?)",
        )
        .bind(
          id,
          digest,
          checked,
          rows.at(-1)[0],
          rows.length,
          rows.at(-1)[1],
          JSON.stringify(rows),
        ),
      db
        .prepare(
          "INSERT OR IGNORE INTO refreshes (series,slot,checked,digest,revisions,added) VALUES (?,?,?,?,?,?)",
        )
        .bind(id, slot, checked, digest, changes.revisions, changes.added),
    ]);
  return { rows, checked, live: true, digest, ...changes };
}

// Store the last attempt independently of the hourly totals. A recovery clears
// the current warning for that source only. Prior incidents stay in health.
export async function recordFeed(
  db,
  id,
  ok,
  provider,
  verified,
  period,
  digest,
  at = new Date().toISOString(),
) {
  if (!db) return;
  await db
    .prepare(
      "INSERT INTO feed_state (series,attempted,ok,provider,verified,period,digest) VALUES(?,?,?,?,?,?,?) ON CONFLICT(series) DO UPDATE SET attempted=excluded.attempted,ok=excluded.ok,provider=excluded.provider,verified=excluded.verified,period=excluded.period,digest=excluded.digest WHERE excluded.attempted>=feed_state.attempted",
    )
    .bind(id, at, ok ? 1 : 0, provider, verified, period, digest)
    .run();
}
