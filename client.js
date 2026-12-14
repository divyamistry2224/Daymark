import { wireCapacity } from "/capacity.js";
import { wireMonitor } from "/insights.js";
import { deviceStore, emptyState, parseBackup } from "/recovery.js";
import { toolsUI, industries } from "/workspaces.js";
import { createDemo } from "/teamDemo.js";
import { teams, health, account } from "/teams.js";
const scope = await account();
const localKey = scope === "device" ? "daymark-v2" : "daymark-v3-" + scope;
const versionKey = localKey + "-revision";
let storage;
try {
  storage = window.localStorage;
} catch {}
const device = deviceStore(storage, localKey);
window.addEventListener("storage", (event) => {
  if (event.key === localKey || event.key === null)
    warning(
      "Another tab changed your workspace. Download your current edits before reloading.",
    );
});

import { optimize } from "/planning.js";
import { validState } from "/validate.js";
import {
  sources,
  officialLink,
  ridge,
  benchmark,
  shiftMonth,
  csv,
  points,
  forecast,
  scenario,
} from "/series.js";
const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const n = (x) =>
  x == null ? "—" : x.toLocaleString("en-US", { maximumFractionDigits: 3 });
const pct = (x) => (x == null ? "—" : x.toFixed(1) + "%");
const date = (s) =>
  new Date(s + "-01T00:00:00Z").toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const uid = () => crypto.randomUUID();
const iso = () => new Date().toISOString();
const pages = [
  "Overview",
  "Forecast lab",
  "Scenarios",
  "Action board",
  "Data studio",
  "Settings",
  "Optimizer",
  "Teams",
  "Industries",
  "Assistant",
  "Model monitor",
  "Demand lab",
];
const icons = [
  "M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z",
  "M3 3v18h18M6 15l5-6 4 3 6-8",
  "M4 5h10M18 5h2M4 12h2M10 12h10M4 19h9M17 19h3M16 3v4M8 10v4M15 17v4",
  "M4 4h16v16H4zM9 8v8M15 8v4",
  "M3 4h18v16H3zM3 10h18M3 15h18M10 4v16",
  "M3 6h18M3 12h18M3 18h18M8 4v4M16 10v4M10 16v4",
  "M3 20h18M6 16V8m6 8V4m6 12v-5M3 8l9-4 9 7",
  "M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M9 3a4 4 0 1 0 .01 0M16 5a3 3 0 0 1 0 6M17 14q4 1 4 6",
  "M3 20h18M5 20V5h8v15M13 11h6v9M8 9h2m-2 4h2m-2 4h2",
  "M12 2c0 6-4 10-10 10 6 0 10 4 10 10 0-6 4-10 10-10-6 0-10-4-10-10Z",
  "M2 12h5l3-8 4 16 3-8h5",
  "M3 20h18M5 16v-4m7 4V9m7 7V6M3 8l6-4 4 2 6-4",
];
const params = new URLSearchParams(window.location.search);
const seriesId = params.get("series");
const selected = Object.hasOwn(sources, seriesId);
const teamDemo =
  scope === "guest" ||
  (params.get("team") === "demo" && !params.has("billing"));
let showDemo;
let page =
    params.has("billing") || ["demo", "mine"].includes(params.get("team"))
      ? 7
      : selected
        ? 1
        : 0,
  key = selected ? seriesId : "RSAFS",
  state = device.loaded;
const desks = toolsUI(params.get("industry"));
if (page !== 7 && Object.hasOwn(industries, params.get("industry"))) {
  page = 8;
  key = desks.current().ids[0];
}
if (page !== 7 && params.has("assistant")) page = 9;
if (params.has("data")) page = 4;
if (params.has("monitor")) page = 10;
if (params.has("demand")) page = 11;
let version = "",
  cloud = false,
  statusFilter = "All",
  timer;
function validCatalog(data) {
  try {
    return (
      typeof data.checked === "string" &&
      Number.isFinite(Date.parse(data.checked)) &&
      Object.keys(sources).every((id) => {
        const rows = data.series[id];
        return (
          Array.isArray(rows) &&
          rows.length >= 36 &&
          rows.length <= 600 &&
          rows.every(
            (row, i) =>
              Array.isArray(row) &&
              row.length === 2 &&
              typeof row[0] === "string" &&
              row[0].length === 7 &&
              Number.isFinite(row[1]) &&
              shiftMonth(row[0], 0) === row[0] &&
              (!i || shiftMonth(rows[i - 1][0], 1) === row[0]),
          )
        );
      })
    );
  } catch {
    return false;
  }
}
let catalog, onlineCatalog = false;
try {
  const r = await fetch("/api/catalog", { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw Error();
  catalog = await r.json();
  if (!validCatalog(catalog)) throw Error();
  onlineCatalog = true;
  try {
    storage.setItem("daymark-public-data", JSON.stringify(catalog));
  } catch {}
} catch {
  try {
    const cached = JSON.parse(storage.getItem("daymark-public-data"));
    if (!validCatalog(cached)) throw Error();
    catalog = cached;
    $("catalogMessage").textContent =
      "Using saved public data from " +
      catalog.checked.slice(0, 10) +
      ". Reload to check for updates.";
  } catch {
    $("content").innerHTML =
      '<article class="stack"><h1>Public data unavailable</h1><p>Local planning records are unchanged. Retry when your connection is available.</p><button id="retry">Try again</button></article>';
    $("retry").onclick = () => window.location.reload();
    throw Error("Daymark catalog unavailable");
  }
}
const publicData = Object.entries(sources).map(
  ([id, [name, sector, unit, provider]]) => ({
    id,
    name,
    sector,
    unit,
    provider,
    rows: catalog.series[id],
    checked: catalog.dates?.[id] || catalog.checked,
    ...(onlineCatalog ? catalog.checks?.[id] : {}),
  }),
);
const metrics = () => [...state.custom, ...publicData];
const metric = () => metrics().find((m) => m.id === key);
const toast = (s) => {
  $("toast").textContent = s;
  $("toast").hidden = false;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => ($("toast").hidden = true), 4000);
};
const modal = (title, body) => {
  $("modalTitle").textContent = title;
  $("modal").innerHTML = body;
  document.querySelector("dialog").showModal();
};
const close = () => document.querySelector("dialog").close();
$("close").onclick = close;
function persist(event) {
  state.events.unshift([iso(), event]);
  state.events.length = Math.min(150, state.events.length);
  try {
    device.write(state);
    warning();
  } catch (e) {
    warning(writeError(e));
  }
}
function download(name, text, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function config(m) {
  return (
    state.rules[m.id] || {
      target: +(
        m.rows.at(-1)[1] +
        0.02 * Math.abs(m.rows.at(-1)[1])
      ).toPrecision(6),
      dir: "above",
      h: 3,
    }
  );
}
function assess(m) {
  const { target, dir, h } = config(m),
    f = forecast(m.rows, h);
  return { ...f, ...scenario(f, target, dir), target, dir, h };
}
const pill = (text, kind = "") =>
  '<span class="pill ' + kind + '">' + esc(text) + "</span>";
const btn = (a, t, id = "", cls = "") =>
  '<button class="' +
  cls +
  '" data-a="' +
  a +
  '" data-id="' +
  esc(id) +
  '">' +
  t +
  "</button>";
const card = (label, value, desc) =>
  '<article><span class="dim">' +
  esc(label) +
  '</span><div class="big">' +
  esc(value) +
  '</div><div class="dim">' +
  desc +
  "</div></article>";
const table = (head, rows) =>
  '<div class="scroll"><table><thead><tr>' +
  head.map((t) => "<th>" + t + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows
    .map((r) => "<tr>" + r.map((v) => "<td>" + v + "</td>").join("") + "</tr>")
    .join("") +
  "</tbody></table></div>";
const bar = (x) =>
  '<div class="rail"><div style="width:' +
  Math.max(0, Math.min(100, x)) +
  '%"></div></div>';
const selectMetric = () =>
  '<select id="metric" aria-label="Active metric">' +
  metrics()
    .map(
      (m) =>
        '<option value="' +
        esc(m.id) +
        '" ' +
        (key === m.id ? "selected" : "") +
        ">" +
        esc(m.name) +
        "</option>",
    )
    .join("") +
  "</select>";
function lead(title, desc, action = selectMetric()) {
  return (
    '<div class="lead"><div><h1>' +
    title +
    '</h1><p class="dim">' +
    desc +
    "</p></div>" +
    action +
    "</div>"
  );
}
function spark(m) {
  const vs = m.rows.slice(-12).map((p) => p[1]),
    lo = Math.min(...vs),
    span = Math.max(...vs) - lo || 1;
  return (
    '<svg viewBox="0 0 96 31" aria-label="Last 12 months"><polyline fill="none" stroke="' +
    (vs.at(-1) >= vs[0] ? "#007960" : "#c66b43") +
    '" stroke-width="2.2" points="' +
    vs
      .map((v, i) => [i * 8.4 + 2, 28 - (25 * (v - lo)) / span].join(","))
      .join(" ") +
    '"/></svg>'
  );
}
let span = 18,
  watchMode = "Heatmap",
  unresolvedOnly = false;
function chart(m, f, adj = 0) {
  const history = m.rows.slice(-span),
    actual = history.map((p) => p[1]),
    all = actual.concat(f.path);
  const short = innerWidth < 650,
    w = short ? 350 : 720,
    h = short ? 238 : 292;
  const dates = all.map((_, i) => shiftMonth(history[0][0], i));
  const last = actual.length - 1,
    lim = w - 20,
    base = h - 38,
    left = short ? 64 : 81;
  const lo = Math.min(
      f.target,
      ...all,
      f.expected - f.radius,
      f.expected + adj,
    ),
    hi = Math.max(f.target, ...all, f.expected + f.radius, f.expected + adj);
  const pad = (hi - lo || 1) * 0.14,
    top = hi + pad,
    bot = lo - pad;
  const x = (i) => left + ((lim - left) * i) / (all.length - 1),
    y = (v) => 16 + ((top - v) * (base - 16)) / (top - bot);
  const coords = (a, i = 0) => a.map((v, j) => x(j + i) + "," + y(v)).join(" ");
  const grid = Array.from({ length: 5 }, (_, i) => {
    const v = bot + ((top - bot) * i) / 4;
    return (
      '<path stroke="#dde6eb" stroke-dasharray="4 4" d="M' +
      left +
      " " +
      y(v) +
      "H" +
      lim +
      '"/><text x="' +
      (left - 9) +
      '" y="' +
      (y(v) + 4) +
      '" text-anchor="end">' +
      Intl.NumberFormat("en-US", {
        notation: Math.abs(v) > 999999 ? "compact" : "standard",
        maximumSignificantDigits: short ? 5 : 6,
      }).format(v) +
      "</text>"
    );
  }).join("");
  const future = all.slice(last);
  const band = future.map((v, i) => f.radius * Math.sqrt(i / f.h));
  const adjusted = future.map((v, i) => v + (adj * i) / f.h);
  const summary = (i) =>
    date(dates[i]) +
    " · " +
    (i <= last ? "Actual " : "Forecast ") +
    n(all[i]) +
    (adj && i > last ? " · Plan " + n(adjusted[i - last]) : "");
  return `<div class="plot"><div class="between readbar"><output id="readout">${summary(last)}</output><div class="ranges">${[12, 18, 36].map((k) => '<button data-a="span" data-id="' + k + '" aria-pressed="' + (span === k) + '">' + k + "M</button>").join("")}</div></div>
 <svg class="chart" viewBox="0 0 ${w} ${h}" aria-label="Monthly values. Focus a point to inspect its date and value." font-size="${short ? 10 : 13}" fill="#62728a">
 <defs><linearGradient id="aqua" x2="0" y2="1"><stop stop-color="#437af0" stop-opacity=".21"/><stop offset="1" stop-color="#437af0" stop-opacity=".01"/></linearGradient></defs>
 <rect x="${x(last)}" y="13" width="${lim - x(last)}" height="${base - 13}" fill="#f0fbf9"/>${grid}
 <polygon points="${left},${base} ${coords(actual)} ${x(last)},${base}" fill="url(#aqua)"/>
 <polygon fill="#beebe3" opacity=".8" points="${coords(
   future.map((v, i) => v + band[i]),
   last,
 )} ${future
   .map((v, i) => x(last + i) + "," + y(v - band[i]))
   .reverse()
   .join(" ")}"/>
 <path d="M${left} ${y(f.target)}H${lim}" stroke="#cf6029" stroke-width="1.7" stroke-dasharray="4 5"/>
 <polyline stroke-linejoin="round" stroke="#2455dc" stroke-width="3" fill="none" points="${coords(actual)}"/>
 <polyline stroke="#0a8878" stroke-width="3" fill="none" stroke-dasharray="6 4" points="${coords(future, last)}"/>
 ${adj ? '<polyline fill="none" stroke="#d55119" stroke-width="3" points="' + coords(adjusted, last) + '"/>' : ""}
 ${Array.from({ length: short ? 3 : 5 }, (_, i) => {
   const j = Math.round((i * (all.length - 1)) / (short ? 2 : 4));
   return (
     '<text x="' +
     x(j) +
     '" y="' +
     (h - 10) +
     '" text-anchor="' +
     (j === all.length - 1 ? "end" : "middle") +
     '">' +
     date(dates[j]) +
     "</text>"
   );
 }).join("")}
 ${all.map((v, i) => `<g class="probe ${i === last || i === all.length - 1 ? "keypoint" : ""}" role="img" tabindex="0" data-point="${summary(i)}" aria-label="${summary(i)}"><path d="M${x(i)} 13V${base}" stroke="#a5b5c9" stroke-dasharray="3 4"/><circle cx="${x(i)}" cy="${y(v)}" r="5.4" stroke="white" stroke-width="2" fill="${i <= last ? "#2455dc" : "#0a8878"}"/><rect x="${x(i) - (x(1) - left) / 2}" width="${x(1) - left}" y="12" height="${base - 12}" fill="transparent"/></g>`).join("")}</svg>
 <div class="legend"><span>Actual</span><span class="future">Forecast</span><span class="target">Target ${n(f.target)}</span><span class="band">Error range</span>${adj ? "Orange · plan" : ""}</div></div>`;
}
for (const type of ["pointerover", "focusin"])
  document.addEventListener(type, (e) => {
    const item = e.target.closest?.("[data-point]");
    if (item && $("readout")) $("readout").textContent = item.dataset.point;
    const heat = e.target.closest?.("[data-heat]");
    if (heat && $("heatLabel")) $("heatLabel").textContent = heat.dataset.heat;
  });
function dial(value) {
  const a = -215 + (250 * value) / 100;
  const polar = (d, r) => [
    135 + r * Math.cos((d * Math.PI) / 180),
    123 + r * Math.sin((d * Math.PI) / 180),
  ];
  const arc = (degrees, r) =>
    "M" +
    polar(-215, r) +
    "A" +
    r +
    " " +
    r +
    " 0 " +
    (degrees > 180 ? 1 : 0) +
    " 1 " +
    polar(-215 + degrees, r);
  return `<svg aria-label="${n(value)} percent of historical errors meet target" class="dial" viewBox="0 0 270 189"><defs><linearGradient id="sweep"><stop stop-color="#295be0"/><stop offset="1" stop-color="#6297ff"/></linearGradient></defs>
 <path d="${arc(250, 99)}" stroke="#e6ecf7" fill="none" stroke-width="13" stroke-linecap="round"/><path d="${arc((250 * value) / 100, 99)}" stroke="url(#sweep)" fill="none" stroke-width="13" stroke-linecap="round"/>
 ${Array.from({ length: 51 }, (_, i) => '<path d="M' + polar(-215 + 5 * i, 83) + "L" + polar(-215 + 5 * i, i % 5 ? 80 : 75) + '" stroke="#c7d2e3"/>').join("")}
 <circle cx="${polar(a, 99)[0]}" cy="${polar(a, 99)[1]}" r="6" fill="#fff" stroke="#2455dc" stroke-width="2"/>
 <g text-anchor="middle" fill="#13203b"><text x="135" y="121" font-size="40" font-weight="650" letter-spacing="-2">${Math.round(value)}%</text><text x="135" y="145" font-size="13" fill="#53647c">target met</text></g></svg>`;
}
function stat(label, value, meta, icon) {
  return (
    '<article class="metricCard"><div class="between"><span class="dim">' +
    label +
    '</span><span class="glyph"><svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none"><path d="' +
    [
      "M3 18l6-7 4 3 8-10m-6 0h6v6",
      "M3 19h18M5 15V9m7 6V4m7 11v-3",
      "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M11 12h2",
    ][icon] +
    '"/></svg></span></div><div class="big">' +
    value +
    '</div><div class="dim">' +
    meta +
    "</div></article>"
  );
}
function watch() {
  const entries = metrics()
    .map((m) => ({ m, f: assess(m) }))
    .filter(({ f }) => !unresolvedOnly || f.gap > 0)
    .sort((a, b) => b.f.misses / b.f.total - a.f.misses / a.f.total);
  const matrix = watchMode === "Heatmap";
  const end = metrics()
    .map((m) => m.rows.at(-1)[0])
    .sort()
    .at(-1);
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(end, i - 11));
  return (
    '<article class="watch"><div class="between"><h2>Metric watch</h2><div class="flex"><button class="chip" data-a="reviewOnly" aria-pressed="' +
    unresolvedOnly +
    '">Off track only</button><div class="ranges">' +
    ["Heatmap", "Table"]
      .map(
        (v) =>
          '<button data-a="watch" data-id="' +
          v +
          '" aria-pressed="' +
          (v === watchMode) +
          '">' +
          v +
          "</button>",
      )
      .join("") +
    "</div></div></div>" +
    (matrix
      ? '<div class="between spacing"><div id="heatLabel" class="dim">Monthly change · inspect any cell</div><div class="scale">Decline <i></i> Rise</div></div>'
      : "") +
    (entries.length
      ? table(
          [
            "Metric",
            ...(matrix
              ? months.map((d) => date(d).split(" ")[0])
              : ["Latest", "Trend", "Forecast", "Gap"]),
            "Status",
          ],
          entries.map(({ m, f }) => {
            const values = new Map(m.rows);
            const cells = months.map((d) => {
              const v = values.get(d),
                prev = values.get(shiftMonth(d, -1));
              if (v === undefined || prev === undefined)
                return '<span class="tiny">—</span>';
              const z = v - prev,
                amt = prev === 0 ? null : (100 * z) / Math.abs(prev),
                strength =
                  amt === null ? 0 : Math.min(1, Math.sqrt(Math.abs(amt) / 5));
              const title =
                esc(m.name) +
                " · " +
                date(d) +
                " · " +
                n(v) +
                " (" +
                (amt == null ? "zero base" : pct(amt)) +
                ")";
              return (
                '<button class="tile" data-a="select" data-id="' +
                esc(m.id) +
                '" aria-label="' +
                title +
                '" data-heat="' +
                title +
                '" style="--c:' +
                (z >= 0 ? "0,128,110" : "215,82,41") +
                ";--v:" +
                (0.08 + strength * 0.87) +
                ";color:" +
                (strength > 0.72 ? "white" : "#203449") +
                '">' +
                (z > 0 ? "+" : z < 0 ? "−" : "·") +
                "</button>"
              );
            });
            return [
              btn("select", esc(m.name), m.id, "plain") +
                '<div class="tiny">' +
                esc(m.sector) +
                "</div>",
              ...(matrix
                ? cells
                : [n(f.last), spark(m), n(f.expected), n(f.gap)]),
              Math.abs(f.z) >= 3
                ? pill("Unusual", "warn")
                : f.gap
                  ? pill("Off track", "warn")
                  : pill("On track"),
            ];
          }),
        )
      : '<p class="note">All metrics meet their targets.</p>') +
    '<p class="tiny spacing">Ordered by share of past errors that miss target. Default targets are 2% above the latest observation. Color intensity saturates at 5% monthly change.</p></article>'
  );
}
let showBacktest = false;
function evidenceChart(m, f) {
  const b = benchmark(m.rows, f.h),
    rows = b.predictions;
  if (!rows.length)
    return '<p class="note spacing">More monthly history is needed to compare past forecasts.</p>';
  const vs = rows.flatMap((p) => [p.truth, p.forecast, p.baseline]),
    low = Math.min(...vs),
    high = Math.max(...vs);
  const x = (i) => 20 + (520 * i) / Math.max(1, rows.length - 1);
  const y = (v) => 178 - (145 * (v - low)) / (high - low || 1);
  const line = (field, color, dash = "") =>
    '<polyline fill="none" stroke="' +
    color +
    '" stroke-width="3" stroke-linejoin="round" stroke-dasharray="' +
    dash +
    '" points="' +
    rows.map((r, i) => x(i) + "," + y(r[field])).join(" ") +
    '"/>';
  const win = rows.filter(
    (p) => Math.abs(p.truth - p.forecast) < Math.abs(p.truth - p.baseline),
  ).length;
  const result =
    b.adaptive == null
      ? "No percentage error for zero volume"
      : b.adaptive === b.naive
        ? "Both methods tied"
        : b.adaptive < b.naive
          ? "Model selection had lower error"
          : "The last value had lower error";
  return `<div class="evidenceChart"><div class="auditScores">
 <div>Model WAPE<strong>${pct(b.adaptive)}</strong></div><div>Last value WAPE<strong>${pct(b.naive)}</strong></div><div>Model wins<strong>${win} / ${rows.length}</strong></div></div>
 <svg viewBox="0 0 560 216" role="img" aria-label="Actual, forecast and last-value estimates. Monthly figures follow in the table.">
 ${[33, 81, 129, 178].map((h) => '<path d="M20 ' + h + 'h520" stroke="#dae3ef" stroke-dasharray="4 5"/>').join("")}
 ${line("baseline", "#b55b26", "4 5")}${line("forecast", "#0a8878", "9 4")}${line("truth", "#2455dc")}
 ${rows.map((r, i) => '<circle cx="' + x(i) + '" cy="' + y(r.truth) + '" r="4" fill="#2455dc" stroke="white"/>').join("")}
 <g fill="#475e7e" font-size="14"><text x="20" y="16">Range · ${n(low)} to ${n(high)}</text><text x="20" y="206">${date(rows[0].outcome)}</text><text x="540" y="206" text-anchor="end">${date(rows.at(-1).outcome)}</text></g></svg>
 <div class="legend"><span>Actual</span><span class="future">Forecast</span><span class="target">Last value</span></div>
 <p class="spacing"><strong>${result}.</strong> Each estimate uses only data available before the forecast period in this snapshot.</p>
 <details><summary>Compare monthly estimates</summary>${table(
   ["Month", "Forecast", "Last value", "Actual"],
   rows.map((p) => [p.outcome, n(p.forecast), n(p.baseline), n(p.truth)]),
 )}</details>
 ${btn("exportErrors", "Download results", "", "chip")}</div>`;
}
function releaseLabel(m) {
  if (!m.provider) return "Imported CSV";
  if (m.problem) return "Saved copy · check failed";
  if (m.live) return (m.via || "FRED") + " checked";
  return "Saved snapshot";
}
function feedStrip(m) {
  return `<div class="feedStrip"><div><b>${esc(releaseLabel(m))}</b> · ${esc(m.checked.slice(0, 10))} <span>· ${m.rows.length} months${m.verified && m.verified < m.rows.length ? " · " + m.verified + " rechecked" : ""}</span></div><div class="flex">${m.provider ? btn("refresh", "Check feed", m.id, "chip") : ""}</div></div>`;
}
function describeGap(m, value) {
  const quantity = (x) =>
    x.toLocaleString("en-US", { maximumSignificantDigits: 3 });
  if (m.unit === "USD M" && value >= 1000)
    return "$" + quantity(value / 1000) + " billion";
  if (m.unit === "USD M") return "$" + quantity(value) + " million";
  if (m.unit === "K jobs") return quantity(value * 1000) + " jobs";
  return (
    quantity(value) + " " + (m.unit === "%" ? "percentage points" : esc(m.unit))
  );
}
function selectedHeadline(m, f) {
  const diff = f.expected - f.last;
  const change =
    m.unit === "%"
      ? n(diff) + " percentage points"
      : f.last === 0
        ? n(diff) + " " + esc(m.unit)
        : pct((100 * diff) / Math.abs(f.last));
  return `<section class="decisionBar"><div><span class="tag">Decision brief · ${date(f.end)}</span>
 <h2>${f.gap ? "Forecast " + (f.dir === "above" ? "below" : "above") + " target by " + describeGap(m, f.gap) : "Forecast meets your target"}</h2>
 <p>Projected change from ${date(m.rows.at(-1)[0])} is ${change}.</p></div>
 <div class="briefActions">${btn("page", "Test a scenario", 2)}${btn("page", "Ask assistant", 9)}</div></section>`;
}

function displayMetric(m, x) {
  if (m.provider && m.unit === "USD M")
    return (
      (x < 0 ? "−" : "") +
      "$" +
      (Math.abs(x) >= 1000
        ? (Math.abs(x) / 1000).toFixed(2) + "B"
        : n(Math.abs(x)) + "M")
    );
  if (m.provider && m.unit === "K jobs") return n(Math.round(x * 1000));
  if (m.unit === "%") return n(x) + "%";
  return m.provider && Math.abs(x) >= 1000
    ? x.toLocaleString("en-US", { maximumFractionDigits: 1 })
    : n(x);
}
function overview(m, f) {
  const open = state.jobs.filter((j) => j.status !== "Closed").length;
  return (
    lead(
      "Operations overview",
      metrics().length +
        " metrics · " +
        open +
        " open actions · " +
        esc(m.sector),
    ) +
    '<div class="cards summaryCards">' +
    stat(
      "Latest · " + date(m.rows.at(-1)[0]),
      displayMetric(m, f.last),
      (f.change > 0 ? "+" : "") +
        (m.unit === "%" ? n(f.change) + " pp" : displayMetric(m, f.change)) +
        " from last month",
      0,
    ) +
    stat(
      "Forecast · " + date(f.end),
      displayMetric(m, f.expected),
      btn("page", esc(f.best.name), 1, "plain"),
      1,
    ) +
    stat(
      "Target gap",
      m.unit === "%" ? n(f.gap) + " pp" : displayMetric(m, f.gap),
      pill(f.gap ? "Off track" : "On track", f.gap ? "warn" : "") +
        " " +
        (f.dir === "above" ? "≥" : "≤") +
        " " +
        displayMetric(m, f.target),
      2,
    ) +
    "</div>" +
    selectedHeadline(m, f) +
    '<div class="split"><div class="heroGraph">' +
    graph(m, f) +
    '</div><article class="ink resilience"><div class="between"><h2>Target resilience</h2>' +
    pill(f.h + " mo", "muted") +
    "</div>" +
    dial(100 * (1 - f.misses / f.total)) +
    "<p><strong>" +
    (f.total - f.misses) +
    " of " +
    f.total +
    '</strong> historical scenarios meet your target.</p><p class="dim">Daymark replayed past forecast errors against ' +
    date(f.end) +
    " to test the target.</p>" +
    btn("page", "Optimize resources", 6) +
    "</article></div>" +
    '<a class="checkModels" href="/workspace?monitor=1"><svg width="24" height="24" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12h5l3-8 4 16 3-8h5"/></svg><b>Model monitor</b><span>Check forecast drift and data freshness across all public indicators.</span></a>' +
    watch()
  );
}

function graph(m, f) {
  return (
    '<article><div class="between"><h2>' +
    esc(m.name) +
    "</h2>" +
    '<div class="flex">' +
    btn("rule", "Edit target", "", "chip") +
    btn("report", "Report", "", "chip") +
    "</div>" +
    '</div><div class="between lensHead"><p class="dim">' +
    esc(m.unit) +
    " · " +
    f.h +
    '-month horizon</p><div class="ranges"><button data-a="lens" data-id="outlook" aria-pressed="' +
    !showBacktest +
    '">Outlook</button><button data-a="lens" data-id="past" aria-pressed="' +
    showBacktest +
    '">Backtest</button></div></div>' +
    (showBacktest ? evidenceChart(m, f) : chart(m, f)) +
    feedStrip(m) +
    "</article>"
  );
}
function explain(m, f) {
  const model = ridge(
    m.rows.map((p) => p[1]),
    f.h,
  );
  const max = Math.max(...model.parts.map((p) => Math.abs(p.amount))) || 1;
  return (
    '<article class="spacing stack"><div class="between"><h2>Model explanation</h2>' +
    pill(
      f.best.name === "Ridge regression"
        ? "Selected · Ridge"
        : "Challenger · Ridge",
      "muted",
    ) +
    '</div><p class="dim">The regression learned from ' +
    model.count +
    " completed examples. Its starting value of " +
    n(model.base) +
    " includes the average change. Add each contribution to get " +
    n(model.value) +
    " " +
    esc(m.unit) +
    ". Associations do not establish cause.</p>" +
    model.parts
      .map(
        (p) =>
          '<div class="attribution"><span>' +
          p.name +
          '</span><div><i style="left:' +
          (p.amount >= 0 ? 50 : 50 + (49 * p.amount) / max) +
          "%;width:" +
          (49 * Math.abs(p.amount)) / max +
          "%;background:" +
          (p.amount >= 0 ? "#008371" : "#d1663b") +
          '"></i></div><b>' +
          (p.amount > 0 ? "+" : "") +
          n(p.amount) +
          "</b></div>",
      )
      .join("") +
    "</article>"
  );
}
function optimizer(m, f) {
  const scale = Math.max(f.gap, Math.abs(f.last) * 0.01, f.radius / 2, 1);
  const input = (name, label, value, min, max, step = 1) =>
    "<label>" +
    label +
    '<input type="number" required name="' +
    name +
    '" min="' +
    min +
    '" max="' +
    max +
    '" value="' +
    value +
    '" step="' +
    step +
    '"></label>';
  return (
    lead(
      "Resource optimizer",
      "Find a low-cost mix that meets your target under uncertainty.",
    ) +
    '<article class="between"><div><b>' +
    esc(m.name) +
    " · " +
    date(f.end) +
    '</b><p class="dim">Baseline ' +
    n(f.expected) +
    " · Goal " +
    (f.dir === "above" ? "≥" : "≤") +
    " " +
    n(f.target) +
    " " +
    esc(m.unit) +
    "</p></div>" +
    btn("rule", "Edit target") +
    "</article>" +
    '<div class="split solver"><article class="stack"><h2>Planning assumptions</h2><form id="solve" class="form">' +
    input("budget", "Budget ($)", 6000, 0, 1e12, 0.01) +
    input("goal", "Target hit rate (%)", 80, 1, 100) +
    [0, 1]
      .map(
        (i) =>
          '<fieldset class="span form"><legend>Option ' +
          (i ? "B" : "A") +
          '</legend><label class="span">Resource name<input name="label' +
          i +
          '" required maxlength="35" value="' +
          (i ? "Contract capacity" : "Internal capacity") +
          '"></label>' +
          input("cost" + i, "Cost per unit ($)", i ? 900 : 400, 0, 1e12, 0.01) +
          input(
            "effect" + i,
            "Gain per unit",
            +(scale * (i ? 0.55 : 0.25)).toPrecision(4),
            0,
            1e14,
            "any",
          ) +
          input("cap" + i, "Max units", i ? 6 : 10, 0, 20) +
          input("reliability" + i, "Delivery chance (%)", i ? 90 : 70, 0, 100) +
          "</fieldset>",
      )
      .join("") +
    '<button class="primary span">Run 4,000 simulations</button></form><p class="tiny">Example assumptions. A successful unit improves the metric by its gain, lowering it for a ceiling target. Enter your own costs and effects.</p></article><div id="solution" class="stack"></div></div>'
  );
}
function runSolver(m, f) {
  const form = $("solve");
  const run = () => {
    const v = Object.fromEntries(new FormData(form));
    const assumptions = {
      budget: +v.budget,
      goal: +v.goal,
      levers: [0, 1].map((i) => ({
        label: v["label" + i],
        effect: +v["effect" + i],
        cost: +v["cost" + i],
        cap: +v["cap" + i],
        reliability: +v["reliability" + i],
      })),
    };
    const result = optimize(f, assumptions);
    const { choices, frontier, best, feasible } = result;
    const x = (c) => 44 + (470 * c.cost) / (assumptions.budget || 1),
      y = (c) => 230 - 2.1 * c.rate;
    const chart =
      '<svg class="chart" viewBox="0 0 548 270" fill="#576787" font-size="13" aria-label="Cost in dollars versus simulated target hits">' +
      [0, 25, 50, 75, 100]
        .map(
          (v) =>
            '<path d="M44 ' +
            y({ rate: v }) +
            'H516" stroke="#dae3eb"/><text x="0" y="' +
            (4 + y({ rate: v })) +
            '">' +
            v +
            "%</text>",
        )
        .join("") +
      '<path stroke="#c66132" stroke-dasharray="4 4" d="M44 ' +
      y({ rate: +v.goal }) +
      'H516"/><polyline stroke="#008371" stroke-width="2" fill="none" points="' +
      frontier.map((c) => x(c) + "," + y(c)).join(" ") +
      '"/>' +
      choices
        .map(
          (c, i) =>
            '<circle class="choiceDot" data-choice="' +
            i +
            '" cx="' +
            x(c) +
            '" cy="' +
            y(c) +
            '" r="' +
            (c === best ? 7 : 4.5) +
            '" fill="' +
            (c === best
              ? "#5136bd"
              : frontier.includes(c)
                ? "#008371"
                : "#b6bdde") +
            '"><title>$' +
            n(c.cost) +
            " · " +
            pct(c.rate) +
            "</title></circle>",
        )
        .join("") +
      '<text x="44" y="256">$0</text><text x="515" text-anchor="end" y="256">$' +
      n(+v.budget) +
      "</text></svg>";
    $("solution").innerHTML =
      '<article class="stack"><div class="between"><h2>Cost vs. target hits</h2>' +
      pill(choices.length + " combinations") +
      "</div>" +
      chart +
      '<p class="dim">Green marks the best hit rate at each cost. Purple is the recommendation. The dotted line is your minimum.</p><label>Inspect a combination<select id="inspect">' +
      choices
        .map(
          (c, i) =>
            '<option value="' +
            i +
            '" ' +
            (c === best ? "selected" : "") +
            ">A × " +
            c.i +
            " · B × " +
            c.j +
            " · $" +
            n(c.cost) +
            " · " +
            pct(c.rate) +
            "</option>",
        )
        .join("") +
      '</select></label></article><article class="stack" id="winner"></article><article class="stack"><h3>Simulation assumptions</h3><p class="dim">Each trial draws a historical forecast error and independently tests delivery for each unit. All combinations share the same draws. Hit rates depend on these assumptions. The solver chooses the cheapest qualifying combination or the highest rate within budget.</p>' +
      btn("downloadSolver", "Download comparison CSV") +
      "</article>";
    const show = (c) => {
      const label =
        c.i +
        " × " +
        assumptions.levers[0].label +
        " + " +
        c.j +
        " × " +
        assumptions.levers[1].label;
      $("winner").innerHTML =
        pill(
          c !== best
            ? "Alternate mix"
            : feasible
              ? "Lowest qualifying cost"
              : "Goal unreachable within budget",
          c.rate >= +v.goal ? "" : "warn",
        ) +
        "<h2>" +
        esc(label) +
        '</h2><div class="pair"><div><div class="big">$' +
        n(c.cost) +
        '</div>total cost</div><div><div class="big">' +
        pct(c.rate) +
        '</div>simulated hit rate</div></div><p class="dim">Expected endpoint ' +
        n(f.expected + c.delta) +
        " · Mean simulated shortfall " +
        n(c.loss) +
        " " +
        esc(m.unit) +
        '</p><button class="primary" id="adopt">Save to scenarios</button>';
      $("adopt").onclick = () => {
        const s = scenario(f, f.target, f.dir, c.delta);
        state.plans.unshift({
          key,
          id: uid(),
          name: label,
          model: f.best.name,
          end: f.end,
          target: f.target,
          dir: f.dir,
          base: f.expected,
          delivery: 100,
          expected: s.expected,
          gap: s.gap,
          cost: c.cost,
          delta: c.delta,
          simulation: { assumptions, ...c },
        });
        persist("Saved mix " + label);
        page = 2;
        render();
        toast("Saved under Scenarios");
        document
          .querySelector(".scroll")
          ?.scrollIntoView?.({ block: "center" });
      };
    };
    const inspect = $("inspect");
    inspect.onchange = () => show(choices[+inspect.value]);
    for (const dot of document.querySelectorAll("[data-choice]"))
      dot.onclick = () => {
        inspect.value = dot.dataset.choice;
        inspect.onchange();
      };
    show(best);
    document.querySelector("[data-a=downloadSolver]").onclick = () =>
      download(
        "daymark-mixes.csv",
        "units_a,units_b,cost,hit_rate_pct,mean_gap\n" +
          choices
            .map((c) => [c.i, c.j, c.cost, c.rate, c.loss].join(","))
            .join("\n"),
        "text/csv",
      );
  };
  form.oninput = () => {
    $("solution").innerHTML =
      "<article>Assumptions changed. Run the simulations to refresh your options.</article>";
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    run();
  };
  run();
}
async function provenance(id) {
  const m = metrics().find((x) => x.id === id);
  modal("Release history", '<p class="dim">Loading verified releases…</p>');
  const el = $("modal").firstElementChild;
  try {
    const r = await fetch("/api/history/" + id);
    if (!r.ok) throw Error();
    const { entries, enabled } = await r.json();
    if (!el.isConnected) return;
    el.innerHTML =
      esc(m.name) +
      " · Up to 25 six-hour checks. Revisions count changes to previously reported months." +
      (entries.length
        ? table(
            ["Checked UTC", "Period", "Added", "Revised", "Hash"],
            entries.map((v) => [
              esc(v.checked.slice(0, 16)),
              esc(v.period),
              v.added,
              v.revisions,
              esc(v.digest.slice(0, 10)),
            ]),
          )
        : '<p class="note spacing">' +
          (enabled
            ? "No stored checks yet. Refresh the source to begin."
            : "Release history requires hosted storage.") +
          "</p>");
  } catch {
    el.textContent =
      "Release history is unavailable. The local snapshot is still accessible.";
  }
}

function lab(m, f) {
  const audit = benchmark(m.rows, f.h);
  const holdout = audit.predictions.length
    ? '<article class="stack spacing"><h2>Walk-forward check</h2><p>Across ' +
      audit.predictions.length +
      " later endpoints, model selection scored <b>" +
      pct(audit.adaptive) +
      "</b> WAPE versus <b>" +
      pct(audit.naive) +
      "</b> for repeating the last value. Lower is better.</p><details><summary>Inspect unseen endpoints</summary>" +
      table(
        ["Month", "Selected model", "Prediction", "Last value", "Actual"],
        audit.predictions.map((p) => [
          p.outcome,
          p.model,
          n(p.forecast),
          n(p.baseline),
          n(p.truth),
        ]),
      ) +
      '</details><p class="dim">Selection repeats at every cutoff, with only prior observations available. Public data may include later revisions.</p></article>'
    : '<p class="note spacing">Add more observations for independent walk-forward scoring.</p>';

  return (
    lead(
      "Forecast lab",
      "Compare time-series baselines and learned models at the same horizon.",
    ) +
    '<div class="split">' +
    graph(m, f) +
    '<article class="stack"><h2>Model selection</h2><p class="dim">Lowest mean absolute error over ' +
    f.total +
    " rolling tests at " +
    f.h +
    " months.</p>" +
    f.leaderboard
      .map(
        (v, i) =>
          '<div><div class="between"><span>' +
          v.name +
          "</span><b>" +
          pct(v.wape) +
          "</b></div>" +
          bar((100 * v.mae) / (f.leaderboard.at(-1).mae || 1)) +
          "</div>",
      )
      .join("") +
    '<div class="tiny">Bars show relative MAE. Labels show weighted absolute percentage error.</div></article></div>' +
    '<div class="cards">' +
    card(
      "Endpoint error range",
      "±" + n(f.radius),
      "80th percentile · " + esc(m.unit),
    ) +
    card(
      "Unusual change score",
      n(f.z),
      Math.abs(f.z) >= 3 ? "Review the source" : "Robust z · alert at ±3",
    ) +
    card(
      "Forecast horizon",
      f.h + " months",
      btn("rule", "Change horizon", "", "plain"),
    ) +
    "</div>" +
    explain(m, f) +
    holdout +
    '<article class="stack"><h2>Validation ledger</h2><p class="dim">Each forecast uses only observations before its cutoff. These are selection scores on revised data, not independent accuracy estimates. The band shows the historical error scale at the endpoint. Its interior is illustrative.</p>' +
    table(
      ["Origin", "Outcome month", "Predicted", "Observed", "Residual"],
      f.best.errors
        .map((e, i) => {
          const j = m.rows.length - f.total + i;
          return [
            m.rows[j - f.h][0],
            m.rows[j][0],
            n(m.rows[j][1] - e),
            n(m.rows[j][1]),
            n(e),
          ];
        })
        .reverse(),
    ) +
    btn("exportLab", "Download validation CSV") +
    "</article>"
  );
}
function scenarios(m, f) {
  return (
    lead(
      "Scenario planner",
      "Model an intervention against the current baseline.",
    ) +
    '<div class="split"><article><h2>' +
    esc(m.name) +
    " · " +
    date(f.end) +
    '</h2><div id="projection"></div><div id="estimate" class="note spacing"></div></article>' +
    '<article><h2>Intervention</h2><form id="scenarioForm" class="form"><label class="span">Scenario name<input name="name" required maxlength="70" value="Operating plan ' +
    (state.plans.length + 1) +
    '"></label><label class="span">Endpoint change (+/− ' +
    esc(m.unit) +
    ')<input name="delta" required type="number" step="any" max="1e14" min="-1e14" value="' +
    (f.dir === "above" ? 1 : -1) * Number(f.gap.toPrecision(6)) +
    '"></label><label class="span">Expected delivery · <output id="pct">100%</output><input type="range" name="delivery" min="0" max="100" value="100"></label><label class="span">Implementation cost ($)<input type="number" name="cost" min="0" max="1e12" required value="0" step=".01"></label><button class="primary span">Save scenario</button></form></article></div>' +
    '<article><div class="between"><h2>Saved scenarios</h2>' +
    btn("rule", "Edit target") +
    "</div>" +
    comparison() +
    "</article>"
  );
}
function comparison() {
  const rows = state.plans.filter((p) => p.key === key);
  return rows.length
    ? table(
        ["Scenario", "Endpoint", "Adjusted", "Gap", "Cost", ""],
        rows.map((p) => [
          esc(p.name) +
            '<div class="tiny">Base ' +
            n(p.base) +
            " · " +
            (p.simulation
              ? pct(p.simulation.rate) + " hit rate"
              : p.delivery + "% delivery") +
            "</div>",
          p.end,
          n(p.expected),
          n(p.gap),
          "$" + n(p.cost),
          btn("task", "Create action", p.id, "chip"),
        ]),
      )
    : '<p class="dim spacing">Save scenarios to compare costs and turn a choice into an action.</p>';
}
function wireScenario(m, f) {
  const form = $("scenarioForm");
  const calc = () => {
    const values = Object.fromEntries(new FormData(form)),
      delivery = +values.delivery,
      adj = ((+values.delta || 0) * delivery) / 100;
    const result = scenario(f, f.target, f.dir, adj);
    $("projection").innerHTML = chart(m, f, adj);
    $("pct").textContent = delivery + "%";
    $("estimate").textContent =
      "Adjusted endpoint " +
      n(result.expected) +
      " · Remaining gap " +
      n(result.gap) +
      " " +
      m.unit +
      ". " +
      result.misses +
      " of " +
      result.total +
      " past errors would miss this target. Delivery ramps linearly. This is a what-if assumption.";
    return {
      key,
      id: uid(),
      name: values.name,
      delivery,
      cost: +values.cost,
      delta: +values.delta,
      base: f.expected,
      model: f.best.name,
      target: f.target,
      dir: f.dir,
      end: f.end,
      expected: result.expected,
      gap: result.gap,
    };
  };
  calc();
  form.oninput = calc;
  form.onsubmit = (e) => {
    e.preventDefault();
    const p = calc();
    state.plans.unshift(p);
    persist("Saved scenario " + p.name);
    render();
    toast("Scenario saved");
  };
}
function actions() {
  const rows = state.jobs.filter(
    (j) => statusFilter === "All" || j.status === statusFilter,
  );
  return (
    lead(
      "Action board",
      "Follow a decision from its forecast to the observed result.",
      btn("task", "＋ Add action", "", "primary"),
    ) +
    '<div class="flex spacing">' +
    ["All", "Planned", "In progress", "Closed"]
      .map((s) =>
        btn(
          "filter",
          s +
            " · " +
            state.jobs.filter((j) => s === "All" || j.status === s).length,
          s,
          statusFilter === s ? "choice" : "",
        ),
      )
      .join("") +
    "</div><article>" +
    (rows
      .map((j) => {
        const m = metrics().find((m) => m.id === j.key);
        const observed = m.rows.find((r) => r[0] === j.end)?.[1];
        const late = j.due < iso().slice(0, 10) && j.status !== "Closed";
        return (
          '<div class="case"><div class="between"><h2>' +
          esc(j.name) +
          '</h2><div class="flex">' +
          (late ? pill("Overdue", "warn") : "") +
          pill(j.status) +
          '</div></div><p class="dim">' +
          esc(m.name) +
          " · " +
          esc(j.owner) +
          " · Due " +
          j.due +
          "</p><p>" +
          esc(j.note) +
          '</p><div class="note">' +
          j.end +
          " · Target " +
          (j.dir === "above" ? "≥ " : "≤ ") +
          n(j.target) +
          " · Planned " +
          n(j.expected) +
          " · " +
          (observed == null
            ? "Waiting for observed value"
            : "Actual " +
              n(observed) +
              " · " +
              (scenario(
                { path: [observed], best: { errors: [0] } },
                j.target,
                j.dir,
              ).gap
                ? "Missed"
                : "Met")) +
          '</div><div class="flex spacing">' +
          btn("edit", "Update action", j.id) +
          btn("brief", "Export brief", j.id, "plain") +
          "</div><details><summary>Activity history</summary>" +
          j.history
            .map(
              ([at, s]) =>
                '<p class="dim">' +
                esc(at.slice(0, 16)) +
                " UTC · " +
                esc(s) +
                "</p>",
            )
            .join("") +
          "</details></div>"
        );
      })
      .join("") ||
      '<div class="stack"><h2>No actions here yet</h2><p class="dim">Assign an owner and due date to the current metric, or start with a saved scenario.</p>' +
        btn("scenario", "Open planner") +
        "</div>") +
    "</article>"
  );
}
function task(id, edit = false) {
  const job = edit ? state.jobs.find((j) => j.id === id) : null;
  const p = job || state.plans.find((j) => j.id === id);
  const m = metrics().find((x) => x.id === (p?.key || key)),
    f = assess(m);
  modal(
    edit ? "Update action" : "Create action",
    '<p class="dim">' +
      esc(m.name) +
      " · " +
      (p?.end || f.end) +
      " · " +
      esc(m.unit) +
      '</p><form id="task" class="form"><label class="span">Action<input name="name" maxlength="100" required value="' +
      esc(p?.name || "Review " + m.name) +
      '"></label><label>Owner<input required name="owner" maxlength="70" value="' +
      esc(job?.owner || "Me") +
      '"></label><label>Due date<input name="due" required type="date" value="' +
      (job?.due ||
        new Date(Date.now() + 604800000).toISOString().slice(0, 10)) +
      '"></label><label class="span">Status<select name="status">' +
      ["Planned", "In progress", "Closed"]
        .map(
          (s) =>
            "<option " +
            (job?.status === s ? "selected" : "") +
            ">" +
            s +
            "</option>",
        )
        .join("") +
      '</select></label><label class="span">Decision and follow-up<textarea name="note" rows="3" maxlength="1500">' +
      esc(job?.note || "") +
      '</textarea></label><button class="primary span">Save action</button></form>',
  );
  $("task").onsubmit = (e) => {
    e.preventDefault();
    const value = Object.fromEntries(new FormData(e.target));
    const log = [
      iso(),
      value.status +
        " · " +
        value.owner +
        " · due " +
        value.due +
        " · " +
        value.note,
    ];
    if (job) {
      Object.assign(job, value);
      job.history.unshift(log);
    } else
      state.jobs.unshift({
        ...value,
        id: uid(),
        key: m.id,
        end: p?.end || f.end,
        dir: p?.dir || f.dir,
        target: p?.target ?? f.target,
        expected: p?.expected ?? f.expected,
        base: p?.base ?? f.expected,
        cost: p?.cost ?? 0,
        model: p?.model || f.best.name,
        history: [log],
      });
    persist("Action " + value.status + ": " + value.name);
    close();
    statusFilter = "All";
    page = 3;
    render();
  };
}
let filter = "All",
  search = "";
function wireRegistry() {
  const el = $("sourceSearch");
  el.value = search;
  const apply = () => {
    search = el.value;
    const list = metrics();
    let shown = 0;
    document.querySelectorAll(".registry tbody tr").forEach((row, i) => {
      const m = list[i],
        status = !m.provider
          ? "Private"
          : m.live && !m.problem
            ? "Checked"
            : "Saved";
      row.hidden =
        !(filter === "All" || filter === status) ||
        ![m.name, m.sector, m.provider, m.id]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase().trim());
      if (!row.hidden) shown++;
    });
    $("registryCount").textContent =
      shown + " of " + list.length + " metrics · US economic indicators";
    document
      .querySelectorAll("[data-filter]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.filter === filter)),
      );
  };
  el.oninput = apply;
  document.querySelectorAll("[data-filter]").forEach(
    (b) =>
      (b.onclick = () => {
        filter = b.dataset.filter;
        apply();
      }),
  );
  apply();
}
function studio() {
  return (
    lead(
      "Data studio",
      "Check public releases and manage your own monthly metrics.",
      btn("upload", "＋ Import file", "", "primary"),
    ) +
    '<article class="registry"><div class="between"><h2>Source registry</h2><input type="search" aria-label="Search metrics" id="sourceSearch" placeholder="Search indicators"></div><p class="dim" id="registryCount">' +
    metrics().length +
    ' metrics · US economic indicators</p><div class="registryFilters">' +
    ["All", "Checked", "Saved", "Private"]
      .map(
        (t) =>
          '<button class="chip" data-filter="' +
          t +
          '" aria-pressed="' +
          (t === "All") +
          '">' +
          t +
          "</button>",
      )
      .join("") +
    "</div>" +
    table(
      ["Metric", "Unit", "Months", "Last month", "Source", ""],
      metrics().map((m) => [
        btn("select", esc(m.name), m.id, "plain") +
          '<div class="tiny">' +
          esc(releaseLabel(m)) +
          " · " +
          esc(m.checked.slice(0, 10)) +
          "</div>",
        esc(m.unit),
        m.rows.length,
        m.rows.at(-1)[0],
        m.provider
          ? '<a target="_blank" rel="noopener" href="' +
            esc(officialLink(m.id, m.via)) +
            '">' +
            esc(m.provider) +
            "</a>" +
            (m.id === "RSAFS" && m.via === "Census"
              ? ' · <a target="_blank" rel="noopener" href="' + officialLink("RSFSDP", "Census") + '">Food services</a>'
              : "")
          : "Private CSV",
        m.provider
          ? btn("history", "History", m.id, "plain") +
            " &nbsp; " +
            btn("refresh", "Refresh", m.id, "chip")
          : btn("replace", "Update", m.id, "chip"),
      ]),
    ) +
    "</article>" +
    '<div class="pair"><article class="stack"><h2>Bring your own KPI</h2><p>Use monthly orders, claim volume, patient visits, inventory, energy demand or another numeric measure. Select your date and value columns during import.</p>' +
    btn("template", "Get example CSV") +
    '</article><article class="stack"><h2>Quality checks</h2><p>One observation per month, 36–600 consecutive months, valid dates and finite values. No silent imputation or filling gaps with zeros.</p><p class="dim">Replace a private series with a longer file to review outcomes against earlier plans.</p></article></div>'
  );
}
function upload(replace) {
  const m = state.custom.find((x) => x.id === replace);
  modal(
    m ? "Update " + m.name : "Import a monthly metric",
    '<div class="stack"><p class="dim">CSV up to 1 MB. Use YYYY-MM dates and a header row. Only the selected series is stored on your device unless you explicitly save a cloud copy. Use aggregate data without personal identifiers.</p><input type="file" aria-label="CSV file" accept=".csv,text/csv" id="file"><div id="mapping"></div><p class="error" id="err"></p></div>',
  );
  $("file").onchange = async () => {
    $("mapping").innerHTML = "";
    $("err").textContent = "";
    const file = $("file").files[0];
    if (!file) return;
    if (!m && state.custom.length >= 100) {
      $("err").textContent = "Limit of 100 private metrics reached.";
      return;
    }
    try {
      if (file.size > 1000000) throw Error("Limit 1 MB");
      const t = csv(await file.text());
      const options = t[0]
        .map((h, i) => '<option value="' + i + '">' + esc(h) + "</option>")
        .join("");
      $("mapping").innerHTML =
        '<form class="form" id="map"><label>Month<select id="month">' +
        options +
        '</select></label><label>Value<select id="value">' +
        options +
        '</select></label><label class="span">Metric name<input required maxlength="60" id="name" value="' +
        esc(m?.name || file.name.replace(/\.csv$/i, "").slice(0, 60)) +
        '"></label><label>Unit<input required maxlength="24" id="unit" value="' +
        esc(m?.unit || "units") +
        '"></label><label>Business area<input required maxlength="32" id="sector" value="' +
        esc(m?.sector || "Operations") +
        '"></label><div id="preview" class="span note"></div><button id="commit" class="primary span">' +
        (m ? "Replace series" : "Import metric") +
        "</button></form>";
      $("value").selectedIndex = Math.min(1, t[0].length - 1);
      let pairs;
      const check = () => {
        $("commit").disabled = true;
        try {
          pairs = points(t, +$("month").value, +$("value").value);
          if (
            m &&
            (pairs.at(-1)[0] < m.rows.at(-1)[0] || pairs[0][0] > m.rows[0][0])
          )
            throw Error("Update must include all original months.");
          $("preview").textContent =
            pairs.length +
            " valid observations · " +
            pairs[0][0] +
            " to " +
            pairs.at(-1)[0] +
            " · Last value " +
            n(pairs.at(-1)[1]);
          $("commit").disabled = false;
        } catch (e) {
          $("preview").textContent = e.message;
        }
      };
      $("month").onchange = $("value").onchange = check;
      check();
      $("map").onsubmit = (e) => {
        e.preventDefault();
        check();
        if ($("commit").disabled) return;
        const next = {
          id: m?.id || uid(),
          rows: pairs,
          checked: iso(),
          name: $("name").value,
          unit: $("unit").value,
          sector: $("sector").value,
        };
        if (m) Object.assign(m, next);
        else state.custom.unshift(next);
        key = next.id;
        persist("Imported " + next.name + " · " + pairs.length + " months");
        close();
        page = 0;
        render();
        rule();
      };
    } catch (e) {
      $("err").textContent = e.message;
    }
  };
}
function rule() {
  const m = metric(),
    c = config(m);
  modal(
    "Planning target",
    '<p class="dim">' +
      esc(m.name) +
      " · " +
      esc(m.unit) +
      '</p><form class="form" id="rule"><label>Goal<select name="dir"><option value="above">At least</option><option value="below" ' +
      (c.dir === "below" ? "selected" : "") +
      '>At most</option></select></label><label>Target<input name="target" type="number" step="any" min="-1e14" max="1e14" required value="' +
      c.target +
      '"></label><label class="span">Months ahead<select name="h">' +
      [1, 2, 3, 4, 5, 6]
        .map(
          (i) =>
            "<option " + (c.h === i ? "selected" : "") + ">" + i + "</option>",
        )
        .join("") +
      '</select></label><p class="dim span">The horizon rolls forward with new data. Saved decisions keep their original target month.</p><button class="primary span">Apply target</button></form>',
  );
  $("rule").onsubmit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    state.rules[key] = { target: +v.target, h: +v.h, dir: v.dir };
    persist("Changed target for " + m.name);
    close();
    render();
  };
}
// Replay a historical release without touching the active planner.
function replay(id = "RSFSDP") {
  if (!Object.hasOwn(sources, id)) id = "RSFSDP";
  const rows = catalog.series[id],
    history = rows.slice(0, -3),
    actual = rows.at(-1)[1],
    last = history.at(-1),
    f = forecast(history, 3),
    forecastValue = f.path.at(-1);
  const [name, sector, unit, provider] = sources[id];
  const value = (v) => n(v) + " " + unit;
  const start = history.slice(-12).map((p) => p[1]);
  const low = Math.min(...start),
    high = Math.max(...start);
  const recent = start
    .map((v, i) => [10 + 40 * i, 97 - (82 * (v - low)) / (high - low || 1)])
    .join(" ");
  const choices = Object.keys(sources)
    .map(
      (k) =>
        '<option value="' +
        k +
        '" ' +
        (id === k ? "selected" : "") +
        ">" +
        esc(sources[k][0]) +
        "</option>",
    )
    .join("");
  const initial =
    '<div class="stack"><div class="between"><span class="tag">Historical replay · 1 / 2</span><span class="pill">Public data</span></div><select id="demoMetric" aria-label="Demo series">' +
    choices +
    '</select><div class="sampleHero"><span>Through ' +
    date(last[0]) +
    '</span><div class="big">' +
    value(last[1]) +
    '</div><svg viewBox="0 0 460 115" role="img" aria-label="Prior 12 months"><polygon points="10,112 ' +
    recent +
    ' 450,112" fill="#6ed9bc22"/><polyline points="' +
    recent +
    '" fill="none" stroke="#8df0ce" stroke-width="3.5" stroke-linejoin="round"/><circle cx="450" cy="' +
    recent.split(",").at(-1) +
    '" r="6" fill="#ffa976"/></svg><div class="between"><small>' +
    date(history.at(-12)[0]) +
    "</small><small>" +
    date(last[0]) +
    "</small></div></div><h3>Which estimate will be closer in " +
    date(f.end) +
    '?</h3><p class="dim">Daymark has held back the last three months. Pick an estimate to reveal the result.</p><div class="pair"><button id="pickModel" class="guess">' +
    esc(f.best.name) +
    "<strong>" +
    n(forecastValue) +
    '</strong></button><button id="pickBase" class="guess">Repeat last value<strong>' +
    n(last[1]) +
    '</strong></button></div><p class="tiny">' +
    esc(provider) +
    " via FRED · Revised monthly data. Your choice is not stored.</p></div>";
  if (!document.querySelector("dialog").open) modal("Try a forecast", initial);
  else {
    $("modalTitle").textContent = "Try a forecast";
    $("modal").innerHTML = initial;
  }
  $("demoMetric").onchange = (e) => replay(e.target.value);
  const reveal = (model) => {
    const a = Math.abs(actual - forecastValue),
      b = Math.abs(actual - last[1]);
    const best =
      a === b
        ? "Both forecasts tied."
        : (a < b ? "Daymark’s model" : "The last value") +
          " was closer by " +
          value(Math.abs(a - b)) +
          ".";
    $("modalTitle").textContent = "What happened?";
    $("modal").innerHTML =
      '<div class="stack"><div class="between"><span class="tag">Historical replay · 2 / 2</span><a href="https://fred.stlouisfed.org/series/' +
      id +
      '" target="_blank" rel="noopener">Source</a></div><div class="sampleHero"><span>' +
      esc(name) +
      " · " +
      date(f.end) +
      '</span><div class="big" id="reported">' +
      value(actual) +
      "</div>Reported outcome</div><p>" +
      best +
      "</p>" +
      table(
        ["Method", "Forecast", "Absolute error"],
        [
          [esc(f.best.name) + (model ? " ✓" : ""), n(forecastValue), n(a)],
          ["Last value" + (model ? "" : " ✓"), n(last[1]), n(b)],
        ],
      ) +
      '<p class="dim">✓ Your pick. This is one historical result. Open Forecast lab to compare rolling tests. The main planner includes the months just revealed and may use a newer release.</p><div class="flex"><button class="primary" id="demoLab">Open forecast lab</button><button id="demoAgain">Try another metric</button></div></div>';
    $("demoLab").onclick = () => {
      close();
      key = id;
      page = 1;
      render();
      checkFeed(key);
      window.scrollTo(0, 0);
    };
    $("demoAgain").onclick = () => replay(id);
    $("demoLab").focus();
  };
  $("pickModel").onclick = () => reveal(true);
  $("pickBase").onclick = () => reveal(false);
}
function report() {
  const m = metric(),
    f = assess(m),
    b = benchmark(m.rows, f.h);
  const name = esc(m.name),
    unit = esc(m.unit);
  const source = m.provider
    ? '<a href="https://fred.stlouisfed.org/series/' +
      m.id +
      '">' +
      esc(m.provider) +
      " via FRED · " +
      m.id +
      "</a>"
    : "Imported monthly series";
  const fragment = document.createElement("div");
  fragment.innerHTML = chart(m, f);
  const graphic = fragment.querySelector("svg");
  graphic
    .querySelectorAll(".probe:not(.keypoint),.probe path,.probe rect")
    .forEach((el) => el.remove());
  const stats = b.predictions.length
    ? "Across " +
      b.predictions.length +
      " walk-forward outcomes, weighted absolute percentage error was " +
      pct(b.adaptive) +
      " for model selection and " +
      pct(b.naive) +
      " for repeating the last value."
    : "Insufficient history to run an independent comparison.";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"><title>Daymark | ${name}</title>
 <style>body{font:16px/1.55 system-ui;color:#122e41;max-width:870px;padding:4%;margin:auto}header{border-bottom:2px solid #087764;padding-bottom:12px;font-weight:650;color:#087764}h1{font-size:34px;letter-spacing:-1px;margin-bottom:0}h2{font-size:20px}aside{display:flex;gap:24px;flex-wrap:wrap;background:#edf6f4;padding:20px;border-radius:12px}strong{display:block;font-size:24px}svg,table{width:100%}table{border-collapse:collapse;font-size:14px}th,td{text-align:right;padding:6px;border-bottom:1px solid #ccd9e1}td:first-child,th:first-child{text-align:left}a{color:#006e61}footer,small{font-size:13px;color:#506575}section{break-inside:avoid}footer{margin:20px 0;border-top:1px solid #ccd9e1;padding:12px 0}h1{overflow-wrap:anywhere}</style>
 <header>DAYMARK &nbsp; / &nbsp; FORECAST BRIEF &nbsp; · &nbsp; ${iso().slice(0, 10)}</header>
 <h1>${name}</h1><p>${source} · ${unit} · Data checked ${esc(m.checked.slice(0, 10))}</p>
 <aside><div>${date(m.rows.at(-1)[0])} actual<strong>${n(f.last)}</strong></div><div>${date(f.end)} forecast<strong>${n(f.expected)}</strong></div><div>Target<strong>${f.dir === "above" ? "≥" : "≤"} ${n(f.target)}</strong></div><div>Gap<strong>${n(f.gap)}</strong></div></aside>
 <section><h2>${esc(f.best.name)} · ${f.h}-month outlook</h2>${graphic.outerHTML}<small>Solid green · observed &nbsp; / &nbsp; dashed purple · forecast &nbsp; / &nbsp; orange · target. The shaded band illustrates past error size.</small></section>
 <p>${f.total - f.misses} of ${f.total} historical errors would meet this target when added to the endpoint forecast. This sensitivity test does not estimate probability.</p>
 <section><h2>Walk-forward evaluation</h2><p>${stats}</p>${
   b.predictions.length
     ? table(
         ["Outcome", "Method", "Forecast", "Actual"],
         b.predictions.map((p) => [
           p.outcome,
           esc(p.model),
           n(p.forecast),
           n(p.truth),
         ]),
       )
     : ""
 }</section>
 <footer>Selection uses only the observations through each cutoff. Public data can include revisions. An unchanged default target is an illustrative 2% increase. This file contains values for the selected metric. Review before sharing.</footer></html>`;
  download("Daymark-forecast-" + f.end + ".html", html, "text/html");
}

function warning(text = "") {
  const el = $("saveWarning");
  el.hidden = !text;
  $("saveMessage").textContent = text;
}
function refreshRoot() {
  key = "RSAFS";
  page = 5;
  statusFilter = "All";
  unresolvedOnly = false;
  warning();
  render();
}
function writeError(e) {
  return e?.name === "QuotaExceededError"
    ? "Storage is full. Your latest edits have not been saved. Download a backup."
    : e.message ||
        "Storage unavailable. Export your work before closing this tab.";
}
function summary(s) {
  return (
    s.custom.length +
    " imports · " +
    s.plans.length +
    " scenarios · " +
    s.jobs.length +
    " actions · " +
    Object.keys(s.rules).length +
    " targets"
  );
}
function backupPanel() {
  return (
    '<article class="stack spacing"><div class="between"><h2>Backup & recovery</h2>' +
    pill(
      scope === "guest" ? "Guest · local device" : "Personal workspace",
      "muted",
    ) +
    "</div><p>" +
    summary(state) +
    '</p><p class="dim">Restore a Daymark JSON file on this device. A replacement keeps one prior copy when available. Your backup includes private data and notes. Keep the file secure.</p><div class="flex">' +
    btn("loadBackup", "Restore file") +
    (device.previous()
      ? btn("undo", "Review previous copy") +
        btn("priorDownload", "Export previous copy", "", "plain")
      : "") +
    (device.broken && device.original
      ? btn("rescue", "Export original data")
      : "") +
    btn("clearDevice", "Clear this device", "", "plain") +
    '</div><details><summary>What is private?</summary><p class="dim">Guest data is visible to people using this browser profile. CSV files are processed here. Saving a cloud copy sends your personal workspace to your signed-in account. Team sharing sends only the summary you approve. Clearing this device removes local planning records and recovery copies. Cloud records and team boards stay in place.</p></details></article>'
  );
}
function restoreFile(previous = false) {
  modal(
    previous ? "Review previous copy" : "Restore a backup",
    '<div class="stack">' +
      (previous
        ? ""
        : '<label>Daymark JSON file <input type="file" id="restorePicker" accept=".json,application/json"></label>') +
      '<div role="status" id="restoreInfo"></div><button id="applyBackup" class="primary" disabled>Replace local workspace</button></div>',
  );
  const apply = $("applyBackup"),
    info = $("restoreInfo");
  let incoming,
    sequence = 0;
  async function review(file) {
    const current = ++sequence;
    apply.disabled = true;
    try {
      if (!previous && (!file || file.size > 5000000))
        throw Error("Select a file up to 5 MB.");
      const raw = previous ? device.previous() : await file.text();
      if (current !== sequence) return;
      incoming = parseBackup(raw);
      info.innerHTML =
        '<div class="note"><b>Incoming</b><p>' +
        summary(incoming) +
        '</p></div><p class="spacing"><b>Current</b><br>' +
        summary(state) +
        '</p><p class="dim">This replaces your local records, including any changes since the last restore. No cloud or team data will change.</p>';
      apply.disabled = false;
    } catch (e) {
      info.textContent = e.message;
    }
  }
  if (previous) review();
  else $("restorePicker").onchange = (e) => review(e.target.files[0]);
  apply.onclick = () => {
    try {
      device.write(incoming, "replace");
      state = incoming;
      close();
      refreshRoot();
      toast("Local workspace restored.");
    } catch (e) {
      info.textContent = writeError(e);
    }
  };
}
function erase() {
  modal(
    "Clear this device",
    '<div class="stack"><div class="note">' +
      summary(state) +
      '</div><p>This permanently clears local planning data and recovery copies for this profile. Cloud copies and shared decisions are unaffected.</p><div class="flex">' +
      btn("backup", "Download backup") +
      '<button id="confirmClear" class="danger">Clear local data</button></div></div>',
  );
  $("confirmClear").onclick = () => {
    try {
      device.clear();
      state = emptyState();
      close();
      refreshRoot();
      toast("Local planning data cleared.");
    } catch (e) {
      close();
      warning(writeError(e));
    }
  };
}

function settings() {
  return (
    lead(
      "Workspace settings",
      "Your private planning data and activity.",
      btn("backup", "Download backup"),
    ) +
    backupPanel() +
    '<article id="health" class="stack">Checking service…</article><div class="pair"><article class="stack"><h2>Storage</h2><p>Changes save on this device. Cloud copies include your imported metrics, targets, scenarios, actions and activity log. Only save data you have permission to store.</p><div class="flex">' +
    (cloud
      ? btn("save", "Save cloud copy", "", "primary") +
        btn("restore", "Restore cloud copy")
      : '<p class="dim">Cloud storage is unavailable in this session. Device storage remains active.</p>') +
    '</div><p class="tiny">Owners are labels for tracking responsibility. Assignments do not send messages.</p></article><article class="stack"><h2>How it works</h2><p>Daymark chooses the lowest-error projection from eligible models. It replays historical residuals against a target to test sensitivity. The resulting counts are scenarios, not calibrated probabilities.</p><p class="dim">Use the forecast lab to inspect every test. No model can establish a causal effect for your intervention.</p><a href="/source.zip">Download project source</a></article></div><article><h2>Activity · latest 150 changes</h2>' +
    table(
      ["Time (UTC)", "Event"],
      state.events.map(([at, s]) => [esc(at.slice(0, 16)), esc(s)]),
    ) +
    "</article>"
  );
}
async function sync(save) {
  try {
    if (scope === "guest" || (await account()) !== scope)
      throw Error(
        "Account changed or unavailable. Download your edits and reload before syncing.",
      );
    if (save) device.assertCurrent();
    const r = await fetch(
      "/api/workspace",
      save
        ? {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ state, version }),
          }
        : {},
    );
    if (!r.ok)
      throw Error(
        r.status === 409
          ? "Cloud version changed. Download a backup before restoring."
          : "Cloud storage unavailable. Changes remain local.",
      );
    const info = await r.json();
    if (!save) {
      if (!info.state) return toast("No cloud copy saved yet.");
      if (!confirm("Replace device data with your last saved cloud copy?"))
        return;
      if (!validState(info.state))
        return toast("Unrecognized backup. Kept your current data.");
      device.write(info.state, "replace");
      warning();
      state = info.state;
      key = "RSAFS";
      persist("Restored cloud copy");
    }
    version = info.version;
    try {
      storage.setItem(versionKey, version);
    } catch {}
    render();
    toast(save ? "Cloud copy saved" : "Restored");
  } catch (e) {
    toast(e.message);
  }
}
function render() {
  $("tour").textContent = page === 7 ? "Forecast demo" : "Try a demo";
  $("crumb").textContent = "Planning workspace   /   " + pages[page];
  const order = [0, 8, 9, 1, 11, 2, 6, 3, 7, 10, 4, 5];
  const mobile = $("mobileMenu");
  mobile.innerHTML = order
    .map((i) => '<option value="' + i + '">' + pages[i] + "</option>")
    .join("");
  mobile.value = String(page);
  mobile.onchange = () =>
    document.querySelector('nav [data-id="' + mobile.value + '"]').click();
  document.querySelector("nav").innerHTML = order
    .map(
      (i) =>
        (({
          0: '<div class="navGroup">Workspace</div>',
          1: '<div class="navGroup">Planning</div>',
          10: '<div class="navGroup">Monitoring</div>',
        })[i] || "") +
        btn(
          "page",
          '<svg width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" viewBox="0 0 24 24"><path d="' +
            icons[i] +
            '"/></svg>' +
            pages[i],
          i,
          page === i ? "active" : "",
        ),
    )
    .join("");
  $("sync").textContent = device.warning
    ? "Check storage"
    : cloud
      ? "Device · Cloud available"
      : "Saved on this device";
  if (page === 8 && !desks.current().ids.includes(key))
    key = desks.current().ids[0];
  const m = metric(),
    f = assess(m);
  $("content").innerHTML = [
    overview,
    lab,
    scenarios,
    actions,
    studio,
    settings,
    optimizer,
    () =>
      lead(
        "Team workspace",
        teamDemo
          ? "Try a decision with a sample team. Your personal plans stay separate."
          : "Private by default. Share selected summaries with your team.",
        teamDemo ? "" : '<a href="/workspace?team=demo">Try the team demo</a>',
      ) + '<div id="teamSpace"></div>',
    () =>
      lead(
        "Industry workspaces",
        "Choose an industry, check the economic data and test a local plan.",
        "",
      ) + desks.panel(publicData, key, spark),
    () =>
      lead(
        "AI planning assistant",
        "Ask about one metric at a time. Change the selection to switch context.",
      ) + desks.assistant(m, f),
    () =>
      lead(
        "Model monitor",
        "Review changes in forecast accuracy and source freshness.",
        btn("page", "Refresh status", 10, "chip"),
      ) + '<section id="monitor"></section>',
    () =>
      lead(
        "Demand lab",
        "NYC yellow taxis · 14-day planning replay",
        btn("page", "Ask assistant", 9, "chip"),
      ) + '<div id="demandLab"></div>',
  ][page](m, f);
  if (page === 8)
    desks.wirePanel((id) => {
      key = id;
      render();
    }, download);
  if (page === 8 && desks.current().name === "Healthcare")
    checkFeed("CES6562200001");
  if (page === 9) desks.wireAssistant(m, config(m));
  if (page === 11) wireCapacity($("demandLab"), download);
  if (page === 10) wireMonitor($("monitor"), download);
  if ($("metric"))
    $("metric").onchange = (e) => {
      key = e.target.value;
      render();
      if (page !== 9) checkFeed(key);
    };
  if (page === 7) {
    if (teamDemo) {
      showDemo ??= createDemo(catalog.series);
      showDemo($("teamSpace"), scope === "guest");
    } else teams($("teamSpace"), state, toast);
  }
  if (page === 4) wireRegistry();
  if (page === 5) health($("health"));
  document.querySelector("nav .active")?.setAttribute("aria-current", "page");
  if (page === 6) runSolver(m, f);
  if (page === 2) wireScenario(m, f);
}
let compact = innerWidth < 650;
window.addEventListener("resize", () => {
  const next = innerWidth < 650;
  if (compact !== next) {
    compact = next;
    if (page === 0 || page === 1) render();
  }
});
const checked = new Map(),
  inflight = new Set();
function autoCheck() {
  if (document.visibilityState === "hidden") return;
  if (page === 0 || page === 1) checkFeed(key);
  if (page === 8 && desks.current().name === "Healthcare")
    checkFeed("CES6562200001");
}
document.addEventListener("visibilitychange", autoCheck);
window.setInterval(autoCheck, 300000);
async function checkFeed(id, manual = false) {
  if (
    !Object.hasOwn(sources, id) ||
    inflight.has(id) ||
    (!manual && Date.now() < (checked.get(id) || 0))
  )
    return;
  inflight.add(id);
  const m = publicData.find((x) => x.id === id);
  try {
    const result = await (await fetch("/api/feed/" + id)).json();
    if (
      !result.live ||
      !Array.isArray(result.rows) ||
      result.rows.at(-1)[0] < m.rows.at(-1)[0]
    )
      throw Error();
    if ([2, 6, 9].includes(page) && !manual) {
      checked.delete(id);
      return;
    }
    m.rows = result.rows;
    m.verified = result.verified;
    m.problem = false;
    checked.set(
      id,
      Math.max(Date.now() + 60000, Date.parse(result.checked) + 21600000),
    );
    m.live = true;
    m.via = result.via;
    m.checked = result.checked;
    if ((key === id && [0, 1].includes(page)) || page === 4) render();
    if (manual) toast("Checked " + m.name + " through " + m.rows.at(-1)[0]);
  } catch {
    m.problem = true;
    checked.set(id, Date.now() + 300000);
    if (manual) toast("Update unavailable. Kept prior verified data.");
    if ((key === id && [0, 1].includes(page)) || page === 4) render();
  } finally {
    inflight.delete(id);
    if (page === 8 && document.querySelector('[data-signal="' + id + '"]')) {
      const wrapper = document.createElement("div");
      wrapper.innerHTML = desks.panel(publicData, key, spark);
      const next = wrapper.querySelector('[data-signal="' + id + '"]');
      if (next)
        document.querySelector('[data-signal="' + id + '"]').innerHTML =
          next.innerHTML;
    }
  }
}
$("import").onclick = () => upload();
$("newPlan").onclick = () => {
  page = 2;
  render();
  window.scrollTo(0, 0);
};
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-a]");
  if (!el) return;
  const { a, id } = el.dataset;
  switch (a) {
    case "tour":
      return replay();
    case "report":
      return report();
    case "lens":
      showBacktest = id === "past";
      render();
      return;
    case "exportErrors": {
      const m = metric(),
        f = assess(m),
        b = benchmark(m.rows, f.h);
      download(
        "Daymark-errors-" + f.end + ".csv",
        [
          "origin,month,model,forecast,last_value,actual,absolute_error",
          ...b.predictions.map((p) =>
            [
              p.origin,
              p.outcome,
              p.model,
              p.forecast,
              p.baseline,
              p.truth,
              Math.abs(p.forecast - p.truth),
            ].join(","),
          ),
        ].join("\n"),
        "text/csv",
      );
      return;
    }
    case "span":
      span = Number(id);
      if (page === 2) {
        $("scenarioForm").oninput();
        return;
      }
      render();
      return;
    case "watch":
      watchMode = id;
      render();
      return;
    case "reviewOnly":
      unresolvedOnly = !unresolvedOnly;
      render();
      return;
    case "history":
      return provenance(id);
    case "page":
      page = +id;
      break;
    case "select":
      key = id;
      page = 0;
      break;
    case "data":
      page = 4;
      break;
    case "scenario":
      page = 2;
      break;
    case "rule":
      return rule();
    case "filter":
      statusFilter = id;
      break;
    case "task":
    case "edit":
      return task(id, a === "edit");
    case "upload":
    case "replace":
      return upload(id);
    case "refresh":
      el.disabled = true;
      el.textContent = "Checking…";
      return checkFeed(id, true).finally(render);
    case "brief": {
      const j = state.jobs.find((x) => x.id === id),
        m = metrics().find((x) => x.id === j.key);
      const actual = m.rows.find((r) => r[0] === j.end)?.[1];
      return download(
        "Daymark-" + j.end + ".txt",
        [
          "Daymark / " + j.name,
          m.name + " · " + m.unit,
          j.owner + " · " + j.status + " · due " + j.due,
          "Target month " + j.end + " · " + j.dir + " or equal to " + j.target,
          "Baseline " +
            j.base +
            " · planned " +
            j.expected +
            " · cost $" +
            j.cost,
          "Observed " + (actual ?? "Pending"),
          j.note,
          m.provider
            ? "https://fred.stlouisfed.org/series/" + m.id
            : "Private CSV",
          ...j.history.map((x) => x.join(" · ")),
        ].join("\n\n"),
      );
    }
    case "exportLab": {
      const f = assess(metric()),
        rows = metric().rows;
      return download(
        "validation.csv",
        "origin,month,forecast,actual,error\n" +
          f.best.errors
            .map((v, i) => {
              const j = rows.length - f.total + i;
              return [
                rows[j - f.h][0],
                rows[j][0],
                rows[j][1] - v,
                rows[j][1],
                v,
              ].join(",");
            })
            .join("\n"),
        "text/csv",
      );
    }
    case "template":
      return download(
        "retail-example.csv",
        "month,retail_sales_usd_millions\n" +
          catalog.series.RSAFS.map((v) => v.join(",")).join("\n"),
        "text/csv",
      );
    case "loadBackup":
      return restoreFile();
    case "undo":
      return restoreFile(true);
    case "rescue":
      return download("daymark-original.txt", device.original);
    case "priorDownload":
      return download(
        "daymark-checkpoint.json",
        device.previous(),
        "application/json",
      );
    case "clearDevice":
      return erase();
    case "reload":
      return window.location.reload();
    case "backup":
      return download(
        "Daymark.json",
        JSON.stringify(state, null, 2),
        "application/json",
      );
    case "save":
    case "restore":
      return sync(a === "save");
  }
  render();
  window.scrollTo(0, 0);
  if (page === 0 || page === 1) checkFeed(key);
});
render();
warning(device.warning);
const replayId = new URLSearchParams(window.location.search).get("demo");
if (replayId !== null) replay(replayId);
if (page !== 8 && page !== 9) checkFeed(key);
fetch("/api/workspace")
  .then(async (r) => {
    if (!r.ok || scope === "guest") return;
    const info = await r.json();
    cloud = true;
    version = storage?.getItem(versionKey) || "";
    $("sync").textContent = "Device · Cloud available";
    if (info.state && info.version !== version)
      toast("Cloud copy available in Settings");
    if (page === 5) render();
  })
  .catch(() => {});
