// The public release has shift totals and evaluation results only.
const number = (n) => Math.round(n).toLocaleString("en-US");
const pct = (n) => n.toFixed(2) + "%";
const dayLabel = (iso, year = false) =>
  new Date(iso + "T12:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: year ? "numeric" : undefined,
    timeZone: "UTC",
  });
const hours = ["00–06", "06–12", "12–18", "18–24"];
const esc = (str) =>
  String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function planDemand(report, model, shift, capacity, volume) {
  if (
    !Number.isInteger(model) ||
    model < 0 ||
    model > 2 ||
    !Number.isInteger(shift) ||
    shift < 0 ||
    shift > 3 ||
    !(capacity > 0 && capacity <= 1000000) ||
    !Number.isInteger(capacity) ||
    !(volume >= 50 && volume <= 150)
  )
    throw Error("Invalid planning inputs");
  return report.forecast
    .filter((p) => p[1] === shift)
    .map((p) => {
      const trips = Math.round((p[model + 2] * volume) / 100);
      return { day: p[0], trips, units: Math.ceil(trips / capacity) };
    });
}
function peakPlan(plan) {
  return plan.reduce((a, b) => (a.trips >= b.trips ? a : b));
}
export async function demandAnswer() {
  const r = await fetch("/api/demand");
  if (!r.ok) throw Error("Demand lab unavailable");
  const d = await r.json();
  const peak = d.forecast.reduce((a, b) =>
    a[d.selected + 2] >= b[d.selected + 2] ? a : b,
  );
  return (
    "NYC yellow taxi replay through " +
    dayLabel(d.through, true) +
    ". The " +
    d.methods[d.selected].toLowerCase() +
    " projects the busiest shift on " +
    dayLabel(peak[0], true) +
    " (" +
    hours[peak[1]] +
    " New York time), with " +
    number(peak[d.selected + 2]) +
    " pickups. In the separate 56-day backtest, LightGBM had " +
    pct(d.audit.wape[2]) +
    " error versus " +
    pct(d.audit.wape[1]) +
    " for the four-week mean. Check all shifts and assumptions in Demand lab."
  );
}
function barChart(plan) {
  const peak = peakPlan(plan);
  return plan
    .map(
      (p) =>
        `<div class="dayBar ${peak.day === p.day ? "peak" : ""}" aria-label="${dayLabel(p.day)}, ${number(p.trips)} pickups, ${number(p.units)} vehicles" tabindex="0" role="img"><div><i style="height:${Math.max(1, (100 * p.trips) / peak.trips)}%"></i></div><span>${Number(p.day.slice(-2))}</span><small>${dayLabel(p.day)} · ${number(p.trips)} pickups</small></div>`,
    )
    .join("");
}
function evidence(d) {
  const b = d.validation.wape[0] < d.validation.wape[1] ? 0 : 1;
  const wins = d.validation.folds.filter((row) => row[2] < row[b]).length;
  return `<article class="runCard">
  <div class="between"><h2>Model comparison</h2><span class="pill">${d.audit.rows.length} held-out shifts</span></div>
  <p>Weighted absolute percentage error across all shifts. Lower is better.</p>
  <div class="runScores">
  <div><b>Method</b><b>Validation</b><b>Final test</b></div>
  ${d.methods.map((label, i) => `<div><span>${esc(label)}${i === d.selected ? "<small>Default</small>" : ""}</span><span>${pct(d.validation.wape[i])}</span><strong>${pct(d.audit.wape[i])}</strong></div>`).join("")}</div>
  <p>LightGBM beat the stronger baseline in ${wins} of 6 validation periods. The release rule requires 4 wins and at least 2% lower overall validation error. The final test is separate.</p>
  <details><summary>View all ten evaluation periods</summary>
  ${[d.validation, d.audit].map((item, i) => `<h3>${i ? "Final test" : "Validation"} · ${dayLabel(item.start)} – ${dayLabel(item.end, true)}</h3><div class="runScores"><div><b>14 days</b><b>Weekly</b><b>4-week</b><b>LightGBM</b></div>${item.folds.map((row, j) => `<div><span>${dayLabel(new Date(Date.parse(item.start) + 14 * j * 86400000).toISOString().slice(0, 10))}</span>${row.map((x) => "<span>" + pct(x) + "</span>").join("")}</div>`).join("")}</div>`).join("")}</details>
  <button class="chip" id="auditShifts">Download backtest</button></article>
  <article class="runCard"><div class="between"><h2>Release history</h2><span class="pill">MLflow v${esc(d.tracking.version)}</span></div>
  <p>NYC Taxi &amp; Limousine Commission · Yellow taxi records</p>
  <dl class="runFacts"><dt>Reporting window</dt><dd>${dayLabel(d.from, true)} – ${dayLabel(d.through, true)}</dd>
  <dt>Raw records</dt><dd>${number(d.stats.rows)}</dd><dt>Outside source month</dt><dd>${number(d.stats.outside)}</dd><dt>Missing timestamp</dt><dd>${number(d.stats.missing)}</dd>
  <dt>Accepted pickups</dt><dd>${number(d.stats.accepted)}</dd><dt>Training examples</dt><dd>${number(d.trainingRows)}</dd>
  <dt>LightGBM ${esc(d.tracking.lightgbm)}</dt><dd>${d.rounds} trees · ${d.features.length} features</dd>
  <dt>Run ID</dt><dd><code>${esc(d.tracking.run.slice(0, 12))}</code></dd>
  </dl>
  <details><summary>Review the data and model</summary>
  <p>DuckDB groups each in-month pickup by New York time in six-hour blocks. Pickup counts measure recorded trips. Trips can cross blocks. Vehicle productivity is an editable assumption.</p>
  <p>The model uses calendar features and past demand. At each forecast date the training data ends before the period being predicted. The model is refit every 14 days in the replay.</p>
  <p>Dataset SHA-256</p><code>${esc(d.datasetHash)}</code>
  <p><a href="https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page" target="_blank" rel="noopener">TLC trip record data</a></p></details>
  <button class="chip" id="releaseFile">Download release data</button></article>`;
}
export async function wireCapacity(root, download) {
  root.innerHTML = "<article>Loading demand forecasts…</article>";
  try {
    const response = await fetch("/api/demand", {
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error();
    const d = await response.json();
    if (!root.isConnected) return;
    root.innerHTML = `<div class="tripIntro">
  <div><span>NYC TLC · Historical data</span><h2>${number(d.stats.rows)} trip records</h2><p>${d.sources.length} monthly files · ${number(d.days)} days · ${(d.stats.bytes / 1e9).toFixed(2)} GB processed</p></div>
  <div><span>Forecast window</span><h2>${dayLabel(d.future[0])} – ${dayLabel(d.future.at(-1), true)}</h2><p>Based on releases through ${dayLabel(d.through, true)}</p></div>
  </div>
  <div class="capacityGrid"><article class="demandChart">
  <div class="between"><h2>Projected pickups</h2><select id="shiftChoice" aria-label="Shift in New York time">${d.shifts.map((s, i) => `<option value="${i}" ${i === 3 ? "selected" : ""}>${esc(s)} · ${hours[i]}</option>`).join("")}</select></div>
  <div class="shiftSummary" aria-live="polite"></div>
  <div class="dayBars"></div>
  <div class="between"><span class="dim">Day of month · New York time</span><button class="chip" id="exportShift">Export plan</button></div>
  <details><summary>Daily staffing estimates</summary><div class="dayList"></div></details>
  </article>
  <article class="shiftInputs"><h2>Capacity assumptions</h2>
  <label>Forecast method<select id="methodChoice">${d.methods.map((x, i) => `<option value="${i}" ${i === d.selected ? "selected" : ""}>${esc(x)}${i === d.selected ? " · default" : ""}</option>`).join("")}</select></label>
  <label>Trips per vehicle per shift<input type="number" id="perVehicle" value="12" required min="1" max="1000000" step="1"></label>
  <label>Demand adjustment <output id="changeLabel">0%</output><input type="range" id="demandChange" min="-50" max="50" value="0" step="1"></label>
  <p class="dim">Vehicles needed equals adjusted pickups divided by trips per vehicle, rounded up. The starting value is illustrative.</p>
  <button class="chip" id="resetDemand">Reset assumptions</button></article></div>
  <div class="evidenceGrid">${evidence(d)}</div>`;
    const el = (selector) => root.querySelector(selector);
    const model = el("#methodChoice"),
      shift = el("#shiftChoice"),
      productivity = el("#perVehicle"),
      change = el("#demandChange");
    const draw = () => {
      el("#changeLabel").textContent =
        (+change.value > 0 ? "+" : "") + change.value + "%";
      el("#exportShift").disabled = !productivity.validity.valid;
      if (!productivity.validity.valid) {
        el(".shiftSummary").textContent =
          "Enter a positive whole number of trips per vehicle, up to 1,000,000.";
        el(".dayBars").replaceChildren();
        el(".dayList").replaceChildren();
        return;
      }
      const plan = planDemand(
        d,
        +model.value,
        +shift.value,
        +productivity.value,
        100 + Number(change.value),
      );
      const peak = peakPlan(plan);
      el(".shiftSummary").innerHTML =
        `<div><span>14-day pickups</span><strong>${number(plan.reduce((s, x) => s + x.trips, 0))}</strong></div><div><span>Busiest shift</span><strong>${dayLabel(peak.day)}</strong></div><div><span>Peak vehicles</span><strong>${number(peak.units)}</strong></div>`;
      el(".dayBars").innerHTML = barChart(plan);
      el(".dayList").innerHTML =
        "<div><b>Date</b><b>Pickups</b><b>Vehicles</b></div>" +
        plan
          .map(
            (p) =>
              `<div><span>${dayLabel(p.day)}</span><span>${number(p.trips)}</span><span>${number(p.units)}</span></div>`,
          )
          .join("");
      el("#exportShift").onclick = () =>
        download(
          "Daymark-shift-plan.csv",
          [
            "date,shift,method,trips_per_vehicle,adjustment_percent,pickups,vehicles",
            ...plan.map((x) =>
              [
                x.day,
                d.shifts[+shift.value],
                d.methods[+model.value],
                productivity.value,
                change.value,
                x.trips,
                x.units,
              ].join(","),
            ),
          ].join("\n"),
          "text/csv",
        );
    };
    for (const input of [model, shift, productivity, change])
      input.oninput = draw;
    el("#resetDemand").onclick = () => {
      model.value = d.selected;
      shift.value = 3;
      productivity.value = 12;
      change.value = 0;
      draw();
    };
    el("#auditShifts").onclick = () =>
      download(
        "Daymark-demand-test.csv",
        [
          "date,shift_id,observed,last_week,four_week_mean,lightgbm",
          ...d.audit.rows.map((row) => row.join(",")),
        ].join("\n"),
        "text/csv",
      );
    el("#releaseFile").onclick = () =>
      download(
        "Daymark-demand-release.json",
        JSON.stringify(d, null, 2),
        "application/json",
      );
    draw();
  } catch {
    root.innerHTML =
      '<article>Unable to verify this release. <button class="chip" data-a="page" data-id="11">Retry</button></article>';
  }
}
