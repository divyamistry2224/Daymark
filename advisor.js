import { forecast, scenario, benchmark } from "./series.js";
// Small supervised intent model. Each row is one intent's training utterances.
// Numeric answers always come from the planner, never from classifier weights.
export const corpus = {
  unknown:
    "hello|what is my name|what is today|what can you do|who are you|does this look ok|how much will I earn|will it rain|current weather|tell me a joke|can you code|how are you|how much money do I have|what is the capital|good morning|what is the time|personal finances",
  forecast:
    "what happens next month|next month|what is the forecast|predict three months ahead|future projection|what will the value be|expected next quarter|what is the outlook|estimate next month|where will we be|look ahead|how much should we expect|predict demand|forecast sales",
  risk: "what are the biggest risks|downside risk|will we hit our target|what is the gap|miss our goal|risk of missing target|are we on track|is our goal achievable|can we reach our target|probability of success|how likely are we to miss|how far off target|shortfall|how risky is this",
  accuracy:
    "how accurate is the forecast|compare against baseline|how reliable are predictions|backtest accuracy|how well did it perform|can I trust this|compare errors|wape score|past performance|validation results|did it beat the benchmark|historical error",
  model:
    "which model won|why was this model selected|explain the forecast|how did you choose|why this prediction|explain method|compare models|what algorithm|explain the model selection|which method is best|why did it predict that",
  trend:
    "what changed recently|latest actual value|recent growth|show the trend|month over month|year over year|how much did it increase|what happened last month|how are things trending|latest observation|has it declined|current level",
  stress:
    "what if sales fall|test a decline|stress test drop|what if demand rises|simulate a shock|what happens if we grow|what if it goes up|what if it goes down|simulate increase|what if the forecast drops|what if we lose|scenario analysis",
  plan: "what should our team do|what should we decide next|what should we do|suggest next steps|give me a plan|recommend an action|how to prepare|priorities|what do you recommend|what should I focus on|help me plan|how can we improve|action plan|what is the next step",
  source:
    "where is this data from|data source|is this live|last refreshed|how fresh is the data|when was it updated|where are the numbers from|show evidence|where can I verify it|data lineage|last release|where did this come from",
};
const stop = new Set(
  "a an the is it we i to and do in of for this that you our my be us me are did has or by would can please months month".split(
    " ",
  ),
);
function features(text) {
  const out = new Map();
  for (const w of text.toLowerCase().match(/[a-z]+/g) || []) {
    if (stop.has(w)) continue;
    out.set(w, 1);
    if (w.length >= 4) {
      const word = "^" + w + "$";
      for (let i = 0; i < word.length - 2; i++)
        out.set("~" + word.slice(i, i + 3), 0.36);
    }
  }
  const norm = Math.hypot(...out.values()) || 1;
  return [...out].map(([w, v]) => [w, v / norm]);
}
const labels = Object.keys(corpus);
let weights;
function train() {
  const examples = labels.flatMap((k, i) =>
    corpus[k].split("|").map((t) => [features(t), i]),
  );
  const matrix = new Map();
  for (const [x] of examples)
    for (const [k] of x) matrix.set(k, new Float64Array(labels.length));
  // Multiclass logistic regression trained by deterministic SGD.
  for (let epoch = 0; epoch < 32; epoch++) {
    for (let j = 0; j < examples.length; j++) {
      const [x, y] = examples[(j + epoch * 17) % examples.length];
      const scores = labels.map((_, i) =>
        Math.exp(x.reduce((s, [k, v]) => s + matrix.get(k)[i] * v, 0)),
      );
      const total = scores.reduce((a, b) => a + b, 0);
      for (const [k, v] of x)
        for (let i = 0; i < scores.length; i++)
          matrix.get(k)[i] +=
            0.45 * v * ((y === i ? 1 : 0) - scores[i] / total);
    }
  }
  return matrix;
}
export function classify(text) {
  weights ??= train();
  const x = features(text.slice(0, 300));
  const [first, second] = labels
    .map((label, i) => ({
      label,
      score: x.reduce((s, [k, v]) => s + (weights.get(k)?.[i] || 0) * v, 0),
    }))
    .sort((a, b) => b.score - a.score);
  if (first.score < 0.85 || first.score - second.score < 0.2) return "unknown";
  return first.label;
}
const fmt = (x) => x.toLocaleString("en-US", { maximumFractionDigits: 3 });
const date = (m) =>
  new Date(m + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const pct = (x) => x.toFixed(2) + "%";
export function answer(question, m, rule, context = {}) {
  const q = question
    .trim()
    .slice(0, 300)
    .toLowerCase()
    .replace(/\b(one|two|three|four|five|six)\b/g, (w) =>
      String("zero one two three four five six".split(" ").indexOf(w)),
    );
  const requested = q.match(/\b(\d+)\s*[- ]?months?\b/);
  const h = requested
    ? +requested[1]
    : /next quarter/.test(q)
      ? 3
      : /next month/.test(q)
        ? 1
        : context.h || rule.h;
  const last = m.rows.at(-1);
  const result = (intent, text, page = 1) => ({
    intent,
    text,
    page,
    h,
    source: m.id,
    name: m.name,
    checked: m.checked,
    period: last[0],
    provider: m.provider,
  });
  if (
    h < 1 ||
    h > 6 ||
    /\b(next year|years? ahead|weeks? ahead|days? ahead)\b/.test(q)
  )
    return {
      ...result(
        "unknown",
        "Choose a horizon of 1 to 6 months. Try “Forecast 3 months ahead.”",
      ),
      h: rule.h,
    };
  const f = forecast(m.rows, h),
    target = rule.target,
    above = rule.dir === "above";
  const sim = scenario(f, target, rule.dir);
  const unit = (n) => fmt(n) + " " + m.unit,
    goal = (above ? "at least " : "at most ") + unit(target);
  const gap = (g) =>
    g > 0 ? "The gap is " + changeUnit(g) + "." : "This meets the target.";
  const changeUnit = (n) =>
    fmt(n) + (m.unit === "%" ? " percentage points" : " " + m.unit);
  const val = unit(sim.expected);
  const tag = date(f.end);
  if (
    /\b(what if|stress|shock|rise|fall|drop|increase|decrease)\b/.test(q) &&
    /\b(percentage points?|dollars?|units?)\b/.test(q)
  )
    return result(
      "stress",
      "Specify a relative change using % or a rate change using basis points, such as +25 bps.",
      2,
    );
  const move = q.match(/([+-]?\d+(?:\.\d+)?)\s*(%|percent|bps|basis points?)/);
  let intent = context.tool || classify(q);
  if (/^((and|how|what) about |and |in |for )?\d+\s*months?\??$/.test(q))
    intent = context.intent === "risk" ? "risk" : "forecast";
  if (
    move &&
    (/\b(if|fall|drop|rise|shock|decline|gain|increase|decrease|up|down|grows?|falls?|drops?|rises?|stress|higher|lower|lose|less|more)\b/.test(
      q,
    ) ||
      context.intent === "stress")
  )
    intent = "stress";
  if (/\b(what if|stress test|simulate a change)\b/.test(q)) intent = "stress";
  if (/\b(risks?|off track|shortfall)\b/.test(q) && intent !== "stress")
    intent = "risk";
  if (/\b(why|which|how)\b.*\b(model|method)\b/.test(q) && !q.includes("accur"))
    intent = "model";
  if (
    /\b(delete|email|send|save|publish|buy|sell|execute|trade|write|poem|weather|bitcoin|stock price)\b/.test(
      q,
    )
  )
    intent = "unknown";
  if (context.tool && intent !== "unknown") intent = context.tool;
  if (intent === "forecast")
    return result(
      intent,
      `The ${h}-month forecast for ${tag} is ${val} using ${f.best.name}. The latest value was ${unit(f.last)}. A range based on past errors is ${fmt(sim.expected - f.radius)} to ${unit(sim.expected + f.radius)}. This is not a guaranteed interval.`,
    );
  if (intent === "risk")
    return result(
      intent,
      `For ${tag}, the forecast is ${val} against a target of ${goal}. ${gap(sim.gap)} Replaying ${sim.total} historical errors put ${sim.misses} outcomes outside that target. These counts describe past errors, not future odds.`,
      0,
    );
  if (intent === "accuracy") {
    const b = benchmark(m.rows, h);
    return result(
      intent,
      b.adaptive == null
        ? "There is too little scoring history or no measurable volume for a percentage comparison."
        : `Across ${b.predictions.length} held-out ${h}-month forecasts, model selection scored ${pct(b.adaptive)} weighted absolute percentage error. Repeating the last value scored ${pct(b.naive)}. ${b.adaptive < b.naive ? "The selected models did better." : b.adaptive === b.naive ? "The methods tied." : "The simple baseline did better. Use it as a cross-check."} Lower error is better.`,
    );
  }
  if (intent === "model")
    return result(
      intent,
      `${f.best.name} ranked first for the ${h}-month horizon with a mean absolute error of ${unit(f.best.mae)} over ${f.best.errors.length} rolling tests. ${f.leaderboard[1].name} scored ${unit(f.leaderboard[1].mae)}. Selection uses the smallest average absolute error. Ask about accuracy for a separate evaluation.`,
    );
  if (intent === "trend")
    return result(
      intent,
      `${date(last[0])} came in at ${unit(f.last)}. The monthly change was ${changeUnit(f.change)} and the year-over-year change was ${changeUnit(f.last - m.rows.at(-13)[1])}.`,
      0,
    );
  if (intent === "stress") {
    if (
      !move ||
      (!/[+-]\d/.test(q) &&
        !/fall|drop|declin|decreas|down|lower|cut|lose|less|reduc|shrink|rise|increas|grow|gain|up|higher|more|jump|improv/.test(
          q,
        ))
    )
      return result(
        intent,
        "Give a percentage and direction, for example “What if demand falls 5%?” I will stress the forecast without changing your saved plan.",
        2,
      );
    const bp = /bps|basis/.test(move[2]);
    if (
      (bp && m.unit !== "%") ||
      Math.abs(+move[1]) > (bp ? 1000 : 100) ||
      q.match(/\d+\s*(%|percent|bps|basis)/g)?.length > 1
    )
      return result(
        intent,
        "Use one relative change of up to 100%, or up to 1,000 basis points for a rate.",
        2,
      );
    const negative =
      +move[1] < 0 ||
      /fall|drop|declin|decreas|down|lower|cut|lose|less|reduc|shrink/.test(q);
    const delta = Math.abs(+move[1]) * (negative ? -1 : 1);
    const adjusted = scenario(
      f,
      target,
      rule.dir,
      bp ? delta / 100 : (Math.abs(sim.expected) * delta) / 100,
    );
    return result(
      intent,
      `A ${fmt(delta)}${bp ? " basis point" : "% relative"} change moves the ${tag} forecast from ${val} to ${unit(adjusted.expected)}. Against ${goal}, ${gap(adjusted.gap).toLowerCase()} ${adjusted.misses} of ${adjusted.total} replayed errors would miss. Saved plans are unchanged.`,
      2,
    );
  }
  if (intent === "plan")
    return result(
      intent,
      `${sim.gap ? "Test an improvement of " + unit(sim.gap) + " to reach " + goal + " by " + tag + ". Compare the cost of alternative resource mixes." : "The " + tag + " forecast meets the target of " + goal + ". Test a downside scenario before adding capacity."} ${context.advice || "Check unit costs and delivery assumptions against your own records."}`,
      sim.gap ? 6 : 2,
    );
  if (intent === "source")
    return result(
      intent,
      `${m.provider ? (m.via || m.provider) + ", series " + m.id : "A local CSV import"} covers ${date(m.rows[0][0])} through ${date(last[0])}. ${m.rows.length} monthly values were ${m.provider ? "checked" : "imported"} on ${m.checked.slice(0, 10)}. ${m.provider ? "Releases can lag and be revised." : "Only this selected series was used."}`,
      4,
    );
  return result(
    "unknown",
    "I can help with the selected metric’s forecast, model choice, accuracy, target risk, recent trend, data source, or a percentage change. Try “Will we hit our target?”",
  );
}
