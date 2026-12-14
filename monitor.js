import { benchmark, sources } from "./series.js";
import { fingerprint, differences } from "./ledger.js";
export const policy = "rolling-3m-6v6-v1";

export function scoreWindows(predictions) {
  const items = predictions.slice(-12);
  const measure = (group, key) => {
    const total = group.reduce((a, p) => a + Math.abs(p.truth), 0);
    return group.length === 6 && total > 0
      ? (100 * group.reduce((a, p) => a + Math.abs(p[key] - p.truth), 0)) /
          total
      : null;
  };
  const reference = measure(items.slice(0, 6), "forecast"),
    recent = measure(items.slice(6), "forecast"),
    baseline = measure(items.slice(6), "baseline");
  const status =
    recent == null || reference == null
      ? "insufficient"
      : recent >= Math.max(reference * 1.5, reference + 0.2)
        ? "review"
        : "stable";
  return { reference, recent, baseline, status, items };
}

// Score only a new digest or policy. D1 batches are atomic. A failed insert
// cannot mark a source healthy or make a partial release visible.
export async function persistObservation(
  db,
  id,
  rows,
  baseline,
  checked,
  provider,
  verified,
  reason = "",
  attempted = checked,
) {
  const digest = await fingerprint(rows);
  const changes = differences(baseline, rows);
  const period = rows.at(-1)[0];
  if (!db) return { digest, ...changes };
  const stmt = (sql, ...args) => db.prepare(sql).bind(...args);
  const saved = await stmt(
    "SELECT status FROM model_scores WHERE series=? AND digest=? AND policy=?",
    id,
    digest,
    policy,
  ).first();
  const batch = [];
  if (!saved) {
    const s = scoreWindows(benchmark(rows, 3).predictions);
    batch.push(
      stmt(
        "INSERT OR IGNORE INTO model_scores (series,digest,policy,evaluated,period,status,recent,reference,baseline,details) VALUES(?,?,?,?,?,?,?,?,?,?)",
        id,
        digest,
        policy,
        checked,
        period,
        s.status,
        s.recent,
        s.reference,
        s.baseline,
        JSON.stringify(s.items),
      ),
    );
  }
  const ms = Date.parse(checked);
  if (!reason) {
    batch.push(
      stmt(
        "INSERT OR IGNORE INTO releases (series,digest,observed,period,count,value,payload) VALUES (?,?,?,?,?,?,?)",
        id,
        digest,
        checked,
        period,
        rows.length,
        rows.at(-1)[1],
        JSON.stringify(rows),
      ),
    );
    batch.push(
      stmt(
        "INSERT INTO refreshes (series,slot,checked,digest,revisions,added) VALUES (?,?,?,?,?,?) ON CONFLICT(series,slot) DO UPDATE SET checked=excluded.checked,digest=excluded.digest,revisions=excluded.revisions,added=excluded.added WHERE excluded.checked>refreshes.checked",
        id,
        Math.floor(ms / 21600000),
        checked,
        digest,
        changes.revisions,
        changes.added,
      ),
    );
  }
  batch.push(
    stmt(
      "INSERT INTO feed_state (series,attempted,ok,provider,verified,period,digest) VALUES(?,?,?,?,?,?,?) ON CONFLICT(series) DO UPDATE SET attempted=excluded.attempted,ok=excluded.ok,provider=excluded.provider,verified=excluded.verified,period=excluded.period,digest=excluded.digest WHERE excluded.attempted>=feed_state.attempted",
      id,
      attempted,
      reason ? 0 : 1,
      provider,
      verified,
      period,
      digest,
    ),
  );
  batch.push(
    stmt(
      "INSERT INTO ingest_log (series,slot,attempted,outcome,provider,digest,verified,reason) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(series,slot) DO UPDATE SET attempted=excluded.attempted,outcome=excluded.outcome,provider=excluded.provider,digest=excluded.digest,verified=excluded.verified,reason=excluded.reason WHERE excluded.attempted>ingest_log.attempted",
      id,
      Math.floor(Date.parse(attempted) / 300000),
      attempted,
      reason ? "fallback" : "verified",
      provider,
      digest,
      verified,
      reason,
    ),
  );
  batch.push(
    stmt(
      "DELETE FROM ingest_log WHERE attempted < ?",
      new Date(ms - 90 * 86400000).toISOString(),
    ),
  );
  await db.batch(batch);
  return { digest, ...changes };
}
export async function monitorReport(db) {
  if (!db) throw Error("Database unavailable");
  const { results } = await db
    .prepare(
      `SELECT f.series,f.digest,f.attempted,f.ok,f.provider,f.verified,f.period,
    (SELECT MAX(r.checked) FROM refreshes r WHERE r.series=f.series AND r.digest=f.digest) AS sourceChecked,
    m.status,m.evaluated,m.reference,m.recent,m.baseline,m.details,
    (SELECT reason FROM ingest_log l WHERE l.series=f.series ORDER BY slot DESC LIMIT 1) AS reason
    FROM feed_state f LEFT JOIN model_scores m ON f.series=m.series AND f.digest=m.digest AND m.policy=?`,
    )
    .bind(policy)
    .all();
  const byId = new Map(results.map((r) => [r.series, r]));
  return {
    policy,
    signals: Object.keys(sources).map((id) => {
      const { details, ...rest } = byId.get(id) || { series: id };
      return { ...rest, items: details ? JSON.parse(details) : [] };
    }),
  };
}
export async function publicCatalog(db, seed) {
  if (!db) return seed;
  const { results } = await db
    .prepare(
      `SELECT r.series,r.payload,r.period,f.checked,s.ok,s.provider,s.verified FROM releases r
   LEFT JOIN feed_state s ON s.series=r.series AND s.digest=r.digest
   JOIN refreshes f ON r.series=f.series AND r.digest=f.digest
   WHERE f.slot=(SELECT MAX(s.slot) FROM refreshes s WHERE s.series=r.series)`,
    )
    .bind()
    .all();
  const series = { ...seed.series },
    dates = {}, checks = {};
  for (const r of results) {
    if (
      !Object.hasOwn(series, r.series) ||
      r.period < series[r.series].at(-1)[0]
    )
      continue;
    series[r.series] = JSON.parse(r.payload);
    dates[r.series] = r.checked;
    if (r.ok && r.verified > 0 && Date.now() - Date.parse(r.checked) <
        (r.provider === "FRED via GitHub Actions" ? 26 : 36) * 3600000)
      checks[r.series] = { via: r.provider, verified: r.verified, live: true };
    else if (r.ok === 0) checks[r.series] = { problem: true };
  }
  return { ...seed, series, dates, checks };
}

// Only public series are eligible for the release archive. Keep this separate
// from users' authenticated workspace objects, including on recovery reads.
function snapshotPath(id, digest) {
  if (!Object.hasOwn(sources, id) || !/^[a-f0-9]{64}$/.test(digest))
    throw Error("Invalid release");
  return "public-releases/" + id + "/" + digest + ".json";
}
export async function mirrorPublic(bucket, id, data) {
  if (!bucket) return false;
  const key = snapshotPath(id, data.digest);
  if (await bucket.head(key)) return true;
  if ((await fingerprint(data.rows)) !== data.digest)
    throw Error("Release mismatch");
  await bucket.put(key, JSON.stringify(data.rows), {
    onlyIf: { etagDoesNotMatch: "*" },
  });
  return true;
}
export async function verifiedSnapshot(env, id, digest) {
  const key = snapshotPath(id, digest);
  const object = await env.BUCKET?.get(key).catch(() => null);
  if (object) {
    const rows = await object.json().catch(() => null);
    if (Array.isArray(rows) && (await fingerprint(rows)) === digest)
      return { rows, storage: "R2" };
  }
  const release = await env.DB?.prepare(
    "SELECT payload FROM releases WHERE series=? AND digest=?",
  )
    .bind(id, digest)
    .first();
  if (!release) return null;
  const rows = JSON.parse(release.payload);
  if ((await fingerprint(rows)) !== digest) throw Error("Corrupt snapshot");
  return { rows, storage: "D1" };
}
