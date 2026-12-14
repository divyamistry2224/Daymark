import { sources } from "./series.js";
const get = (id) => document.getElementById(id);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const display = (v) => v.toLocaleString("en-US", { maximumFractionDigits: 3 });
const control = (a, label, id = "", style = "chip") =>
  '<button type="button" data-team="' +
  a +
  '" data-id="' +
  esc(id) +
  '" class="' +
  style +
  '">' +
  label +
  "</button>";
async function rpc(body = null, id = "") {
  const r = await fetch(
    "/api/teams" + (id ? "?id=" + encodeURIComponent(id) : ""),
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15000),
        }
      : { cache: "no-store", signal: AbortSignal.timeout(8000) },
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "Request failed.");
  return v;
}
export async function account() {
  try {
    return (await rpc()).scope || "device";
  } catch {
    return "guest";
  }
}
let active = "",
  currentTab = "Board";
const options = (values, selected) =>
  values
    .map(
      (x) =>
        "<option " +
        (x === selected ? "selected" : "") +
        ">" +
        esc(x) +
        "</option>",
    )
    .join("");
function enroll() {
  return '<div class="pair"><article><h2>Create a team</h2><form class="form" data-op="create"><label class="span">Team name<input name="name" maxlength="60" required placeholder="North region"></label><label class="span">Your display name<input name="alias" maxlength="40" required></label><button class="primary span">Create workspace</button></form></article><article><h2>Join a team</h2><form class="form" data-op="join"><label class="span">Invite code<input name="code" required autocomplete="off"></label><label class="span">Your display name<input name="alias" maxlength="40" required></label><button class="span">Join workspace</button></form></article></div>';
}
function board(t, state) {
  const edit = t.me.role !== "viewer";
  return (
    '<div class="split"><article class="stack"><div class="between"><h2>Shared decisions</h2>' +
    control("reload", "Refresh") +
    "</div>" +
    (t.items
      .map((d) => {
        const s = d.snapshot;
        return (
          '<div class="case"><div class="between"><h3>' +
          esc(s.title) +
          '</h3><span class="pill">' +
          esc(d.status) +
          "</span></div><p>" +
          esc(s.metric) +
          " · " +
          esc(s.end) +
          '</p><p class="dim">Goal ' +
          (s.dir === "above" ? "≥" : "≤") +
          " " +
          display(s.target) +
          " · Planned " +
          display(s.expected) +
          " " +
          esc(s.unit) +
          " · $" +
          display(s.cost) +
          '</p><div class="flex">' +
          (edit
            ? '<select aria-label="Status" data-stage="' +
              d.id +
              '">' +
              options(["Planned", "In progress", "Closed"], d.status) +
              "</select>"
            : "") +
          (t.me.role === "owner" ? control("delete", "Remove", d.id) : "") +
          "</div></div>"
        );
      })
      .join("") ||
      '<div class="note">No shared decisions yet. A team editor can publish a summary here.</div>') +
    '</article><article class="stack"><h2>Share an action</h2><p class="dim">Your CSV, action history and notes stay private. Shared summaries have their own status.</p>' +
    (edit
      ? state.jobs.length
        ? '<form class="stack" data-op="share"><select aria-label="Choose private action" name="job">' +
          state.jobs
            .map(
              (j, i) =>
                '<option value="' + i + '">' + esc(j.name) + "</option>",
            )
            .join("") +
          '</select><button class="primary">Review summary</button></form>'
        : '<button data-a="page" data-id="3">Open Action board</button>'
      : '<p class="note">Viewer access. Ask the owner for editing rights.</p>') +
    "</article></div>"
  );
}
function people(t) {
  const owner = t.me.role === "owner";
  return (
    '<div class="split"><article class="stack"><h2>Members · ' +
    t.members.length +
    " of " +
    t.capacity +
    "</h2>" +
    t.members
      .map(
        (m) =>
          '<div class="between case"><b>' +
          esc(m.alias) +
          (m.id === t.me.id ? " · you" : "") +
          "</b>" +
          (owner && m.role !== "owner"
            ? '<div class="flex"><select data-role="' +
              m.id +
              '" aria-label="Role">' +
              options(["editor", "viewer"], m.role) +
              "</select>" +
              control("remove", "Remove", m.id) +
              "</div>"
            : '<span class="pill">' + esc(m.role) + "</span>") +
          "</div>",
      )
      .join("") +
    '</article><article class="stack"><h2>Permissions</h2><p class="dim">Viewers can read this board and submit feedback. Editors can also publish actions and change statuses. Owners manage access and billing.</p>' +
    (owner
      ? '<form class="form" data-op="invite"><label class="span">New member<select name="role"><option>viewer</option><option>editor</option></select></label><button class="primary span">Generate invite code</button></form><p class="tiny">Single use · 24 hours. Replaces any unused code for this role. Recipients need access to this site first. No email is sent.</p>' +
        control("revoke", "Revoke open codes")
      : "") +
    "</article></div>"
  );
}
function pilot(t) {
  const owner = t.me.role === "owner",
    mine = t.responses.find((x) => x.member === t.me.id);
  const other = t.responses.filter((x) => x.member !== t.me.id);
  return (
    '<div class="pair"><article class="stack"><h2>Try the planning workflow</h2><p>Pick a metric, set a target and use Optimizer to find a mix under budget. Save the scenario, create an action and explain your choice.</p><p class="dim">Report your own experience. The team owner sees your display name and response. Skip sensitive details. One editable response per member.</p><form data-op="feedback" class="form"><label>Task outcome<select name="result" required><option value="">Choose</option>' +
    options(["Completed", "Needed help", "Blocked"], mine?.result) +
    '</select></label><label>Usefulness · 1 low, 5 high<select required name="score"><option value="">Rate</option>' +
    options([1, 2, 3, 4, 5], mine?.score) +
    '</select></label><label class="span">What worked or got in the way?<textarea required name="message" maxlength="600">' +
    esc(mine?.message || "") +
    '</textarea></label><button class="primary span">Share feedback with owner</button></form>' +
    (mine ? control("withdraw", "Withdraw my response") : "") +
    '</article><article class="stack"><h2>Pilot results</h2>' +
    (owner
      ? '<p class="dim">Self-reported · excludes your own response</p><div class="big">' +
        other.filter((x) => x.result === "Completed").length +
        " / " +
        other.length +
        " completed</div>" +
        (other
          .map(
            (v) =>
              '<div class="case"><b>' +
              esc(
                t.members.find((m) => m.id === v.member)?.alias ||
                  "Former member",
              ) +
              "</b><p>" +
              esc(v.result) +
              " · " +
              v.score +
              "/5</p><p>" +
              esc(v.message) +
              "</p></div>",
          )
          .join("") || '<p class="note">No participant responses yet.</p>')
      : '<p class="dim">Only the owner can see other participants’ responses.</p>') +
    "</article></div>"
  );
}
function billingPanel(t) {
  const enabled = t.mode !== "off";
  return (
    '<div class="pair"><article class="stack"><h2>Current access</h2><div class="big">' +
    (t.capacity === 20 ? "Plus" : "Pilot") +
    "</div><p>" +
    t.members.length +
    " of " +
    t.capacity +
    ' seats used</p><p class="dim">Pilot includes three members. Plus supports up to twenty. Personal workspaces stay separate.</p></article><article class="stack"><h2>Subscription</h2>' +
    (!enabled
      ? '<p class="note">Payments are off. No payment details or charges are required for this pilot.</p>'
      : t.me.role !== "owner"
        ? "<p>Only the team owner can manage billing.</p>"
        : '<span class="pill">' +
          (t.mode === "test" ? "Stripe test mode" : "Stripe live mode") +
          '</span><p>Review the recurring price and terms on Stripe before confirming. Verify on return to apply access.</p><div class="flex">' +
          (t.plan === "pilot"
            ? control(
                "checkout",
                t.pending ? "Resume checkout" : "Review Plus on Stripe",
                "",
                "primary",
              )
            : "") +
          (t.customer ? control("portal", "Manage subscription") : "") +
          (t.customer || t.pending
            ? control("verify", "Verify subscription")
            : "") +
          '</div><p class="tiny">Seat additions above three require a subscription verified in the last 24 hours. Changes never remove existing members automatically.</p>') +
    "</article></div>"
  );
}
export async function teams(root, state, notify) {
  const message = (s) => {
    if (root.isConnected) {
      root.querySelector(".teamnotice").textContent = s;
    }
  };
  root.innerHTML =
    '<div class="teamnotice" role="status"></div><p>Opening workspace…</p>';
  let directory, t;
  try {
    directory = await rpc();
    if (!root.isConnected) return;
    const returned = new URLSearchParams(window.location.search).get("billing");
    if (returned && directory.teams.some((v) => v.id === returned)) {
      active = returned;
      currentTab = "Billing";
      window.history.replaceState({}, "", "/workspace?team=mine");
    }
    if (!directory.teams.some((v) => v.id === active))
      active = directory.teams[0]?.id || "";
    if (active) t = await rpc(null, active);
  } catch (e) {
    root.innerHTML =
      '<article class="stack"><h2>Team access</h2><p>' +
      esc(e.message) +
      '</p><a href="/workspace?team=demo">Try the team demo</a><br><a href="/signin-with-chatgpt" target="_top">Sign in with ChatGPT</a><p class="dim">Teams require a signed-in session on the hosted app. You can still use the personal dashboard.</p></article>';
    return;
  }
  if (!root.isConnected) return;
  const section = {
    Board: board,
    Members: people,
    Pilot: pilot,
    Billing: billingPanel,
  };
  root.innerHTML =
    '<div class="between"><div class="ranges">' +
    (t
      ? Object.keys(section)
          .map(
            (k) =>
              '<button data-team="tab" data-id="' +
              k +
              '" aria-pressed="' +
              (k === currentTab) +
              '">' +
              k +
              "</button>",
          )
          .join("")
      : "") +
    '</div><div class="flex">' +
    (t
      ? '<select id="teamList" aria-label="Workspace">' +
        directory.teams
          .map(
            (v) =>
              '<option value="' +
              v.id +
              '" ' +
              (v.id === active ? "selected" : "") +
              ">" +
              esc(v.name) +
              " · " +
              v.role +
              "</option>",
          )
          .join("") +
        "</select>" +
        control("tab", "Create or join", "New")
      : "") +
    '</div></div><p class="teamnotice" role="status"></p>' +
    (t && section[currentTab] ? section[currentTab](t, state) : enroll());
  const reload = () => teams(root, state, notify);
  if (t)
    get("teamList").onchange = (e) => {
      active = e.target.value;
      currentTab = "Board";
      reload();
    };
  async function send(action, values = {}) {
    if (root.dataset.busy === "1") return;
    root.dataset.busy = "1";
    try {
      const resp = await rpc({ action, id: active, ...values });
      if (!root.isConnected) return;
      if (resp.url) {
        window.location.assign(resp.url);
        return;
      }
      if (resp.code) {
        message("Copy this single-use code now: " + resp.code);
        return;
      }
      if (resp.id) {
        active = resp.id;
        currentTab = "Board";
      }
      await reload();
      notify(resp.message || "Workspace updated");
    } catch (e) {
      message(e.message);
      notify(e.message);
    } finally {
      root.dataset.busy = "0";
    }
  }
  root.onsubmit = (e) => {
    e.preventDefault();
    const form = e.target,
      v = Object.fromEntries(new FormData(form));
    if (form.dataset.op === "share") {
      const j = state.jobs[+v.job],
        m = state.custom.find((c) => c.id === j.key);
      const name = m?.name || sources[j.key][0],
        unit = m?.unit || sources[j.key][2];
      const snapshot = {
        title: j.name,
        metric: name,
        unit,
        end: j.end,
        target: j.target,
        dir: j.dir,
        expected: j.expected,
        cost: j.cost,
      };
      if (
        confirm(
          "Share this summary with " +
            t.name +
            "?\n" +
            j.name +
            " · " +
            j.status +
            "\n" +
            name +
            " · " +
            j.end +
            " · " +
            unit +
            "\nTarget " +
            j.dir +
            " " +
            j.target +
            " · planned " +
            j.expected +
            " · $" +
            j.cost,
        )
      )
        send("share", { snapshot, status: j.status });
    } else {
      if (v.score) v.score = Number(v.score);
      send(form.dataset.op, v);
    }
  };
  root.onchange = (e) => {
    const el = e.target;
    if (el.dataset.role)
      send("role", { member: el.dataset.role, role: el.value });
    if (el.dataset.stage)
      send("stage", {
        item: el.dataset.stage,
        status: el.value,
        revision: t.items.find((d) => d.id === el.dataset.stage).revision,
      });
  };
  root.onclick = (e) => {
    const el = e.target.closest("[data-team]");
    if (!el) return;
    const a = el.dataset.team,
      id = el.dataset.id;
    if (a === "tab") {
      currentTab = id;
      reload();
      return;
    }
    if (a === "reload") {
      reload();
      return;
    }
    if (
      ["delete", "remove", "withdraw", "revoke"].includes(a) &&
      !confirm("Confirm " + a + "? This cannot be undone.")
    )
      return;
    send(a, { item: id, member: id });
  };
}
export async function health(root) {
  try {
    const r = await fetch("/api/health", {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw Error();
    const v = await r.json();
    const sum = (k) => v.results.reduce((s, row) => s + row[k], 0);
    const hours = Array.from(
      { length: 24 },
      (_, i) => Math.floor(Date.now() / 3600000) - 23 + i,
    );
    root.innerHTML =
      '<div class="between"><h2>Service health</h2><span class="pill ' +
      (v.status === "degraded" ? "warn" : "") +
      '">' +
      v.status +
      '</span></div><p class="dim">Last 24 hourly buckets · API only · Updates on refresh</p><div class="healthbars">' +
      hours
        .map((h) => {
          const rows = v.results.filter((x) => x.slot === h),
            num = rows.reduce((s, x) => s + x.requests, 0),
            issues = rows.some((x) => x.faults || x.fallbacks);
          const title =
            new Date(h * 3600000).toISOString().slice(0, 13) +
            " UTC · " +
            num +
            " requests" +
            (issues ? " · incidents" : "");
          return (
            '<i title="' +
            title +
            '" aria-label="' +
            title +
            '" style="height:' +
            (num ? Math.min(100, 25 + Math.log2(num) * 12) : 10) +
            "%;background:" +
            (issues ? "#c46035" : num ? "#128571" : "#d9e4e8") +
            '"></i>'
          );
        })
        .join("") +
      "</div><p>" +
      sum("requests") +
      " requests · " +
      sum("faults") +
      " server errors · " +
      sum("fallbacks") +
      " feed fallbacks · " +
      (sum("requests")
        ? Math.round(sum("duration") / sum("requests")) + " ms mean"
        : "No timings yet") +
      '</p><p class="tiny">Latest verified feed check: ' +
      esc(v.lastCheck || "None yet") +
      '. Amber marks historical failures. Current status includes unresolved feed checks and server errors in the last two hourly buckets. Idle periods do not verify uptime.</p><button id="refreshHealth">Refresh status</button>';
    root.querySelector("button").onclick = () => health(root);
  } catch {
    root.textContent =
      "Service health unavailable. No current database response.";
  }
}
