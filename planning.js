// Common random numbers keep comparisons between feasible choices paired.
export function optimize(f, { budget, goal, levers }, trials = 4000) {
  const between = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
  if (
    !between(budget, 0, 1e12) ||
    !between(goal, 1, 100) ||
    levers.length !== 2 ||
    !Number.isInteger(trials) ||
    !between(trials, 100, 10000)
  )
    throw Error("Invalid constraints");
  for (const l of levers)
    if (
      !between(l.effect, 0, 1e14) ||
      !between(l.cost, 0, 1e12) ||
      !between(l.reliability, 0, 100) ||
      !Number.isInteger(l.cap) ||
      !between(l.cap, 0, 20)
    )
      throw Error("Check costs, limits and reliability.");
  let seed = 48391;
  const random = () =>
    ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const sign = f.dir === "above" ? 1 : -1;
  const cushion = Float64Array.from(
    { length: trials },
    () =>
      sign *
      (f.expected -
        f.target +
        f.best.errors[Math.floor(random() * f.best.errors.length)]),
  );
  const effects = levers.map((l) => {
    const table = [new Float64Array(trials)];
    for (let k = 1; k <= l.cap; k++)
      table.push(
        Float64Array.from(
          table[k - 1],
          (v) => v + (random() < l.reliability / 100 ? l.effect : 0),
        ),
      );
    return table;
  });
  const [a, b] = levers,
    choices = [];
  for (let i = 0; i <= a.cap; i++)
    for (let j = 0; j <= b.cap; j++) {
      const cost = Math.round((i * a.cost + j * b.cost) * 100) / 100;
      if (cost > budget) continue;
      let hits = 0,
        loss = 0;
      for (let k = 0; k < trials; k++) {
        const margin = cushion[k] + effects[0][i][k] + effects[1][j][k];
        if (margin >= 0) hits++;
        else loss -= margin;
      }
      const delta =
        (sign * (i * a.effect * a.reliability + j * b.effect * b.reliability)) /
        100;
      choices.push({
        i,
        j,
        cost,
        rate: (hits * 100) / trials,
        loss: loss / trials,
        delta,
      });
    }
  choices.sort((x, y) => x.cost - y.cost || y.rate - x.rate || x.loss - y.loss);
  const frontier = [];
  for (const c of choices)
    if (!frontier.length || frontier.at(-1).rate < c.rate) frontier.push(c);
  const best = frontier.find((c) => c.rate >= goal) || frontier.at(-1);
  return { choices, frontier, best, trials, feasible: best.rate >= goal };
}
