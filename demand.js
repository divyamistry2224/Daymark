import weights from "./releases/scorer.json" with { type: "json" };
import evaluation from "./releases/evaluation.json" with { type: "json" };

// Evaluate the same finite, numeric tree splits as LightGBM's CPU predictor.
export function scoreDemand(pack = weights, report = evaluation) {
  if (
    pack.release !== report.release ||
    pack.selected !== report.selected ||
    pack.policy !== report.policy ||
    pack.trees.length !== report.rounds ||
    pack.matrix.length !== report.horizon * 4 ||
    pack.expected.length !== pack.matrix.length
  )
    throw Error("Inconsistent model bundle");
  return pack.matrix.map((row, i) => {
    if (
      row.length !== report.features.length ||
      row.some((v) => !Number.isFinite(v)) ||
      row[0] !== i % 4 ||
      row[3] !== Math.floor(i / 4) + 1
    )
      throw Error("Invalid shift order or features");
    let ratio = 0;
    for (let tree of pack.trees) {
      while (Array.isArray(tree)) {
        const [index, cut, left, right] = tree;
        if (!Number.isFinite(row[index]) || !Number.isFinite(cut))
          throw Error("Invalid tree");
        tree = row[index] <= cut ? left : right;
      }
      ratio += tree;
    }
    const value = ratio * row[10];
    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      !Number.isFinite(pack.expected[i]) ||
      Math.abs(value - pack.expected[i]) > 1e-5
    )
      throw Error("Training and serving disagree");
    return [
      report.future[Math.floor(i / 4)],
      i % 4,
      row[9],
      row[10],
      Number(value.toFixed(5)),
    ];
  });
}
export function demandService(request) {
  if (request.method !== "GET")
    return Response.json({ error: "Read only" }, { status: 405 });
  return Response.json(
    { ...evaluation, forecast: scoreDemand() },
    { headers: { "cache-control": "public,max-age=120,must-revalidate" } },
  );
}
