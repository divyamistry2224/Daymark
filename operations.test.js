import test from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "./database.js";
import {
  monitorReport,
  persistObservation,
  publicCatalog,
  scoreWindows,
} from "./monitor.js";
import seed from "./economic.json" with { type: "json" };
const samples = (low, high) =>
  Array.from({ length: 12 }, (_, i) => ({
    truth: 100,
    forecast: 100 + (i < 6 ? low : high),
    baseline: 102,
  }));
test("Drift requires an absolute and relative increase in delayed error", () => {
  assert.equal(scoreWindows(samples(1, 2)).status, "review");
  assert.equal(scoreWindows(samples(1, 1.4)).status, "stable");
  assert.equal(scoreWindows(samples(0, 0.1)).status, "stable");
  assert.equal(scoreWindows(samples(0, 0).slice(1)).status, "insufficient");
  assert.equal(
    scoreWindows(samples(0, 2).map((x) => ({ ...x, truth: 0 }))).status,
    "insufficient",
  );
});
test("Ingestion is idempotent, scored by digest and cannot overwrite a release on fallback", async (t) => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const old = seed.series.RSAFS,
    rows = structuredClone(old);
  rows.at(-1)[1] += 1;
  const observed = "2026-12-13T10:00:00Z";
  for (let n = 0; n < 2; n++)
    await persistObservation(
      db,
      "RSAFS",
      rows,
      old,
      observed,
      "FRED",
      rows.length,
    );
  const count = (table) =>
    db
      .prepare("SELECT count(*) AS n FROM " + table)
      .bind()
      .first().n;
  for (const table of ["model_scores", "refreshes", "ingest_log", "releases"])
    assert.equal(count(table), 1);
  assert.deepEqual((await publicCatalog(db, seed)).series.RSAFS, rows);
  await persistObservation(
    db,
    "RSAFS",
    rows,
    rows,
    "2026-12-13T17:00:00Z",
    "FRED",
    0,
    "Timeout",
  );
  const m = (await monitorReport(db)).signals.find((s) => s.series === "RSAFS");
  assert.equal(m.reason, "Timeout");
  assert.equal(m.ok, 0);
  assert.equal(m.items.length, 12);
  assert.equal(count("ingest_log"), 2);
  assert.equal(count("refreshes"), 1);
  assert.equal(count("model_scores"), 1);
});
test("Failed transaction rolls back both feed and evaluation", async (t) => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  db.prepare("DROP TABLE ingest_log").bind().run();
  await assert.rejects(
    persistObservation(
      db,
      "RSAFS",
      seed.series.RSAFS,
      seed.series.RSAFS,
      new Date().toISOString(),
      "FRED",
      142,
    ),
  );
  for (const table of ["model_scores", "refreshes", "feed_state", "releases"])
    assert.equal(
      db
        .prepare("SELECT COUNT(*) n FROM " + table)
        .bind()
        .first().n,
      0,
    );
});
import { deviceTools, validateTools } from "./routing.js";
import { assistantRoute } from "./cloud.js";
import { agencyRows } from "./series.js";
test("LLM requests never include plan data, allow only supported calls, enforce signed-in budget", async (t) => {
  const DB = openDatabase(":memory:");
  t.after(() => DB.close());
  const env = { DB, OPENAI_API_KEY: "stub" };
  const body = {
    question: "Estimate and test accuracy",
    previous: "unknown",
    horizon: 3,
  };
  const endpoint = (id = "signed", q = body) =>
    assistantRoute(
      new Request("https://test.org/api/assistant", {
        method: "POST",
        headers: {
          "oai-authenticated-user-id": id,
          origin: "https://test.org",
          "content-type": "application/json",
          "content-length": String(JSON.stringify(q).length),
        },
        body: JSON.stringify(q),
      }),
      env,
    );
  assert.equal((await endpoint("")).status, 403);
  assert.equal((await endpoint("signed", { ...body, rows: [] })).status, 400);
  let called = 0,
    last;
  t.mock.method(globalThis, "fetch", async (url, req) => {
    called++;
    last = JSON.parse(req.body);
    return Response.json({
      status: "completed",
      output: ["forecast", "accuracy"].map((name) => ({
        type: "function_call",
        name,
        arguments: '{"horizon":3}',
      })),
    });
  });
  const result = await (await endpoint()).json();
  assert.deepEqual(
    result.calls.map((x) => x.name),
    ["forecast", "accuracy"],
  );
  assert.equal(last.store, false);
  assert.deepEqual(JSON.parse(last.input), body);
  for (let i = 1; i < 20; i++) assert.equal((await endpoint()).status, 200);
  assert.equal((await endpoint()).status, 429);
  assert.equal(called, 20);
});
test("On-device routing destroys sessions and rejects invalid tool instructions", async () => {
  let closed = false;
  const model = {
    create: async () => ({
      prompt: async () =>
        JSON.stringify({ calls: [{ name: "model", horizon: 2 }] }),
      destroy() {
        closed = true;
      },
    }),
  };
  assert.equal((await deviceTools(model, {}))[0].name, "model");
  assert(closed);
  for (const bad of [
    [],
    [{ name: "delete", horizon: 3 }],
    [{ name: "stress", horizon: 7 }],
    [{ name: "risk", horizon: 2, rows: [] }],
  ]) {
    assert.throws(() => validateTools(bad));
  }
});
test("Annual revision parser rejects incorrect Federal Reserve index bases and unrelated Census tables", () => {
  const make = (v) =>
    '"G311: Food"\n' +
    [2019, 2020, 2021, 2022]
      .map((year) => '"G311" ' + year + " " + Array(12).fill(v).join(" "))
      .join("\n");
  assert.equal(agencyRows("IPG311S", make(100)).length, 48);
  assert.throws(() => agencyRows("IPG311S", make(104)));
  assert.throws(() => agencyRows("RSGCS", make(100)));
});
import { mirrorPublic, verifiedSnapshot } from "./monitor.js";
import { fingerprint } from "./ledger.js";
test("R2 public archive survives D1 outage, rejects private keys and checks integrity", async (t) => {
  const rows = seed.series.RSAFS,
    digest = await fingerprint(rows);
  const objects = new Map();
  let writes = 0;
  const BUCKET = {
    head: async (key) => objects.has(key),
    put: async (key, data) => {
      writes++;
      objects.set(key, data);
    },
    get: async (key) =>
      objects.has(key)
        ? { json: async () => JSON.parse(objects.get(key)) }
        : null,
  };
  for (let n = 0; n < 2; n++)
    await mirrorPublic(BUCKET, "RSAFS", { rows, digest });
  assert.equal(writes, 1);
  assert.deepEqual(
    (await verifiedSnapshot({ BUCKET }, "RSAFS", digest)).rows,
    rows,
  );
  await assert.rejects(verifiedSnapshot({ BUCKET }, "plans", digest));
  await assert.rejects(
    mirrorPublic(BUCKET, "RSAFS", { rows: [], digest: "0".repeat(64) }),
  );
  objects.set([...objects.keys()][0], "[]");
  assert.equal(await verifiedSnapshot({ BUCKET }, "RSAFS", digest), null);
  const DB = openDatabase(":memory:");
  t.after(() => DB.close());
  await persistObservation(
    DB,
    "RSAFS",
    rows,
    rows,
    new Date().toISOString(),
    "FRED",
    rows.length,
  );
  assert.equal(
    (await verifiedSnapshot({ BUCKET, DB }, "RSAFS", digest)).storage,
    "D1",
  );
});
