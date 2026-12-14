import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { archive, history, latestFeed, differences } from "./ledger.js";
import { validState } from "./validate.js";
import { ridge, benchmark, forecast } from "./series.js";
import { optimize } from "./planning.js";
import snap from "./economic.json" with { type: "json" };

const sample = snap.series.INDPRO;
test("Ridge attribution reconciles at every horizon", () => {
  for (const rows of Object.values(snap.series))
    for (let h = 1; h <= 6; h++) {
      const model = ridge(
        rows.map((p) => p[1]),
        h,
      );
      assert.equal(model.parts.length, 4);
      assert.ok(
        Math.abs(
          model.value -
            model.base -
            model.parts.reduce((s, p) => s + p.amount, 0),
        ) < 1e-7,
      );
    }
});
test("Ridge regularization handles constant inputs", () =>
  assert.equal(ridge(Array(50).fill(99), 4).value, 99));
test("Changing the final outcome does not change its prediction", () => {
  const changed = structuredClone(sample);
  changed.at(-1)[1] += 500;
  const run = (rows) =>
    forecast(rows)
      .leaderboard.find((v) => v.name === "Ridge regression")
      .errors.at(-1);
  assert.ok(Math.abs(run(changed) - run(sample) - 500) < 1e-8);
});
test("Benchmark snapshot is complete", () => {
  const scores = Object.values(snap.series).map((rows) => benchmark(rows));
  assert.equal(
    scores.reduce((s, r) => s + r.predictions.length, 0),
    192,
  );
  assert.equal(scores.filter((r) => r.adaptive < r.naive).length, 9);
});
const f = { expected: 90, target: 100, dir: "above", best: { errors: [0, 0] } };
const options = {
  goal: 90,
  budget: 50,
  levers: [
    { effect: 5, cost: 6, reliability: 100, cap: 4 },
    { effect: 10, cost: 15, reliability: 100, cap: 2 },
  ],
};
test("Finds the cheapest passing integer mix", () =>
  assert.equal(optimize(f, options).best.cost, 12));
test("Ceiling constraint reverses direction", () =>
  assert.equal(
    optimize({ ...f, expected: 110, dir: "below" }, options).best.delta,
    -10,
  ));
test("Infeasible target produces an explicit shortfall", () => {
  const r = optimize(f, { ...options, budget: 0 });
  assert.equal(r.feasible, false);
  assert.equal(r.best.loss, 10);
});
test("Exhaustive enumeration bounded and deterministic", () => {
  const l = { effect: 1, cost: 1, reliability: 60, cap: 20 };
  const a = optimize(f, { ...options, levers: [l, l] });
  assert.equal(a.choices.length, 441);
  assert.deepEqual(a, optimize(f, { ...options, levers: [l, l] }));
  assert.ok(
    a.frontier.every(
      (x, i) =>
        i === 0 ||
        (x.rate > a.frontier[i - 1].rate && x.cost > a.frontier[i - 1].cost),
    ),
  );
});
test("Rejects unreasonable constraints", () =>
  assert.throws(() => optimize(f, { ...options, goal: 101 })));
test("Backup validation protects dates, references and numbers", () => {
  const s = {
    schema: 1,
    jobs: [],
    custom: [],
    rules: {},
    events: [],
    plans: [],
  };
  assert.ok(validState(s));
  assert.ok(
    !validState({
      ...s,
      rules: { unknown: { target: 1, dir: "above", h: 3 } },
    }),
  );
  assert.ok(!validState({ ...s, custom: [{ id: "INDPRO" }] }));
  assert.ok(!validState({ ...s, events: [null] }));
});
test("Compare vintages without accepting lost observations", () => {
  assert.deepEqual(
    differences(
      [["2024-01", 1]],
      [
        ["2024-01", 2],
        ["2024-02", 3],
      ],
    ),
    { added: 1, revisions: 1 },
  );
  assert.throws(() => differences(sample, sample.slice(1)));
});
test("SQLite release migration, deduplication, joins and revision counts", async () => {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync("drizzle/0000_fantastic_wraith.sql", "utf8"));
  const db = {
    prepare: (q) => ({
      bind: (...args) => ({
        run: () => sql.prepare(q).run(...args),
        first: () => sql.prepare(q).get(...args),
        all: () => ({ results: sql.prepare(q).all(...args) }),
      }),
    }),
    batch: (stmts) => stmts.forEach((s) => s.run()),
  };
  const rows = structuredClone(sample);
  rows[0][1] += 1;
  for (let t of [0, 1, 6])
    await archive(
      db,
      "INDPRO",
      new Date(t * 3600000).toISOString(),
      sample,
      sample,
    );
  await archive(
    db,
    "INDPRO",
    new Date(12 * 3600000).toISOString(),
    rows,
    sample,
  );
  assert.equal(sql.prepare("SELECT count(*) AS n FROM releases").get().n, 2);
  assert.equal((await history(db, "INDPRO")).length, 3);
  assert.equal((await history(db, "INDPRO"))[0].revisions, 1);
  assert.deepEqual((await latestFeed(db, "INDPRO")).rows, rows);
  assert.deepEqual(await history(db, "UNKNOWN"), []);
  sql.close();
});
import { openDatabase } from "./database.js";
test("Local DB rolls back partially invalid writes", async () => {
  const db = openDatabase(":memory:");
  assert.throws(() =>
    db.batch([
      db
        .prepare("INSERT INTO refreshes VALUES(?,?,?,?,?,?)")
        .bind("A", 3, "2025", "123", 0, 1),
      db.prepare("INSERT INTO missing_table VALUES(?)").bind(1),
    ]),
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM refreshes").bind().first().n,
    0,
  );
  db.close();
});
test("Public feed refresh persists and can be read on history route", async (t) => {
  const app = (await import("./worker.js")).default;
  const DB = openDatabase(":memory:");
  const text =
    "observation_date,HOUST\n" +
    snap.series.HOUST.map(([d, v]) => d + "-01," + v).join("\n");
  t.mock.method(globalThis, "fetch", async () => new Response(text));
  const call = async (path) =>
    (
      await app.fetch(
        new Request("https://daymark.test/api/" + path + "/HOUST"),
        { DB },
      )
    ).json();
  assert.ok((await call("feed")).live);
  const r = await call("history");
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].digest.length, 64);
  DB.close();
});
test("Hospital fallback retrieves bounded BLS windows and validates monthly history", async (t) => {
  const { default: app } = await import("./dist/server/index.js");
  const id = "CES6562200001";
  const baseline = snap.series[id];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const uri = new URL(url);
    if (uri.hostname === "fred.stlouisfed.org")
      return new Response("", { status: 503 });
    if (
      ["download.bls.gov", "www.bls.gov", "data.bls.gov"].includes(uri.hostname)
    )
      return new Response("", { status: 503 });
    assert.equal(uri.hostname, "api.bls.gov");
    calls.push(url);
    const start = Number(uri.searchParams.get("startyear")),
      end = Number(uri.searchParams.get("endyear"));
    const data = baseline
      .filter(([m]) => +m.slice(0, 4) >= start && +m.slice(0, 4) <= end)
      .reverse()
      .map(([m, v]) => ({
        year: m.slice(0, 4),
        period: "M" + m.slice(-2),
        value: String(v),
      }));
    return Response.json({
      status: "REQUEST_SUCCEEDED",
      Results: { series: [{ seriesID: id, data }] },
    });
  });
  const result = await (
    await app.fetch(new Request("https://app.test/api/feed/" + id))
  ).json();
  assert.equal(result.live, true);
  assert.equal(result.via, "BLS");
  assert(calls.length >= 2);
  assert.deepEqual(result.rows, baseline);
});
test("BLS monthly table accepts preliminary revisions and keeps earlier months", async (t) => {
  const { default: app } = await import("./worker.js?hospitalMonthly");
  const DB = openDatabase(":memory:");
  t.after(() => DB.close());
  const id = "CES6562200001";
  const base = snap.series[id],
    year = base.at(-1)[0].slice(0, 4);
  const table = base.filter(([d]) => d.startsWith(year));
  const values = Array.from({ length: 12 }, (_, i) =>
    table[i] ? table[i][1] + 1 + "(P)" : "&nbsp;",
  );
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    count++;
    assert.equal(url, "https://data.bls.gov/timeseries/" + id);
    return new Response(
      "<td>" +
        id +
        '</td>Seasonally Adjusted<tr><th scope="row">' +
        year +
        "</th>" +
        values.map((x) => "<td>" + x + "</td>").join("") +
        "</tr>",
    );
  });
  const get = async (worker) =>
    (
      await worker.fetch(new Request("https://example.org/api/feed/" + id), {
        DB,
      })
    ).json();
  const result = await get(app);
  assert.equal(result.live, true);
  assert.equal(result.verified, table.length);
  assert.equal(result.revisions, table.length);
  assert.equal(result.rows.at(-1)[1], base.at(-1)[1] + 1);
  assert.deepEqual(result.rows[0], base[0]);
  const { default: fresh } = await import("./worker.js?fresh");
  const saved = await get(fresh);
  assert.equal(saved.via, "BLS");
  assert(saved.cached);
  assert.equal(count, 1);
});
test("Wrong or incomplete BLS calendar never replaces the saved series", async (t) => {
  const { default: app } = await import("./worker.js?hospitalGap");
  const id = "CES6562200001";
  t.mock.method(globalThis, "fetch", async (url) => {
    if (!url.includes("data.bls.gov")) return new Response("", { status: 503 });
    return new Response(
      "<td>" +
        id +
        '</td>Seasonally Adjusted<tr><th scope="row">2026</th>' +
        Array.from(
          { length: 12 },
          (_, i) => "<td>" + (i === 4 ? "&nbsp;" : "58") + "</td>",
        ).join("") +
        "</tr>",
    );
  });
  const result = await (
    await app.fetch(new Request("https://example.org/api/feed/" + id))
  ).json();
  assert.equal(result.live, false);
  assert.deepEqual(result.rows, snap.series[id]);
});
