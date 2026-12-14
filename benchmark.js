import { benchmark } from "./series.js";
import economic from "./economic.json" with { type: "json" };
const scores = Object.entries(economic.series).map(([id, rows]) => {
  const b = benchmark(rows);
  return {
    id,
    months: rows.length,
    predictions: b.predictions.length,
    adaptive: b.adaptive.toFixed(3),
    naive: b.naive.toFixed(3),
  };
});
console.table(scores);
for (const key of ["months", "predictions", "adaptive", "naive"])
  console.log(
    key,
    scores.reduce((s, v) => s + Number(v[key]), 0) /
      (key === "months" || key === "predictions" ? 1 : scores.length),
  );
