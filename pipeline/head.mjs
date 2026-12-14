// Train a linear classifier on centered, normalized SmolLM2 embeddings.
export function fit(rows) {
  const labels = [...new Set(rows.map((r) => r.label))];
  const mean = rows[0].v.map(
    (_, i) => rows.reduce((s, r) => s + r.v[i], 0) / rows.length,
  );
  const weights = Object.fromEntries(labels.map((l) => [l, mean.map(() => 0)]));
  const train = rows.map(({ label, v }) => {
    const x = v.map((a, i) => a - mean[i]),
      len = Math.hypot(...x);
    return { label, x: x.map((a) => a / len) };
  });
  for (let epoch = 0; epoch < 70; epoch++) {
    for (let j = 0; j < train.length; j++) {
      const { x, label } = train[(j + epoch * 23) % train.length];
      const exp = labels.map((l) =>
        Math.exp(x.reduce((s, v, i) => s + weights[l][i] * v, 0)),
      );
      const total = exp.reduce((a, b) => a + b);
      labels.forEach((l, k) => {
        const delta = 0.45 * (Number(label === l) - exp[k] / total);
        for (let i = 0; i < x.length; i++)
          weights[l][i] = weights[l][i] * 0.99985 + delta * x[i];
      });
    }
  }
  return JSON.parse(
    JSON.stringify({ mean, weights }, (_, v) =>
      typeof v === "number" ? +v.toFixed(7) : v,
    ),
  );
}
