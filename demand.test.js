import test from "node:test";
import assert from "node:assert/strict";
import { scoreDemand } from "./demand.js";
import { planDemand } from "./capacity.js";
import pack from "./releases/scorer.json" with { type: "json" };
import report from "./releases/evaluation.json" with { type: "json" };
import app from "./dist/server/index.js";
import { assistantRoute } from "./cloud.js";
import { openDatabase } from "./database.js";
const forecast = scoreDemand();
test("Forecast parity and training / validation boundaries", () => {
  assert.equal(forecast.length, 56);
  assert.equal(report.validation.folds.length, 6);
  assert(report.validation.end < report.audit.start);
  assert.equal(report.audit.rows.length, 224);
  assert(report.audit.end < report.future[0]);
  for (const [i, r] of forecast.entries()) {
    assert(Math.abs(r[4] - pack.expected[i]) <= 0.000011);
    assert.equal(r[1], i % 4);
  }
  assert.throws(() => scoreDemand({ ...pack, release: "unrelated" }));
  assert.throws(() =>
    scoreDemand({ ...pack, expected: pack.expected.map((x) => x + 1) }),
  );
});
test("Dates, source counts and audit WAPE reconcile to release", () => {
  const { stats: s, sources, audit } = report;
  assert.equal(s.rows, s.accepted + s.outside + s.missing);
  for (const k of Object.keys(s))
    assert.equal(
      s[k],
      sources.reduce((total, r) => total + r[k], 0),
    );
  for (let i = 0; i < 3; i++) {
    const error = audit.rows.reduce(
      (sum, r) => sum + Math.abs(r[2] - r[3 + i]),
      0,
    );
    const total = audit.rows.reduce((sum, r) => sum + r[2], 0);
    assert(Math.abs(audit.wape[i] - (100 * error) / total) < 0.00001);
  }
  const baseline =
    report.validation.wape[0] < report.validation.wape[1] ? 0 : 1;
  const wins = report.validation.folds.filter((x) => x[2] < x[baseline]).length;
  const pass =
    wins >= 4 &&
    report.validation.wape[2] <= 0.98 * report.validation.wape[baseline];
  assert.equal(report.selected, pass ? 2 : baseline);
});
test("Capacity is computed from chosen shift and forecast, with independent editable inputs", () => {
  for (let model = 0; model < 3; model++)
    for (let shift = 0; shift < 4; shift++) {
      const plans = planDemand({ forecast }, model, shift, 12, 110);
      assert.equal(plans.length, 14);
      for (let i = 0; i < 14; i++) {
        const row = forecast[4 * i + shift];
        assert.equal(row[0], plans[i].day);
        assert.equal(
          plans[i].units,
          Math.ceil(Math.round((row[2 + model] * 110) / 100) / 12),
        );
      }
    }
  assert.throws(() => planDemand({ forecast }, 0, 0, 0, 100));
});
test("Served predictions equal independent release and no feature vectors are exposed", async () => {
  const url = "https://app.test/api/demand";
  const payload = await (await app.fetch(new Request(url))).json();
  assert.deepEqual(payload.forecast, forecast);
  assert(!("matrix" in payload));
  assert.equal(
    (await app.fetch(new Request(url, { method: "POST" }))).status,
    405,
  );
});
test("Hosted model routes to NYC evidence and rejects mixed, unknown or malformed calls", async (t) => {
  const DB = openDatabase(":memory:");
  t.after(() => DB.close());
  const env = { DB, OPENAI_API_KEY: "test-only" };
  const body = JSON.stringify({
    question: "Which taxi shift has the highest demand?",
    horizon: 3,
    previous: "unknown",
  });
  const call = () =>
    assistantRoute(
      new Request("https://app.test/api/assistant", {
        method: "POST",
        headers: {
          "oai-authenticated-user-id": "test",
          origin: "https://app.test",
          "content-type": "application/json",
          "content-length": String(body.length),
        },
        body,
      }),
      env,
    );
  let tools = ["taxi"];
  const stub = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      status: "completed",
      output: tools.map((name) => ({
        type: "function_call",
        name,
        arguments: '{"horizon":3}',
      })),
    }),
  );
  assert.equal((await (await call()).json()).calls[0].name, "taxi");
  for (const choices of [["taxi", "forecast"], ["update"], []]) {
    tools = choices;
    assert.equal((await call()).status, 502);
  }
  stub.mock.mockImplementation(async () => new Response("", { status: 429 }));
  assert.equal((await call()).status, 429);
});
