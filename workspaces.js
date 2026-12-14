import { onDevice } from "./smol.js";
import { demandAnswer } from "./capacity.js";
import { deviceTools, validateTools } from "./routing.js";
import { answer } from "./advisor.js";
import { forecast, officialLink } from "./series.js";
export const industries = {
  retail: {
    name: "Retail",
    task: "Inventory coverage",
    ids: ["RSAFS", "RSGCS", "RSFSDP"],
    advice:
      "Compare the reorder quantity with supplier lead times and current stock.",
    fields: [
      "Expected sales (units)",
      "Stock on hand",
      "Cost per unit ($)",
      "Safety stock (%)",
    ],
    defaults: [12000, 10400, 14, 10],
    unit: "units to order",
    cost: "Purchase cost",
    formula:
      "Round up expected sales plus safety stock, then subtract stock on hand.",
  },
  healthcare: {
    name: "Healthcare",
    task: "Shift coverage",
    ids: ["CES6562200001", "CES6562000001", "PAYEMS"],
    advice:
      "Check the roster and local staffing policies before assigning shifts.",
    fields: [
      "Required staff hours",
      "Scheduled hours",
      "Hours per shift",
      "Cost per shift ($)",
    ],
    defaults: [3200, 3050, 8, 320],
    unit: "additional shifts",
    cost: "Coverage cost",
    formula:
      "Divide uncovered hours by shift length and round up. Use aggregate staffing data only.",
  },
  logistics: {
    name: "Logistics",
    task: "Dispatch capacity",
    ids: ["CES4349300001", "CES4349200001", "USGOOD"],
    advice:
      "Confirm route capacity and carrier quotes before booking extra loads.",
    fields: [
      "Forecast parcels",
      "In-house capacity",
      "Parcels per load",
      "Cost per load ($)",
    ],
    defaults: [24000, 20500, 600, 450],
    unit: "extra loads",
    cost: "Carrier cost",
    formula:
      "Divide parcels above available capacity by parcels per load and round up.",
  },
  manufacturing: {
    name: "Manufacturing",
    task: "Production capacity",
    ids: ["INDPRO", "IPG311S", "IPG2211A2N"],
    advice:
      "Check machine availability and expected scrap against plant records.",
    fields: [
      "Planned good units",
      "Available machine hours",
      "Units per hour",
      "Yield (%)",
      "Extra hour cost ($)",
    ],
    defaults: [42000, 450, 90, 96, 110],
    unit: "extra machine hours",
    cost: "Extra run cost",
    formula:
      "Divide planned output by hourly throughput adjusted for yield, subtract available hours and round up.",
  },
  finance: {
    name: "Finance",
    task: "Borrowing costs",
    ids: ["FEDFUNDS", "GS10", "PAYEMS"],
    advice:
      "Review the contracted rate, spread and reset date before revising your budget.",
    fields: [
      "Floating balance ($)",
      "Reference rate (%)",
      "Spread (basis points)",
      "Rate shock (basis points)",
    ],
    defaults: [1000000, 0, 150, 50],
    unit: "stressed annual rate",
    cost: "Annual interest",
    formula:
      "Simple annual interest on a constant balance. The starting rate uses the latest federal funds observation. The spread and shock are illustrative.",
  },
};
const fmt = (v) => v.toLocaleString("en-US", { maximumFractionDigits: 3 });
const money = (v) =>
  v.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const date = (m) =>
  new Date(m + "-01T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
export function calculate(id, values) {
  const [a, b, c, d, e] = values;
  if (
    !Object.hasOwn(industries, id) ||
    values.length !== industries[id].fields.length ||
    !values.every(
      (v, i) =>
        Number.isFinite(v) &&
        Math.abs(v) <= 1e12 &&
        (v >= 0 || (id === "finance" && i === 3)),
    )
  )
    throw Error("Check the values in each field.");
  let amount, cost;
  if (id === "finance") {
    if (b > 100 || c > 10000 || Math.abs(d) > 10000 || b + (c + d) / 100 < 0)
      throw Error(
        "Use a nonnegative resulting rate and a shock within 10,000 basis points.",
      );
    amount = b + (c + d) / 100;
    cost = (a * amount) / 100;
  } else if (id === "retail") {
    if (d > 100) throw Error("Enter a safety stock percentage from 0 to 100.");
    amount = Math.max(0, Math.ceil((a * (100 + d)) / 100 - b));
    cost = amount * c;
  } else {
    if (c <= 0)
      throw Error("Enter a positive capacity per shift, load or hour.");
    if (id === "manufacturing") {
      if (d <= 0 || d > 100)
        throw Error("Yield must be above 0 and at most 100%.");
      amount = Math.max(0, Math.ceil((a * 100) / (c * d) - b));
      cost = amount * e;
    } else {
      amount = Math.max(0, Math.ceil((a - b) / c));
      cost = amount * d;
    }
  }
  if (cost > 1e14 || !Number.isFinite(amount) || amount > 1e14)
    throw Error("Use smaller inputs for this calculation.");
  return { amount, cost };
}
const actions = (page, title) =>
  `<button class="chip" data-a="page" data-id="${page}">${title}</button>`;
export function toolsUI(initial) {
  const smol = onDevice();
  let industry = Object.hasOwn(industries, initial) ? initial : "retail";
  const drafts = {},
    history = new Map();
  const current = () => industries[industry];
  const pick = (id) => {
    if (Object.hasOwn(industries, id)) industry = id;
    return current().ids[0];
  };
  function panel(metrics, key, spark) {
    const d = current(),
      list = d.ids.map((id) => metrics.find((m) => m.id === id));
    const defaults = d.defaults.slice();
    if (industry === "finance") defaults[1] = list[0].rows.at(-1)[1];
    const draft = (drafts[industry] ??= {
      values: defaults.slice(),
      defaults,
      comparison: null,
    });
    return `<div class="industryTabs" role="group" aria-label="Industry">${Object.entries(
      industries,
    )
      .map(
        ([id, item]) =>
          `<button data-industry="${id}" aria-pressed="${id === industry}">${item.name}</button>`,
      )
      .join("")}</div>
 <div class="industrySignals">${list
   .map((m) => {
     const [period, n] = m.rows.at(-1),
       f = forecast(m.rows, 3);
     return `<button data-signal="${m.id}" aria-pressed="${m.id === key}"><span>${esc(m.name)}</span><div class="between"><b>${fmt(n)}</b>${spark(m)}</div><small>${date(period)} · ${m.unit}</small><small>${date(f.end)} forecast · ${fmt(f.path.at(-1))}</small><small class="origin ${m.live && !m.problem ? "" : "saved"}">${m.problem ? "Saved copy · check failed" : m.live ? esc(m.via || "FRED") + " checked" : "Snapshot"} · ${esc(m.checked.slice(0, 10))}</small></button>`;
   })
   .join("")}</div>
 <div class="between contextRow"><p class="dim">US indicators · select a series to explore it</p><div class="flex">${actions(9, "Ask assistant")}${actions(1, "Forecast lab")}</div></div>
 <div class="split workCalc"><article><div class="between"><h2>${d.task}</h2><button class="chip" id="resetInputs">Reset examples</button></div>
 <p class="dim spacing">${industry === "finance" ? "Edit the balance and rates to test a borrowing scenario." : "Replace the examples with your operating figures. National indicators are context only."}</p>
 <form class="form" id="industryForm">${d.fields.map((label, i) => `<label>${label}<input type="number" step="any" name="f${i}" required min="${industry === "finance" && i === 3 ? -10000 : 0}" max="1000000000000" value="${draft.values[i]}"></label>`).join("")}
 <div class="flex span"><button class="primary" id="comparePlan">Set comparison</button><button type="button" id="clearComparison" hidden>Clear comparison</button></div></form>
 <p class="tiny">${d.formula} Figures stay in this tab until reload.</p></article>
 <article class="ink calcResult"><span class="tag">Planning estimate</span><div id="calculated" aria-live="polite"></div><p class="dim">${d.advice}</p><button id="industryExport">Download brief</button></article></div>`;
  }
  function wirePanel(select, download) {
    const form = document.getElementById("industryForm"),
      draft = drafts[industry],
      d = current();
    document
      .querySelectorAll("[data-industry]")
      .forEach((b) => (b.onclick = () => select(pick(b.dataset.industry))));
    document
      .querySelectorAll("[data-signal]")
      .forEach((b) => (b.onclick = () => select(b.dataset.signal)));
    const out = document.getElementById("calculated"),
      save = document.getElementById("industryExport"),
      reset = document.getElementById("clearComparison");
    const inputs = [...form.querySelectorAll("input")];
    function update() {
      save.disabled = true;
      reset.hidden = !draft.comparison;
      try {
        const v = inputs.map((el) => el.valueAsNumber);
        const r = calculate(industry, v);
        draft.values = v;
        const before = draft.comparison;
        const info = before
          ? `Compared with ${money(before.cost)} · ${money(r.cost - before.cost)} change`
          : industry === "finance"
            ? `Annual change from unshocked rate · ${money((v[0] * v[3]) / 10000)}`
            : "Set a comparison, then change a field to see the cost difference.";
        out.innerHTML = `<div class="big">${fmt(r.amount)}${industry === "finance" ? "%" : ""}</div><p>${d.unit}</p><hr><p>${d.cost}</p><h2>${money(r.cost)}</h2><p class="spacing">${info}</p>`;
        save.disabled = false;
        save.onclick = () =>
          download(
            "Daymark-" + industry + "-plan.txt",
            [
              "Daymark · " + d.name + " / " + d.task,
              "Illustrative scenario · " +
                new Date().toISOString().slice(0, 10),
              ...d.fields.map((l, i) => l + " · " + v[i]),
              fmt(r.amount) + (industry === "finance" ? "% " : " ") + d.unit,
              d.cost + " · " + money(r.cost),
              before || industry === "finance" ? info : "",
              ...(before
                ? d.fields.map(
                    (l, i) => "Comparison " + l + " · " + before.values[i],
                  )
                : []),
              d.formula,
              d.advice,
            ].join("\n"),
          );
        return r;
      } catch (e) {
        out.textContent = e.message;
      }
    }
    form.oninput = update;
    form.onsubmit = (e) => {
      e.preventDefault();
      const r = update();
      if (r) {
        draft.comparison = { ...r, values: [...draft.values] };
        update();
      }
    };
    reset.onclick = () => {
      draft.comparison = null;
      update();
    };
    document.getElementById("resetInputs").onclick = () => {
      inputs.forEach((el, i) => (el.value = draft.defaults[i]));
      draft.comparison = null;
      update();
    };
    update();
  }
  function assistant(m, f) {
    return `<div class="split askLayout"><article class="askMain">
 <div class="between"><h2>Planning conversation</h2><button class="chip" id="clearChat">Clear chat</button></div>
 <div class="engine"><label for="engine">Answer mode</label><select id="engine"><option value="local">Local calculations</option><option value="device" hidden disabled>Browser AI</option><option value="cloud" hidden disabled>Hosted LLM</option><option value="smol" disabled hidden>SmolLM2 · on device</option></select>
 <div class="smolPanel"><div class="smolCopy"><strong>SmolLM2</strong> <span>On device</span><p id="smolState" role="status">Optional model from Hugging Face. Questions stay on this device.</p></div>
 <button type="button" id="getSmol">Download · 105 MB</button><button type="button" class="chip" hidden id="removeSmol">Remove model</button>
 <progress id="smolProgress" hidden max="100" aria-label="Model download"></progress></div></div>
 <div id="thread" role="log" aria-live="polite"></div>
 <div class="flex askPrompts">${["Forecast and check accuracy", "Forecast 3 months ahead", "Will we hit our target?", "How accurate was it?", m.unit === "%" ? "What if rates rise 50 bps?" : "What if demand falls 5%?", "Which model won?", "What should we do?", "When is NYC taxi demand highest?"].map((t) => `<button class="chip" data-ask>${t}</button>`).join("")}</div>
 <form id="askForm"><input id="question" aria-label="Ask about the selected metric" maxlength="300" required autocomplete="off" placeholder="Ask about this metric…"><button class="primary">Ask</button></form>
 <div><p id="askStatus" role="status"></p><p id="engineNote" class="dim">Questions stay in this tab. Nine read-only tools cover your selected metric and the NYC taxi replay.</p><a hidden id="chatSignIn" href="/signin-with-chatgpt?return_to=%2Fworkspace%3Fassistant%3D1" target="_top">Sign in for hosted tools</a></div></article>
 <div class="stack"><article class="ink askContext"><span class="tag">Selected metric</span><h2>${esc(m.name)}</h2><div><div class="big">${fmt(f.last)}</div>${esc(m.unit)} · ${date(m.rows.at(-1)[0])}</div><p class="dim">Target ${f.dir === "above" ? "≥" : "≤"} ${fmt(f.target)} · ${f.h} months by default</p><p id="chatPeriod" class="dim"></p><button data-a="rule">Edit target</button></article>
 <article class="stack"><h2>Evidence</h2><p class="dim">${m.provider ? `<a href="${esc(officialLink(m.id, m.via))}" target="_blank" rel="noopener">${esc(m.via || m.provider)} · ${m.id}</a>` : "Local CSV · private"}<br>${m.rows.length} monthly values · ${esc(m.checked.slice(0, 10))}</p>
 <div class="flex">${actions(1, "Forecast lab")}${actions(8, "Industries")}</div></article></div></div>`;
  }
  function wireAssistant(m, rule) {
    const thread = document.getElementById("thread"),
      input = document.getElementById("question");
    const id = JSON.stringify([m.id, m.checked, rule.target, rule.dir, rule.h]);
    if (!history.has(id)) history.set(id, []);
    const session = history.get(id);
    const draw = () => {
      thread.innerHTML = session.length
        ? session
            .map(
              ({ q, a, mode, results }) =>
                `<p class="askUser">${esc(q)}</p><div class="askReply"><span class="tag">${a.intent === "taxi" ? "NYC yellow taxis · 14 days" : esc(a.intent === "unknown" ? "Try another question" : a.intent) + " · " + esc(m.name) + " · " + a.h + "M"}</span><small>${esc(mode)} · ${results.map((r) => (r.intent === "taxi" ? "Demand lab" : esc(r.intent) + " (" + r.h + "M)")).join(" + ")}</small>${results.map((r) => "<p>" + esc(r.text) + "</p>").join("")}${a.intent === "unknown" ? "" : actions(a.page, a.page === 11 ? "Demand lab" : ["Overview", "Forecast lab", "Scenarios", "", "Data studio", "", "Optimizer"][a.page])}</div>`,
            )
            .join("")
        : `<div class="introChat"><span aria-hidden="true">✦</span><h2>What would you like to check?</h2><p>Ask about ${esc(m.name)}. Try a target check, compare model errors, or test a change.</p></div>`;
      const horizon = session.at(-1)?.a.h || rule.h;
      document.getElementById("chatPeriod").textContent =
        "Chat horizon · " + horizon + (horizon === 1 ? " month" : " months");
      thread.scrollTop = thread.scrollHeight;
    };
    const engine = document.getElementById("engine"),
      status = document.getElementById("askStatus"),
      note = document.getElementById("engineNote");
    const signin = document.getElementById("chatSignIn");
    const localNote = note.textContent;
    const api = globalThis.LanguageModel;
    const device = engine.options[1],
      cloud = engine.options[2];
    const unavailable = () => {
      device.textContent = "On-device LLM · unavailable";
    };
    if (api?.availability)
      api
        .availability()
        .then((state) => {
          device.disabled = ![
            "available",
            "downloadable",
            "downloading",
          ].includes(state);
          device.hidden = device.disabled;
          device.textContent = device.disabled
            ? "On-device LLM · unavailable"
            : state === "available"
              ? "Browser AI"
              : "Browser AI · download";
        })
        .catch(unavailable);
    else unavailable();
    fetch("/api/assistant")
      .then((r) => r.json())
      .then((config) => {
        cloud.hidden = !config.enabled;
        cloud.disabled = !(config.enabled && config.signedIn);
        signin.hidden = !(config.enabled && !config.signedIn);
        cloud.textContent = !config.enabled
          ? "Hosted LLM · not configured"
          : config.signedIn
            ? "Hosted LLM"
            : "Hosted LLM · sign in";
      })
      .catch(() => (cloud.textContent = "Hosted LLM · unavailable"));
    engine.onchange = () => {
      status.textContent = "";
      note.textContent =
        engine.value === "local"
          ? localNote
          : engine.value === "smol"
            ? "SmolLM2 and local rules select read-only tools. Daymark calculates the figures. No API key or usage fee."
            : engine.value === "device"
              ? "Your browser may download a language model. It selects tools on this device. Calculations stay local."
              : "OpenAI receives your question, previous tool name and horizon. Keep sensitive details out of your question. Metric values and plan records stay here.";
    };
    smol.bind(engine);
    let active;
    const lock = (busy) => {
      for (const b of document.querySelectorAll(
        "[data-ask],#askForm button,#engine,#question,#getSmol,#removeSmol",
      ))
        b.disabled = busy;
    };
    const ask = async (q) => {
      if (!q.trim() || active) return;
      const previous = session.at(-1)?.a;
      const sector = Object.values(industries).find((d) =>
        d.ids.includes(m.id),
      );
      const payload = {
        question: q,
        previous: previous?.intent || "unknown",
        horizon: previous?.h || rule.h,
      };
      const controller = new AbortController();
      active = controller;
      const mode = engine.value;
      const timer = setTimeout(
        () => controller.abort(),
        ["device", "smol"].includes(mode) ? 120000 : 18000,
      );
      const context = {
        h: payload.horizon,
        intent: previous?.intent,
        advice: sector?.advice,
      };
      let fallbackReason = "LLM unavailable.";
      let label = "Local",
        calls;
      status.textContent = "";
      try {
        if (mode !== "local") {
          lock(true);
          status.textContent = "Choosing planning tools…";
          if (mode === "smol") {
            status.textContent = "SmolLM2 is choosing tools on this device…";
            calls = await smol.infer(payload, controller.signal);
            label = "SmolLM2 + local rules";
          } else if (mode === "cloud") {
            const r = await fetch("/api/assistant", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
              signal: controller.signal,
            });
            if (!r.ok) {
              fallbackReason =
                {
                  403: "Sign-in required.",
                  429: "Hosted usage limit reached.",
                  503: "Hosted model unavailable.",
                }[r.status] || "LLM unavailable.";
              throw Error();
            }
            calls = validateTools((await r.json()).calls);
            label = "Hosted LLM";
          } else {
            calls = await deviceTools(api, payload, controller.signal);
            label = "On-device LLM";
          }
          status.textContent = "";
        } else if (/^forecast and check accuracy$/i.test(q.trim()))
          calls = ["forecast", "accuracy"].map((name) => ({
            name,
            horizon: payload.horizon,
          }));
      } catch {
        if (active === controller)
          status.textContent =
            fallbackReason + " Used local calculations for this question.";
      } finally {
        clearTimeout(timer);
      }
      if (active !== controller || !thread.isConnected) return;
      const asksTaxi =
        calls?.[0]?.name === "taxi" ||
        (!calls &&
          /\b(taxis?|tlc|yellow cab|demand lab)\b/i.test(q) &&
          !/\b(send|execute|save|delete|publish|trade|buy)\b/i.test(q));
      let taxi;
      if (asksTaxi) {
        lock(true);
        const text = await demandAnswer().catch(
          () =>
            "The public demand release is unavailable. Retry in Demand lab.",
        );
        if (active !== controller || !thread.isConnected) return;
        taxi = { intent: "taxi", page: 11, h: payload.horizon, text };
      }
      lock(false);
      active = null;
      const results = taxi
        ? [taxi]
        : calls
          ? calls.map((c) =>
              answer(q, m, rule, { ...context, h: c.horizon, tool: c.name }),
            )
          : [answer(q, m, rule, context)];
      session.push({ q, a: results.at(-1), mode: label, results });
      if (session.length > 16) session.shift();
      input.value = "";
      draw();
    };
    document
      .querySelectorAll("[data-ask]")
      .forEach((b) => (b.onclick = () => ask(b.textContent)));
    document.getElementById("askForm").onsubmit = (e) => {
      e.preventDefault();
      ask(input.value);
    };
    document.getElementById("clearChat").onclick = () => {
      active?.abort();
      active = null;
      lock(false);
      status.textContent = "";
      input.value = "";
      history.clear();
      session.length = 0;
      history.set(id, session);
      draw();
      input.focus();
    };
    draw();
  }
  return { current, pick, panel, wirePanel, assistant, wireAssistant };
}
