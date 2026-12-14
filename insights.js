import { sources } from "./series.js";
const pc = (v) => (Number.isFinite(v) ? v.toFixed(2) + "%" : "—");
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const month = (x) =>
  new Date(x + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const stale = (r) =>
  !r.ok || Date.now() - Date.parse(r.sourceChecked || r.attempted) >
    (r.provider === "FRED via GitHub Actions" ? 26 : 36) * 3600000;
const badge = (r) =>
  r.status === "review"
    ? '<span class="flag review">Review</span>'
    : r.status === "stable"
      ? '<span class="flag">Stable</span>'
      : '<span class="flag idle">Pending</span>';
const delta = (r) =>
  r.recent == null || r.reference == null
    ? "—"
    : (r.recent > r.reference ? "+" : "") +
      (r.recent - r.reference).toFixed(2) +
      " pp";
const name = (r) => sources[r.series][0];
const checked = (r) =>
  r.attempted
    ? new Date(r.ok && r.sourceChecked || r.attempted).toISOString().slice(0, 16).replace("T", " ") +
      " UTC"
    : "No check yet";
function profile(r) {
  if (!r.items.length)
    return "<article>Waiting for the next release check.</article>";
  const values = r.items.map((x) => Math.abs(x.forecast - x.truth));
  const max = Math.max(...values) || 1;
  const label = values
    .map(
      (v, i) =>
        '<div title="' +
        month(r.items[i].outcome) +
        " · " +
        v.toFixed(3) +
        '"><i style="height:' +
        Math.max(1, (100 * v) / max) +
        '%"></i></div>',
    )
    .join("");
  return `<div class="driftPanel"><div class="driftCopy">
  <div class="flex"><span class="tag">3-month horizon</span>${badge(r)}</div><h2>${name(r)}</h2>
  <div class="scoreChange"><strong>${pc(r.recent)}</strong><span>${delta(r)} vs prior</span></div>
  <p>Recent forecast error &nbsp;·&nbsp; Last-value baseline ${pc(r.baseline)}</p>
  <button class="inspect" data-a="select" data-id="${r.series}">Open forecast</button></div>
  <div class="driftPlot"><div class="between"><h3>Monthly absolute error</h3><span>${sources[r.series][2]}</span></div>
  <div class="errorBars" role="img" aria-label="Monthly absolute forecast errors. Values in the table below.">${label}</div>
  <div class="barCaptions"><div>Previous · ${pc(r.reference)}<small>${month(r.items[0].outcome)} – ${month(r.items[5].outcome)}</small></div><div>Recent · ${pc(r.recent)}<small>${month(r.items[6].outcome)} – ${month(r.items[11].outcome)}</small></div></div></div></div>
  <details class="driftDetails"><summary>Inspect monthly forecasts and source</summary>
  <p>${esc(r.provider)} · ${stale(r) ? "Saved release. Check source freshness." : "Verified"} · ${checked(r)} · ${r.verified} months checked</p>
  ${r.ok && /^[a-f0-9]{64}$/.test(r.digest) ? `<a class="snapshot" href="/api/releases/${r.series}/${r.digest}" download>Download source data · SHA-256 ${r.digest.slice(0, 10)}…</a>` : ""}
  <div class="scroll" tabindex="0" role="region" aria-label="Monthly errors"><table><thead><tr><th>Month</th><th>Method</th><th>Actual</th><th>Forecast</th><th>Absolute error</th></tr></thead>
  <tbody>${r.items.map((x, i) => `<tr><td>${month(x.outcome)}</td><td>${esc(x.model)}</td><td>${x.truth}</td><td>${x.forecast.toFixed(3)}</td><td>${values[i].toFixed(3)}</td></tr>`).join("")}</tbody></table></div></details>`;
}
export async function wireMonitor(host, download) {
  host.innerHTML =
    '<article role="status">Loading verified releases and forecast errors…</article>';
  try {
    const response = await fetch("/api/monitor", {
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error();
    const { signals } = await response.json();
    if (!host.isConnected) return;
    const rows = signals
      .filter((r) => Object.hasOwn(sources, r.series))
      .sort(
        (a, b) =>
          Number(b.status === "review") - Number(a.status === "review") ||
          Number(stale(b)) - Number(stale(a)) ||
          name(a).localeCompare(name(b)),
      );
    const flags = rows.filter((r) => r.status === "review"),
      issues = rows.filter(stale),
      covered = rows.filter((r) => r.items.length === 12);
    host.innerHTML = `<div class="monitorStats">
      ${[
        [covered.length + " / " + rows.length, "Series evaluated"],
        [flags.length, "Drift flags"],
        [issues.length, "Feed warnings"],
      ]
        .map(
          ([v, l]) =>
            "<div><strong>" + v + "</strong><span>" + l + "</span></div>",
        )
        .join("")}
      <button id="auditCSV">Export CSV</button></div>
      <div id="profile"></div><article class="signalTable"><div class="between"><h2>Performance by indicator</h2>
      <select aria-label="Filter monitor" id="scoreFilter"><option value="all">All indicators</option><option value="review">Drift flags</option><option value="feed">Feed warnings</option><option value="stable">Stable models</option></select></div>
      <p class="dim">Weighted absolute percentage error (WAPE) across two six-month periods. Lower is better.</p>
      <div class="scoreRow scoreHeader"><span>Indicator</span><span>Previous</span><span>Recent</span><span>Change</span><span>Drift</span><span>Feed</span></div>
      <div id="scores"></div></article>
      <article class="method"><h2>How Daymark flags drift</h2>
      <p>Daymark compares six recent outcomes with the previous six using three-month forecasts. A review requires error to rise by at least 50% and 0.20 percentage points (pp). Check revisions and seasonality before changing a model.</p>
      <p>Each backtest uses the history available before its forecast origin in the current snapshot. Revisions can change the results. A feed warning means the most recent check failed or is over 36 hours old. Last verified data stays available.</p></article>`;
    const get = (id) => host.querySelector("#" + id);
    let selected =
      covered.find((r) => r.status === "review") || covered[0] || rows[0];
    const paint = () => {
      const filter = get("scoreFilter").value;
      const list = rows.filter(
        (r) =>
          filter === "all" ||
          (filter === "feed" ? stale(r) : r.status === filter),
      );
      if (list.length && !list.includes(selected)) selected = list[0];
      get("profile").innerHTML = list.length ? profile(selected) : "";
      get("scores").innerHTML =
        list
          .map(
            (
              r,
            ) => `<button class="scoreRow" data-series="${r.series}" aria-pressed="${selected === r}">
        <span>${name(r)}<small>${r.period ? month(r.period) : "Pending"} · ${esc(r.provider || sources[r.series][3])}</small></span>
        <span data-label="Previous">${pc(r.reference)}</span><span data-label="Recent">${pc(r.recent)}</span><span data-label="Change">${delta(r)}</span>
        ${badge(r)}<span class="feedMark ${stale(r) ? "warn" : ""}" title="${checked(r)}">${stale(r) ? "Check" : "Current"}</span></button>`,
          )
          .join("") ||
        '<p class="noFlags">No indicators match this filter.</p>';
    };
    get("scores").onclick = (e) => {
      const b = e.target.closest("[data-series]");
      if (!b) return;
      selected = rows.find((r) => r.series === b.dataset.series);
      paint();
      get("profile").scrollIntoView({ block: "nearest" });
      get("profile").querySelector("button")?.focus({ preventScroll: true });
    };
    get("scoreFilter").onchange = paint;
    get("auditCSV").onclick = () =>
      download(
        "Daymark-monitor.csv",
        [
          "series,through,source_checked_utc,source_ok,drift,previous_wape,recent_wape,baseline_wape",
          ...rows.map((r) =>
            [
              r.series,
              r.period,
              r.sourceChecked || r.attempted,
              r.ok,
              r.status,
              r.reference,
              r.recent,
              r.baseline,
            ].join(","),
          ),
        ].join("\n"),
        "text/csv",
      );
    paint();
  } catch {
    host.innerHTML =
      '<article>Model monitoring requires the hosted database. <button class="chip" data-a="page" data-id="10">Retry</button></article>';
  }
}
