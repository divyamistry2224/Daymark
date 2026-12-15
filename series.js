export const sources = {
  FEDFUNDS: ["Federal funds effective rate", "Finance", "%", "Federal Reserve"],
  GS10: ["10-year Treasury yield", "Finance", "%", "Federal Reserve"],
  CES6562200001: ["Hospital employment", "Healthcare", "K jobs", "BLS"],
  RSAFS: [
    "Retail & food services sales",
    "Retail",
    "USD M",
    "US Census Bureau",
  ],
  INDPRO: [
    "Industrial production",
    "Manufacturing",
    "Index",
    "Federal Reserve",
  ],
  HOUST: ["Housing starts", "Construction", "K units SAAR", "US Census Bureau"],
  PAYEMS: ["Nonfarm payrolls", "Labor", "K jobs", "BLS"],
  CES6562000001: [
    "Health care & social assistance jobs",
    "Healthcare",
    "K jobs",
    "BLS",
  ],
  IPG2211A2N: [
    "Electric & gas utilities output",
    "Energy",
    "Index",
    "Federal Reserve",
  ],
  USLAH: ["Leisure & hospitality jobs", "Hospitality", "K jobs", "BLS"],
  RSFSDP: [
    "Food service & bar sales",
    "Food service",
    "USD M",
    "US Census Bureau",
  ],
  RSGCS: ["Grocery store sales", "Grocery", "USD M", "US Census Bureau"],
  CES4349300001: ["Warehousing & storage jobs", "Logistics", "K jobs", "BLS"],
  CES4349200001: ["Courier & messenger jobs", "Delivery", "K jobs", "BLS"],
  IPG311S: [
    "Food manufacturing output",
    "Food manufacturing",
    "Index",
    "Federal Reserve",
  ],
  USGOOD: ["Goods-producing jobs", "Industry", "K jobs", "BLS"],
};
export function monthKey(s) {
  if (!/^\d{4}-(0[1-9]|1[0-2])(-01)?$/.test(s))
    throw Error("Expected YYYY-MM or YYYY-MM-01. Received " + s.slice(0, 30));
  return +s.slice(0, 4) * 12 + Number(s.slice(5, 7)) - 1;
}
export function shiftMonth(s, n) {
  const k = monthKey(s) + n;
  return Math.floor(k / 12) + "-" + String((k % 12) + 1).padStart(2, "0");
}
export function csv(text) {
  if (text.length > 1e6) throw Error("Use a file under 1 MB.");
  const result = [],
    row = [];
  let quoted = false,
    cell = "";
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      row.push(cell.trim());
      cell = "";
      if (c === "\n") {
        if (row.some(Boolean)) result.push(row.slice());
        row.length = 0;
      }
    } else cell += c;
  }
  if (
    quoted ||
    result.length < 2 ||
    result.some((r) => r.length !== result[0].length) ||
    new Set(result[0]).size !== result[0].length ||
    result[0].some((h) => !h)
  )
    throw Error("Check the CSV header, quotes and column counts.");
  return result;
}
export function points(table, dateCol, valueCol) {
  if (dateCol === valueCol) throw Error("Choose different columns.");
  const pairs = table
    .slice(1)
    .map((r, i) => {
      const v = r[valueCol];
      if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(v) || Math.abs(+v) > 1e14)
        throw Error("Invalid numeric value on row " + (i + 2));
      monthKey(r[dateCol]);
      return [r[dateCol].slice(0, 7), Number(v)];
    })
    .sort((a, b) => a[0].localeCompare(b[0]));
  if (pairs.length < 36 || pairs.length > 600)
    throw Error("Provide 36–600 consecutive monthly observations.");
  for (let i = 1; i < pairs.length; i++) {
    const n = monthKey(pairs[i][0]) - monthKey(pairs[i - 1][0]);
    if (!n) throw Error("Duplicate month " + pairs[i][0]);
    if (n !== 1) throw Error("Missing month after " + pairs[i - 1][0]);
  }
  return pairs;
}
export function parseFeed(text, id) {
  const t = csv(text);
  if (t[0][1] !== id) throw Error("Series mismatch");
  return points(
    [t[0], ...t.slice(1).filter((r) => r[0] >= "2015-01-01")],
    0,
    1,
  );
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.floor(s.length / 2)]) / 2;
};
// Predict the h-month change directly. Center features inside each training fold.
export function ridge(values, h) {
  const features = (i) => [
    values[i - 1] - values[i - 2],
    (values[i - 1] - values[i - 4]) / 3,
    values[i - 13 + h] - values[i - 13],
    (values[i - 1] - values[i - 13]) / 12,
  ];
  const X = [],
    Y = [];
  for (let i = Math.max(13, values.length - 72); i + h <= values.length; i++) {
    X.push(features(i));
    Y.push(values[i + h - 1] - values[i - 1]);
  }
  const anchor = values.at(-1);
  if (X.length < 8)
    return { value: anchor, base: anchor, parts: [], count: X.length };
  const mu = mean(Y),
    avg = features(values.length).map((_, j) => mean(X.map((r) => r[j])));
  const sd = avg.map(
    (m, j) => Math.sqrt(mean(X.map((r) => (r[j] - m) ** 2))) || 1,
  );
  const normalize = (row) => row.map((v, j) => (v - avg[j]) / sd[j]);
  const z = X.map(normalize);
  const system = avg.map((_, j) => [
    ...avg.map((_, k) => z.reduce((s, r) => s + r[j] * r[k], j === k ? 8 : 0)),
    z.reduce((s, r, i) => s + r[j] * (Y[i] - mu), 0),
  ]);
  // Positive diagonal penalty makes the normal equations strictly positive definite.
  for (let j = 0; j < 4; j++) {
    const d = system[j][j];
    for (let k = j; k <= 4; k++) system[j][k] /= d;
    for (let i = 0; i < 4; i++)
      if (i !== j) {
        const a = system[i][j];
        for (let k = j; k <= 4; k++) system[i][k] -= a * system[j][k];
      }
  }
  const names = [
    "Latest change",
    "3-month momentum",
    "Prior-year season",
    "12-month trend",
  ];
  const parts = normalize(features(values.length)).map((v, i) => ({
    name: names[i],
    amount: v * system[i][4],
  }));
  return {
    value: parts.reduce((s, p) => s + p.amount, anchor + mu),
    base: anchor + mu,
    parts,
    count: X.length,
  };
}

export const models = {
  "Ridge regression": (a, h) => ridge(a, h).value,
  "Last value": (a, h) => a.at(-1),
  Seasonal: (a, h) => a.at(h - 13),
  "Damped trend": (a, h) => {
    const y = a.slice(-12),
      slope = y.reduce((s, v, i) => s + (i - 5.5) * v, 0) / 143;
    return mean(y) + slope * (5.5 + (0.9 * (1 - 0.9 ** h)) / 0.1);
  },
  "Seasonal drift": (a, h) =>
    a.at(h - 13) + median(a.slice(-6).map((v, i) => v - a.at(i - 18))),
};
export function forecast(pairs, horizon = 3) {
  const a = pairs.map((p) => p[1]);
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 6 || a.length < 36)
    throw Error("Invalid forecast window");
  const start = Math.max(18, a.length - horizon - 35);
  const leaderboard = Object.entries(models)
    .filter(
      ([name]) => name !== "Ridge regression" || start >= 21 + horizon - 1,
    )
    .map(([name, predict]) => {
      const errors = [],
        truth = [];
      for (let n = start; n + horizon <= a.length; n++) {
        const y = a[n + horizon - 1];
        truth.push(y);
        errors.push(y - predict(a.slice(0, n), horizon));
      }
      const mae = mean(errors.map(Math.abs)),
        base = mean(truth.map(Math.abs));
      return { name, mae, wape: base ? (100 * mae) / base : null, errors };
    })
    .sort((x, y) => x.mae - y.mae);
  const best = leaderboard[0],
    predict = models[best.name];
  const residuals = best.errors;
  const radius = [...residuals].map(Math.abs).sort((a, b) => a - b)[
    Math.ceil(0.8 * residuals.length) - 1
  ];
  const path = Array.from({ length: horizon }, (_, i) => predict(a, i + 1));
  const changes = a
    .slice(-25)
    .slice(1)
    .map((v, i) => v - a.slice(-25)[i]);
  const current = changes.pop(),
    center = median(changes),
    mad = median(changes.map((v) => Math.abs(v - center)));
  const z = mad ? (0.67449 * (current - center)) / mad : null;
  return {
    path,
    leaderboard,
    radius,
    best,
    z,
    last: a.at(-1),
    change: current,
    end: shiftMonth(pairs.at(-1)[0], horizon),
  };
}
export function scenario(f, target, direction, adjustment = 0) {
  const expected = f.path.at(-1) + adjustment;
  const misses = f.best.errors.filter((e) =>
    direction === "above" ? expected + e < target : expected + e > target,
  ).length;
  return {
    expected,
    misses,
    total: f.best.errors.length,
    gap: Math.max(
      0,
      direction === "above" ? target - expected : expected - target,
    ),
  };
}
// Freeze selection before the scored months. Refit only after each new observation.
export function benchmark(rows, h = 3) {
  const predictions = [];
  for (let n = rows.length - h - 11; n <= rows.length - h; n++) {
    if (n < 36) continue;
    const f = forecast(rows.slice(0, n), h);
    const truth = rows[n + h - 1][1];
    predictions.push({
      origin: rows[n - 1][0],
      outcome: rows[n + h - 1][0],
      truth,
      forecast: f.path.at(-1),
      baseline: rows[n - 1][1],
      model: f.best.name,
      radius: f.radius,
    });
  }
  const score = (field) => {
    const denominator = predictions.reduce((s, p) => s + Math.abs(p.truth), 0);
    return denominator
      ? (100 *
          predictions.reduce((s, p) => s + Math.abs(p.truth - p[field]), 0)) /
          denominator
      : null;
  };
  return { predictions, adaptive: score("forecast"), naive: score("baseline") };
}

export function officialLink(id, via) {
  if (via === "BLS")
    return (
      "https://data.bls.gov/timeseries/" +
      ({
        USGOOD: "CES0600000001",
        USLAH: "CES7000000001",
        PAYEMS: "CES0000000001",
      }[id] || id)
    );
  if (via === "Census")
    return id === "RSAFS"
      ? "https://www.census.gov/retail/marts/www/adv44000.txt"
      : "https://www.census.gov/retail/marts/www/adv" +
        (id === "RSFSDP" ? "72200" : "44510") + ".txt";
  if (via === "Federal Reserve")
    return (
      "https://www.federalreserve.gov/releases/g17/Revisions/Current/ipdisk/ip_" +
      (id === "IPG311S" || id === "INDPRO" ? "sa" : "nsa") +
      ".txt"
    );
  return "https://fred.stlouisfed.org/series/" + id;
}

// The annual revision and the regular G.17 file can use different index bases.
// Refuse to compare forecasts across different base years.
export function agencyRows(id, text) {
  const code = { IPG311S: "G311", IPG2211A2N: "G2211A2", INDPRO: "B50001" }[id];
  const title = {
    RSGCS: "GROCERY STORES",
    RSFSDP: "FOOD SERVICES & DRINKING PLACES",
    retailOnly: "RETAIL TOTAL (EXCL. FOOD SERVICES)",
  }[id];
  if (title) {
    if (!text.startsWith(title) || !/^\s+YEAR\s+JAN\s+FEB/.test(text.slice(title.length)))
      throw Error("Wrong retail table");
    text = text.split("SEASONAL FACTORS")[0];
  } else if (!code || !text.includes('"' + code + ":"))
    throw Error("Wrong G.17 table");
  const raw = [["month", "value"]];
  for (const line of text.split(/\r?\n/)) {
    if (code && !line.startsWith('"' + code + '"')) continue;
    const fields = line.trim().split(/\s+/);
    if (code) fields.shift();
    const year = fields.shift();
    if (!/^\d{4}$/.test(year) || +year < 2015) continue;
    if (!fields.length || fields.length > 12) throw Error("Calendar mismatch");
    fields.forEach((v, i) =>
      raw.push([year + "-" + String(i + 1).padStart(2, "0"), v]),
    );
  }
  const rows = points(raw, 0, 1);
  if (code) {
    const base = rows.filter(([d]) => d.startsWith("2022-"));
    if (
      base.length !== 12 ||
      Math.abs(base.reduce((s, [, n]) => s + n, 0) / 12 - 100) > 0.05
    )
      throw Error("Unexpected index base");
  }
  return rows;
}

// Both advance tables are monthly, seasonally adjusted, in USD millions.
export function retailTotal(retailText, foodText) {
  const retail = agencyRows("retailOnly", retailText);
  const food = agencyRows("RSFSDP", foodText);
  if (retail.length !== food.length) throw Error("Unmatched Census releases");
  return retail.map(([month, amount], i) => {
    if (food[i][0] !== month) throw Error("Unmatched Census months");
    return [month, amount + food[i][1]];
  });
}
