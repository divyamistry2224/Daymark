import test from "node:test";
import assert from "node:assert/strict";
import {
  csv,
  points,
  forecast,
  scenario,
  shiftMonth,
  parseFeed,
  models,
} from "./series.js";
import economic from "./economic.json" with { type: "json" };
import app from "./worker.js";
const sample = Array.from({ length: 48 }, (_, i) => [
  shiftMonth("2021-01", i),
  i % 12,
]);
const table = [["date", "value"], ...sample.map(([d, v]) => [d, String(v)])];
test("quoted CSV and BOM", () =>
  assert.equal(
    csv('\uFEFFdate,"Revenue, net"\r\n2020-01,3')[0][1],
    "Revenue, net",
  ));
test("invalid CSV", () => {
  for (const t of ["a,b\n1", "a,a\n1,2", 'a,"b\n1,3'])
    assert.throws(() => csv(t));
});
test("out of order monthly import", () =>
  assert.deepEqual(
    points([table[0], ...table.slice(1).reverse()], 0, 1),
    sample,
  ));
test("validation guards", () => {
  for (const [k, v] of [
    [0, "2021-02"],
    [1, "NaN"],
    [0, "2021-13"],
    [1, ""],
    [1, "1e400"],
  ]) {
    const t = structuredClone(table);
    t[1][k] = v;
    assert.throws(() => points(t, 0, 1));
  }
  assert.throws(() => points(table.slice(0, 12), 0, 1));
  assert.throws(() =>
    points(
      table.filter((r, i) => i !== 25),
      0,
      1,
    ),
  );
});
test("feed identity", () =>
  assert.throws(() => parseFeed("date,wrong\n2020-01,1", "RSAFS")));
test("calendar rollover", () =>
  assert.equal(shiftMonth("2025-11", 4), "2026-03"));
test("seasonal selection", () => {
  const f = forecast(sample);
  assert.equal(f.best.name, "Seasonal");
  assert.equal(f.best.mae, 0);
  assert.equal(f.path.at(-1), 2);
});
test("zero series", () => {
  const f = forecast(sample.map(([d]) => [d, 0]));
  assert.equal(f.best.wape, null);
  assert.equal(f.z, null);
});
test("gap direction and stress", () => {
  const f = forecast(sample);
  assert.equal(scenario(f, 5, "above").gap, 3);
  assert.equal(scenario(f, 5, "above", 3).misses, 0);
  assert.equal(scenario(f, 1, "below").gap, 1);
});
test("forecasts use only previous observations", () => {
  const x = structuredClone(sample);
  x.at(-1)[1] += 1000;
  const baseline = forecast(sample),
    after = forecast(x);
  for (const a of baseline.leaderboard) {
    const b = after.leaderboard.find((v) => v.name === a.name);
    assert.deepEqual(a.errors.slice(0, -1), b.errors.slice(0, -1));
    assert.equal(Math.round(b.errors.at(-1) - a.errors.at(-1)), 1000);
  }
});
test("all live snapshots, all horizons", () => {
  for (const rows of Object.values(economic.series))
    for (let h = 1; h <= 6; h++) {
      const f = forecast(rows, h);
      assert.equal(f.path.length, h);
      assert.ok(f.path.every(Number.isFinite));
      assert.equal(f.best.errors.length, 36);
      assert.ok(f.leaderboard.every((v) => v.mae >= f.best.mae));
    }
});
const path = "https://daymark.test/api/";
test("reject unknown upstream", async () =>
  assert.equal(
    (await app.fetch(new Request(path + "feed/unknown"))).status,
    404,
  ));
test("network failure falls back", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("Offline");
  });
  const data = await (await app.fetch(new Request(path + "feed/RSAFS"))).json();
  assert.equal(data.live, false);
  assert.deepEqual(data.rows, economic.series.RSAFS);
});
test("missing identity rejected", async () =>
  assert.equal(
    (await app.fetch(new Request(path + "workspace"), { BUCKET: {} })).status,
    403,
  ));
test("server-side isolation and conflicts", async () => {
  const values = new Map();
  const env = {
    BUCKET: {
      get: (key) => values.get(key),
      put: (key, text, opt) => {
        const prev = values.get(key);
        if (prev && prev.etag !== opt.onlyIf.etagMatches) return null;
        const item = {
          etag: crypto.randomUUID(),
          json: async () => JSON.parse(text),
        };
        values.set(key, item);
        return item;
      },
    },
  };
  const call = (user, version, origin = "https://daymark.test") =>
    app.fetch(
      new Request(path + "workspace", {
        headers: {
          "oai-authenticated-user-id": user,
          origin,
          "content-type": "application/json",
        },
        method: version === undefined ? "GET" : "PUT",
        body:
          version === undefined
            ? undefined
            : JSON.stringify({
                version,
                state: {
                  jobs: [],
                  custom: [],
                  schema: 1,
                  rules: {},
                  plans: [],
                  events: [],
                },
              }),
      }),
      env,
    );
  assert.equal((await call("a", "", "https://wrong.test")).status, 403);
  const { version } = await (await call("a", "")).json();
  assert.equal((await call("a", "")).status, 409);
  assert.equal((await call("a", version)).status, 200);
  assert.equal((await call("a", version)).status, 409);
  assert.equal((await (await call("b")).json()).state, null);
});
import { benchmark } from "./series.js";
test("outer benchmark scores unseen endpoints", () => {
  const rows = economic.series.RSAFS;
  const v = benchmark(rows);
  assert.equal(v.predictions.length, 12);
  const changed = structuredClone(rows);
  changed.at(-1)[1] += 777;
  const last = benchmark(changed).predictions.at(-1);
  assert.equal(last.forecast, v.predictions.at(-1).forecast);
  assert.equal(last.truth - v.predictions.at(-1).truth, 777);
});
test("Bounded feed retry validates the entire returned history", async (t) => {
  const id = "INDPRO",
    rows = economic.series[id];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    const reported = calls.length === 1 ? rows.slice(0, -2) : rows;
    return new Response(
      "observation_date," +
        id +
        "\n" +
        reported.map(([d, x]) => d + "-01," + x).join("\n"),
    );
  });
  const data = await (await app.fetch(new Request(path + "feed/" + id))).json();
  assert.equal(calls.length, 2);
  assert.match(calls[1], /cosd=2015-01-01/);
  assert.equal(data.live, true);
  assert.deepEqual(data.rows, rows);
});
test("Official FRED table verifies series identity and preserves coverage", async (t) => {
  const { default: worker } = await import("./worker.js?table");
  const id = "CES6562200001",
    base = economic.series[id];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (!url.includes("/data/")) return new Response("", { status: 520 });
    return new Response(
      '<th scope="row">Series ID</th><td>' +
        id +
        "</td>" +
        base
          .map(
            ([date, v]) =>
              '<tr><th scope="row">' +
              date +
              '-01</th><td class="pe-5">' +
              v +
              "</td></tr>",
          )
          .join(""),
    );
  });
  const result = await (
    await worker.fetch(new Request(path + "feed/" + id))
  ).json();
  assert.equal(result.live, true);
  assert.equal(result.checks.at(-1).source, "FRED table");
  assert.deepEqual(result.rows, base);
});
test("Official BLS bulk file filters out other measures and annual values", async (t) => {
  const { default: worker } = await import("./worker.js?file");
  const id = "CES6562200001",
    base = economic.series[id];
  t.mock.method(globalThis, "fetch", async (url) => {
    if (!url.includes("download.bls"))
      return new Response("<th>Series ID</th><td>OTHER</td>");
    return new Response(
      "header\nOTHER 2026 M01 777\n" +
        id +
        " 2024 M13 99\n" +
        base
          .map(
            ([date, v]) => id + "\t" + date.replace("-", " M") + " " + v + " P",
          )
          .join("\r\n"),
    );
  });
  const result = await (
    await worker.fetch(new Request(path + "feed/" + id))
  ).json();
  assert.equal(result.live, true);
  assert.equal(result.via, "BLS");
  assert.deepEqual(result.rows, base);
});
