import { test } from "node:test";
import assert from "node:assert/strict";
import { answer, classify } from "./advisor.js";
import { industries, calculate } from "./workspaces.js";
import economic from "./economic.json" with { type: "json" };
import { forecast, benchmark } from "./series.js";
const rule = { h: 3, target: 95000, dir: "above" };
const metric = {
  id: "RSFSDP",
  name: "Food service",
  rows: economic.series.RSFSDP,
  unit: "USD M",
  checked: economic.checked,
  provider: "US Census Bureau",
};
test("Supervised intent model handles alternative phrasing", () => {
  for (const [intent, q] of Object.entries({
    forecast: "What will sales look like next quarter?",
    risk: "Are we likely to meet the target?",
    model: "Which forecasting model was chosen?",
    accuracy: "How reliable was the last prediction?",
    trend: "Show me recent changes",
    plan: "What should I do next?",
    source: "Where did these numbers come from?",
    stress: "What if demand dropped?",
  }))
    assert.equal(classify(q), intent, q);
});
test("Forecast answer agrees with the active horizon and supports follow-ups", () => {
  const a = answer("Forecast 6 months ahead", metric, rule);
  assert.equal(a.h, 6);
  assert(
    a.text.includes(
      forecast(metric.rows, 6)
        .path.at(-1)
        .toLocaleString("en-US", { maximumFractionDigits: 3 }),
    ),
  );
  const risk = answer("Will we hit the target?", metric, rule, a);
  assert.equal(risk.h, 6);
  assert.equal(risk.intent, "risk");
  assert.equal(
    answer("Forecast 12 months ahead", metric, rule).intent,
    "unknown",
  );
  assert.equal(answer("Email my forecast", metric, rule).intent, "unknown");
});
test("Actual historical model errors are used for accuracy", () => {
  const b = benchmark(metric.rows);
  assert(
    answer("How accurate was it?", metric, rule).text.includes(
      b.adaptive.toFixed(2) + "%",
    ),
  );
  assert.match(
    answer(
      "How accurate was it?",
      { ...metric, rows: metric.rows.slice(0, 36) },
      rule,
    ).text,
    /too little/,
  );
});
test("Scenario answers distinguish relative shocks and rate shifts", () => {
  const x = answer("What if demand falls 5%?", metric, rule);
  assert(
    x.text.includes(
      (forecast(metric.rows).path.at(-1) * 0.95).toLocaleString("en-US", {
        maximumFractionDigits: 3,
      }),
    ),
  );
  assert.match(
    answer("What if rates rise 50 bps?", metric, rule).text,
    /Use one/,
  );
  const rate = { ...metric, unit: "%", rows: economic.series.FEDFUNDS };
  assert.match(
    answer("What if rates rise 50 bps?", rate, rule).text,
    /50 basis point/,
  );
  assert.match(
    answer("What if demand drops 200%?", metric, rule).text,
    /Use one/,
  );
});
test("Each industry has observed data and a distinct cost calculation", () => {
  const expected = {
    retail: 39200,
    healthcare: 6080,
    logistics: 2700,
    manufacturing: 4070,
    finance: 20000,
  };
  for (const [id, d] of Object.entries(industries)) {
    assert.equal(
      d.ids.filter((k) => economic.series[k]?.length >= 36).length,
      3,
    );
    assert.equal(calculate(id, d.defaults).cost, expected[id], id);
  }
  assert.equal(calculate("finance", [1000000, 3.88, 150, 50]).cost, 58800);
  assert.equal(calculate("retail", [100, 200, 10, 5]).cost, 0);
  assert.throws(() => calculate("healthcare", [3200, 3050, 0, 320]));
  assert.throws(() => calculate("manufacturing", [100, 1, 20, 110, 20]));
  assert.throws(() => calculate("finance", [1000000, 3.88, 150, -600]));
});
test("Ambiguous and unsupported queries ask for context without edits", () => {
  for (const q of [
    "hello",
    "what is my name",
    "what is the weather",
    "who is the president",
    "delete all my records",
    "what is today",
  ])
    assert.equal(answer(q, metric, rule).intent, "unknown", q);
  assert.match(
    answer("What if demand changes by 5%?", metric, rule).text,
    /direction/,
  );
});
