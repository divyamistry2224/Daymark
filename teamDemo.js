import { forecast, sources } from "./series.js";

// Only public catalog rows enter this module. All edits live in this page instance.
const stages = ["Planned", "In progress", "Closed"];
const templates = [
  ["RSFSDP", "Review weekend staffing", 1800, 1],
  ["RSGCS", "Check grocery stock levels", 4200, 0],
  ["CES4349300001", "Review warehouse capacity", 2600, 1],
  ["CES4349200001", "Plan courier coverage", 1350, 0],
  ["IPG311S", "Schedule production review", 3200, 1],
];
const number = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const month = (m) =>
  new Date(m + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
function sample([key, title, cost, owner], series) {
  const rows = series[key],
    history = rows.slice(0, -3),
    model = forecast(history, 3);
  return {
    key,
    title,
    cost,
    owner,
    estimate: model.path.at(-1),
    model: model.best.name,
    end: model.end,
    cutoff: history.at(-1)[0],
    actual: rows.at(-1)[1],
  };
}
const choose = (values, current) =>
  values
    .map(
      (v, i) =>
        `<option value="${i}" ${i === current ? "selected" : ""}>${v}</option>`,
    )
    .join("");
function start() {
  return {
    people: [
      { name: "Maya Chen", role: "Owner" },
      { name: "Eli Davis", role: "Editor" },
      { name: "Asha Patel", role: "Viewer" },
    ],
    current: 0,
    tab: "Board",
    log: [],
    review: false,
    items: [0, 1, 2, null, null],
  };
}
export function createDemo(series) {
  const samples = templates.map((t) => sample(t, series));
  let state = start();
  return function mount(root, guest) {
    const q = (s) => root.querySelector(s);
    const actor = () => state.people[state.current];
    const canEdit = () => actor().role !== "Viewer";
    const record = (message) => {
      state.log.unshift({ author: actor().name, message });
      state.log.length = Math.min(50, state.log.length);
    };
    const remaining = () =>
      samples.map((_, i) => i).filter((i) => state.items[i] === null);
    const total = () =>
      samples.reduce(
        (sum, s, i) => sum + (state.items[i] === null ? 0 : s.cost),
        0,
      );
    const result = (s, closed) => {
      const [name, , unit] = sources[s.key];
      return `<p class="dim">${name} · ${month(s.end)}</p>
 <div class="demoEst"><span>Forecast</span><strong>${number(s.estimate)} ${unit}</strong></div>
 ${closed ? `<div class="demoOutcome"><b>Reported · ${number(s.actual)} ${unit}</b><br>Absolute error · ${number(Math.abs(s.estimate - s.actual))} ${unit}</div>` : ""}
 <details><summary>Forecast details</summary><p>${s.model} used observations through ${month(s.cutoff)}. The last three months were held out. Data may include revisions.</p>
 <a target="_blank" rel="noopener" href="https://fred.stlouisfed.org/series/${s.key}">FRED · ${s.key}</a></details>`;
    };
    function card(s, i) {
      return `<div class="demoCard"><div class="between"><span class="sampleOwner">${state.people[s.owner].name}</span><b>$${number(s.cost)}</b></div>
 <h3>${s.title}</h3>${result(s, state.items[i] === 2)}
 ${canEdit() ? `<label>Action status<select data-move="${i}" aria-label="Status of ${s.title}">${choose(stages, state.items[i])}</select></label>` : ""}</div>`;
    }
    function board() {
      const available = remaining();
      return `<div class="between demoBar"><p class="dim">${canEdit() ? "Change a status to Closed to reveal the reported result." : "Read-only view. Switch to an editor to move or share actions."}</p>
 ${canEdit() && available.length && !state.review ? '<button class="primary" data-demo="review">Share sample action</button>' : ""}</div>
 ${
   canEdit() && state.review && available.length
     ? `<article class="demoReview">
 <label>Sample action<select id="demoDraft">${available.map((i) => `<option value="${i}">${samples[i].title}</option>`).join("")}</select></label>
 <div id="demoSummary" aria-live="polite"></div><div class="flex"><button class="primary" data-demo="share">Add to demo board</button><button data-demo="cancel">Cancel</button></div>
 </article>`
     : ""
 }
 <div class="demoGrid">${stages
   .map((status, j) => {
     const cards = samples
       .map((s, i) => (state.items[i] === j ? card(s, i) : ""))
       .join("");
     return `<section class="demoLane"><h3>${status}<span>${state.items.filter((x) => x === j).length}</span></h3>${cards || '<p class="dim">No actions here</p>'}</section>`;
   })
   .join("")}</div>`;
    }
    function preview() {
      const s = samples[Number(q("#demoDraft").value)];
      q("#demoSummary").innerHTML =
        `<h3>${s.title}</h3><p>${state.people[s.owner].name} · $${number(s.cost)} sample budget</p>${result(s, false)}<p class="tiny">Only this sample summary appears on the demo board.</p>`;
    }
    function members() {
      return `<article class="stack demoPeople"><h2>Sample team</h2><p class="dim">Owners manage permissions. Editors can share and update actions. Viewers can read decisions.</p>
 ${state.people
   .map(
     (
       person,
       i,
     ) => `<div class="between case"><b>${person.name}${state.current === i ? " · current view" : ""}</b>
 ${actor().role === "Owner" && i !== 0 ? `<select data-permission="${i}" aria-label="Role of ${person.name}">${choose(["Editor", "Viewer"], person.role === "Viewer" ? 1 : 0)}</select>` : `<span class="pill">${person.role}</span>`}</div>`,
   )
   .join("")}</article>`;
    }
    function activity() {
      return `<article class="stack demoPeople"><h2>Recent demo changes</h2>${state.log.map((x) => `<p class="case"><b>${x.author}</b> · ${x.message}</p>`).join("") || '<p class="dim">Move a sample action or change a role to see it recorded here.</p>'}</article>`;
    }
    function render(message = "", focus = "") {
      const closed = state.items.filter((x) => x === 2).length,
        count = state.items.filter((x) => x !== null).length;
      root.innerHTML = `<section class="demoBanner">
 <div class="between"><div><span class="tag">Interactive demo</span><h2>Harbor Market</h2></div>
 <label>View as<select id="demoAs">${choose(
   state.people.map((p) => p.name + " · " + p.role),
   state.current,
 )}</select></label></div>
 <div class="demoTotals"><strong>${count} actions</strong><strong>$${number(total())} budget</strong><strong>${closed} closed</strong></div></section>
 <div class="between demoInfo"><p>Sample people, actions and budgets. Real FRED data. Edits stay in this tab until reload.</p>
 ${guest ? '<a href="/signin-with-chatgpt" target="_top">Sign in for real teams</a>' : '<a href="/workspace?team=mine">My teams</a>'}</div>
 <div class="between"><div class="ranges">${["Board", "Members", "Activity"].map((t) => `<button data-demo="${t}" aria-pressed="${state.tab === t}">${t}</button>`).join("")}</div>
 <button class="chip" data-demo="reset">Reset demo</button></div>
 <div class="teamnotice" role="status"></div>
 ${state.tab === "Board" ? board() : state.tab === "Members" ? members() : activity()}`;
      if (q("#demoDraft")) preview();
      q(".teamnotice").textContent = message;
      if (focus) q(focus)?.focus();
    }
    root.onclick = (e) => {
      const action = e.target.closest("[data-demo]")?.dataset.demo;
      if (!action) return;
      if (["Board", "Members", "Activity"].includes(action)) {
        state.tab = action;
        state.review = false;
        return render("", `[data-demo="${action}"]`);
      }
      if (action === "reset") {
        state = start();
        return render("Sample board restored.", '[data-demo="reset"]');
      }
      if (!canEdit()) return;
      if (action === "review") {
        state.review = true;
        return render("", "#demoDraft");
      }
      if (action === "cancel") {
        state.review = false;
        return render("", '[data-demo="review"]');
      }
      if (action === "share") {
        const i = Number(q("#demoDraft").value);
        if (!remaining().includes(i)) return;
        state.items[i] = 0;
        state.review = false;
        record("Shared “" + samples[i].title + "”.");
        render("Added to Planned. No one was notified.", `[data-move="${i}"]`);
      }
    };
    root.onchange = (e) => {
      const el = e.target,
        i = Number(el.value);
      if (el.id === "demoAs" && state.people[i]) {
        state.current = i;
        state.review = false;
        return render("", "#demoAs");
      }
      if (!canEdit()) return;
      if (el.id === "demoDraft") return preview();
      if (el.hasAttribute("data-move") && stages[i]) {
        const idx = Number(el.dataset.move);
        if (state.items[idx] == null) return;
        const msg = "Moved “" + samples[idx].title + "” to " + stages[i] + ".";
        state.items[idx] = i;
        record(msg);
        render(msg, `[data-move="${idx}"]`);
      }
      if (el.hasAttribute("data-permission") && actor().role === "Owner") {
        const idx = Number(el.dataset.permission),
          role = ["Editor", "Viewer"][i];
        if (!idx || !state.people[idx] || !role) return;
        const msg = "Changed " + state.people[idx].name + " to " + role + ".";
        state.people[idx].role = role;
        record(msg);
        render(msg, `[data-permission="${idx}"]`);
      }
    };
    render();
  };
}
