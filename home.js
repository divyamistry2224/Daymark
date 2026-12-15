import { sources, forecast, shiftMonth } from "./series.js";

const node = (id) => document.getElementById(id);
const menu = node("menu"),
  toggle = node("toggle");
function expand(show) {
  menu.classList.toggle("open", show);
  toggle.setAttribute("aria-expanded", String(show));
}
toggle.onclick = (event) => {
  const show = !menu.classList.contains("open");
  expand(show);
  if (show && event.detail === 0) menu.querySelector("a").focus();
};
document.addEventListener("click", (e) => {
  if (!toggle.contains(e.target)) expand(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.classList.contains("open")) {
    expand(false);
    toggle.focus();
  }
});
document.addEventListener("focusin", (e) => {
  if (!menu.contains(e.target) && !toggle.contains(e.target)) expand(false);
});

const shortlist = [
  ["RSAFS", "Retail & food sales", (v) => "$" + (v / 1000).toFixed(1) + "B"],
  ["INDPRO", "Industrial production", (v) => v.toFixed(2)],
  ["HOUST", "Housing starts", (v) => (v / 1000).toFixed(3) + "M"],
  ["RSFSDP", "Food service sales", (v) => "$" + (v / 1000).toFixed(1) + "B"],
];
function month(key) {
  return new Date(key + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
function change(rows) {
  const prior = rows.at(-2)[1];
  const pct = (100 * (rows.at(-1)[1] - prior)) / Math.abs(prior);
  return [
    pct < 0 ? "#bb453b" : "#08745e",
    (pct < 0 ? "−" : "+") + Math.abs(pct).toFixed(2) + "%",
  ];
}
function graphic(rows, id, preview) {
  const w = preview ? 112 : 470,
    h = preview ? 50 : 165;
  const values = rows.map((pair) => pair[1]);
  const low = Math.min(...values),
    high = Math.max(...values);
  const xy = values.map((v, i) =>
    [
      6 + ((w - 12) * i) / (values.length - 1),
      h - 10 - ((h - 20) * (v - low)) / (high - low || 1),
    ].map((n) => n.toFixed(1)),
  );
  const points = xy.map((pair) => pair.join(",")).join(" ");
  const [x, y] = xy.at(-1);
  const color = preview ? "var(--trend)" : "#2455dc";
  const grid = preview
    ? ""
    : [0.1, 0.35, 0.6, 0.85]
        .map(
          (f) =>
            '<path d="M0 ' +
            h * f +
            "h" +
            w +
            '" stroke="#dce3ef" stroke-dasharray="4 5"/>',
        )
        .join("");
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true" fill="none">
 <defs><linearGradient id="fill${id}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".26"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
 ${grid}<polygon points="6,${h} ${points} ${x},${h}" fill="url(#fill${id})"/>
 <polyline points="${points}" stroke="${color}" stroke-width="${preview ? 2.5 : 3}" stroke-linecap="round" stroke-linejoin="round"/>
 ${preview ? "" : '<circle cx="' + x + '" cy="' + y + '" r="5" fill="#2455dc"/>'}</svg>`;
}
function outlook(series) {
  const rows = series.RSAFS,
    model = forecast(rows);
  const dates = Array.from({ length: 3 }, (_, i) =>
    shiftMonth(rows.at(-1)[0], i + 1),
  );
  const value = (v) => "$" + (v / 1000).toFixed(1) + "B";
  const growth = (model.path.at(-1) / model.last - 1) * 100;
  const buttons = [...document.querySelectorAll("[data-range]")];
  function render(span) {
    for (const b of buttons)
      b.setAttribute("aria-pressed", String(Number(b.dataset.range) === span));
    const past = rows.slice(-span),
      points = past.concat(model.path.map((v, i) => [dates[i], v]));
    const ymin = Math.min(...points.map((p) => p[1])),
      ymax = Math.max(...points.map((p) => p[1]));
    const step = Math.ceil((ymax - ymin) / 4 / 5000) * 5000;
    const low = Math.floor(ymin / step) * step;
    const high = Math.ceil(ymax / step) * step;
    const x = (i) => 54 + (462 * i) / (points.length - 1),
      y = (v) => 19 + (164 * (high - v)) / (high - low);
    const line = (a, start) =>
      a.map(([, v], i) => x(i + start) + "," + y(v)).join(" ");
    const last = span - 1;
    const format = (i) => month(points[i][0]).replace(" 20", " ’");
    const ticks = Array.from(
      { length: Math.round((high - low) / step) + 1 },
      (_, i) => low + i * step,
    );
    const labels = [0, 1, 2, 3, 4].map((i) =>
      Math.round(((points.length - 1) * i) / 4),
    );
    node("outlookStats").innerHTML = `
      <div><small>${month(past.at(-1)[0])} actual</small><strong>${value(model.last)}</strong></div>
      <div><small>${month(model.end)} forecast</small><strong>${value(model.path.at(-1))}</strong></div>
      <span class="growth ${growth < 0 ? "negative" : ""}">${growth > 0 ? "+" : ""}${growth.toFixed(1)}%</span>`;
    node("outlookGraph").innerHTML = `
    <svg viewBox="0 0 536 219" role="group" aria-label="Monthly US retail and food sales, in billions of dollars, with a three-month forecast. Focus a month for details.">
      <defs><linearGradient id="actualWash" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#2863ed" stop-opacity=".18"/><stop offset="1" stop-color="#2863ed" stop-opacity=".008"/></linearGradient></defs>
      <rect x="${x(last)}" y="19" width="${526 - x(last)}" height="164" rx="3" fill="#f1f5ff"/>
      ${ticks.map((v) => `<path d="M54 ${y(v)}H526" stroke="#dee5f0" stroke-dasharray="3 4"/><text x="43" y="${y(v) + 4.5}" text-anchor="end">${v / 1000}B</text>`).join("")}
      ${labels.map((i, k) => `<text x="${x(i)}" y="211" text-anchor="${k === 4 ? "end" : k ? "middle" : "start"}">${format(i)}</text>`).join("")}
      <polygon points="54,183 ${line(past, 0)} ${x(last)},183" fill="url(#actualWash)"/>
      <path d="M${x(last)} 19V183" stroke="#94a9d6" stroke-dasharray="3 4"/>
      <polyline fill="none" stroke="#2455dc" stroke-linejoin="round" stroke-width="3.2" points="${line(past, 0)}"/>
      <polyline fill="none" stroke="#2455dc" stroke-width="3.2" stroke-dasharray="6 5" points="${line(points.slice(last), last)}"/>
      ${points
        .map(
          (
            [d, v],
            i,
          ) => `<g data-observation="${i}" tabindex="0" role="img" aria-label="${month(d)}, ${i <= last ? "actual" : "forecast"} ${value(v)}">
       <circle cx="${x(i)}" cy="${y(v)}" r="5.4" fill="${i <= last ? "#2455dc" : "white"}" stroke="${i <= last ? "white" : "#2455dc"}" stroke-width="2.6" class="${i === last || i === points.length - 1 ? "endpoint" : "point"}"/>
       <rect x="${x(i) - 230 / (points.length - 1)}" y="4" height="187" width="${460 / (points.length - 1)}" fill="transparent"/></g>`,
        )
        .join("")}
    </svg><output hidden></output>`;
    const panel = node("outlookGraph"),
      tip = panel.querySelector("output");
    function inspect(e) {
      const el = e.target.closest("[data-observation]");
      if (!el) return;
      const i = +el.dataset.observation;
      tip.textContent = el.getAttribute("aria-label");
      tip.style.left = Math.max(30, Math.min(70, (x(i) * 100) / 536)) + "%";
      tip.style.top = (y(points[i][1]) * 100) / 219 + "%";
      tip.hidden = false;
    }
    const graph=panel.querySelector("svg");
    for(const evt of ["pointerover","focusin"])graph.addEventListener(evt,inspect);
    for(const evt of ["pointerleave","focusout"])graph.addEventListener(evt,()=>tip.hidden=true);
  }
  buttons.forEach((b) => {
    b.disabled = false;
    b.onclick = () => render(+b.dataset.range);
  });
  render(12);
}

function draw(series) {
  const select = node("series");
  select.replaceChildren();
  for (const [id, [title]] of Object.entries(sources)) {
    const rows = series[id]?.slice(-12);
    if (
      rows?.length !== 12 ||
      !rows.every(([m, v]) => Number.isFinite(v) && /^\d{4}-\d{2}$/.test(m))
    )
      throw Error("Invalid series");
    select.add(new Option(title, id));
  }
  outlook(series);
  select.value = "RSFSDP";
  select.disabled = false;
  function display() {
    const id = select.value;
    const rows = series[id].slice(-12);
    const [, , unit, provider] = sources[id];
    const format = (v) =>
      v.toLocaleString("en-US", { maximumFractionDigits: 3 });
    const [color, pct] = change(rows);
    const projection = forecast(series[id]);
    node("lab").href = "https://daymark.divyamistry2224-642.workers.dev/workspace?series=" + id;
    node("history").innerHTML =
      `<div><strong>${format(rows.at(-1)[1])} ${unit}</strong><span style="color:${color}">${pct} in ${month(rows.at(-1)[0])}</span></div>
 ${graphic(rows, "panel", false)}
 <div class="range"><span>${month(rows[0][0])}</span><span>${month(rows.at(-1)[0])}</span></div>
 <h3>Three-month forecast</h3>${projection.path.map((v,i)=>'<div class="range"><span>'+month(shiftMonth(rows.at(-1)[0],i+1))+'</span><strong>'+format(v)+' '+unit+'</strong></div>').join("")}<small>${projection.leaderboard[0].name} · Lowest mean absolute error in historical testing</small><br> <small>${provider} via <a href="https://fred.stlouisfed.org/series/${id}" target="_blank" rel="noopener">FRED · ${id}</a></small>
 <details><summary>Monthly values</summary>${rows.map(([m, v]) => '<div class="range"><span>' + month(m) + "</span><span>" + format(v) + "</span></div>").join("")}</details>`;
  }
  select.onchange = display;
  display();
  node("signals").innerHTML = shortlist
    .map(([id, name, fmt]) => {
      const rows = series[id].slice(-12);
      const [color, pct] = change(rows);
      const label =
        sources[id][0] +
        ", " +
        month(rows.at(-1)[0]) +
        ", " +
        fmt(rows.at(-1)[1]) +
        ", " +
        pct +
        " month over month";
      return `<a class="signal" aria-label="${label}" title="${label}" href="#data" data-series="${id}" style="--trend:${color}">
 <div><small>${name}</small><b>${fmt(rows.at(-1)[1])}</b><span>${pct}</span></div>
 ${graphic(rows, id, true)}</a>`;
    })
    .join("");
  node("signals").addEventListener("click", (e) => {
    const link = e.target.closest("[data-series]");
    if (link) {
      select.value = link.dataset.series;
      display();
    }
  });
}
try {
  const response = await fetch("./catalog.json", {
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error();
  draw((await response.json()).series);
} catch {
  node("outlookStats").textContent =
    "The outlook is temporarily unavailable. Open the workspace to use your own monthly records.";
  document.querySelector(".switch").hidden = true;
  node("signals").hidden = true;
  document.querySelector(".market").hidden = true;
  node("series").disabled = true;
  node("series").innerHTML = "<option>Data unavailable</option>";
  node("history").innerHTML =
    'The snapshot could not load. <a href="./#data" id="retry">Try again</a>';
  node("retry").onclick = (e) => {
    e.preventDefault();
    window.location.reload();
  };
}
