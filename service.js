import { fingerprint } from "./ledger.js";
const resultJSON = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: { "cache-control": "no-store, private" },
  });
const err = (error, status = 400) => resultJSON({ error }, status);
const isString = (s, max = 100) =>
  typeof s === "string" && s.trim() && s.length <= max;
const memberRole = (r) => ["editor", "viewer"].includes(r);
const stages = ["Planned", "In progress", "Closed"];
const billingMode = (env) =>
  /^price_[a-zA-Z0-9]+$/.test(env.STRIPE_PRICE_ID || "") &&
  env.STRIPE_SECRET_KEY?.startsWith("sk_test_")
    ? "test"
    : env.STRIPE_LIVE === "enabled" &&
        env.STRIPE_SECRET_KEY?.startsWith("sk_live_") &&
        /^price_[a-zA-Z0-9]+$/.test(env.STRIPE_PRICE_ID || "")
      ? "live"
      : "off";

async function stripe(env, path, params, idempotency) {
  const headers = { Authorization: "Bearer " + env.STRIPE_SECRET_KEY };
  if (idempotency) headers["Idempotency-Key"] = idempotency;
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method: params ? "POST" : "GET",
    headers,
    body: params ? new URLSearchParams(params) : undefined,
    signal: AbortSignal.timeout(9000),
  });
  if (!r.ok) throw Error("Payment provider unavailable");
  return r.json();
}
async function billing(team, action, env, origin) {
  const mode = billingMode(env);
  if (mode === "off")
    return err("Payments are disabled. No charge was made.", 503);
  const route = async (url, host) => {
    if (new URL(url).origin !== "https://" + host)
      throw Error("Invalid destination");
    return resultJSON({ url });
  };
  const save = async (sql, ...args) =>
    env.DB.prepare(sql)
      .bind(...args)
      .run();
  const back = origin + "/?billing=" + team.id;
  if (action === "portal") {
    if (!team.customer) return err("No billing account attached");
    const r = await stripe(env, "billing_portal/sessions", {
      customer: team.customer,
      return_url: back,
    });
    return route(r.url, "billing.stripe.com");
  }
  let sub = team.subscription;
  if (team.checkout && !sub) {
    const session = await stripe(
      env,
      "checkout/sessions/" + encodeURIComponent(team.checkout),
    );
    if (
      session.client_reference_id !== team.id ||
      session.livemode !== (mode === "live")
    )
      return err("Unverified checkout", 409);
    if (session.status === "open")
      return action === "checkout"
        ? route(session.url, "checkout.stripe.com")
        : err("Checkout is incomplete.", 409);
    if (session.status === "complete" && session.subscription)
      sub = session.subscription;
  }
  if (sub) {
    const r = await stripe(env, "subscriptions/" + encodeURIComponent(sub));
    if (
      r.metadata?.team !== team.id ||
      r.livemode !== (mode === "live") ||
      !r.items?.data?.some((i) => i.price.id === env.STRIPE_PRICE_ID)
    )
      return err("Subscription mismatch", 409);
    const active = ["active", "trialing"].includes(r.status);
    const canceled = ["canceled", "incomplete_expired"].includes(r.status);
    await save(
      "UPDATE teams SET customer=?, subscription=?, checkout=NULL, plan=?, verified=? WHERE id=?",
      r.customer,
      canceled ? null : sub,
      active ? "plus" : "pilot",
      Date.now(),
      team.id,
    );
    if (action === "verify" || !canceled)
      return resultJSON({ message: "Provider status: " + r.status });
  }
  if (action !== "checkout") return err("No completed checkout found.", 409);
  const r = await stripe(
    env,
    "checkout/sessions",
    {
      mode: "subscription",
      "line_items[0][price]": env.STRIPE_PRICE_ID,
      "line_items[0][quantity]": "1",
      client_reference_id: team.id,
      "subscription_data[metadata][team]": team.id,
      success_url: back,
      cancel_url: back,
      ...(team.customer ? { customer: team.customer } : {}),
    },
    "daymark-" +
      team.id +
      "-" +
      (team.checkout || team.subscription || team.verified),
  );
  await save("UPDATE teams SET checkout=? WHERE id=?", r.id, team.id);
  return route(r.url, "checkout.stripe.com");
}
export async function teamService(req, env) {
  const user = req.headers.get("oai-authenticated-user-id");
  if (!user) return err("Sign in to use team workspaces.", 401);
  if (!env.DB) return err("Team storage is unavailable.", 503);
  const actor = await fingerprint(["daymark-member", user]);
  const uri = new URL(req.url),
    db = env.DB,
    now = Date.now();
  const stmt = (sql, ...params) => db.prepare(sql).bind(...params);
  const list = async (...args) => (await stmt(...args).all()).results;
  const single = (...args) => stmt(...args).first();
  const write = (...args) => stmt(...args).run();
  const changed = (r) => (r.meta?.changes ?? r.changes) > 0;
  const ok = () => resultJSON({ ok: true });
  const denied = () => err("Workspace access denied.", 403);
  const uuid = () => crypto.randomUUID();
  const get = req.method === "GET";
  let b = {};
  if (!get) {
    if (
      req.method !== "POST" ||
      req.headers.get("origin") !== uri.origin ||
      req.headers.get("content-type") !== "application/json"
    )
      return denied();
    if (+req.headers.get("content-length") > 12000)
      return err("Request too large", 413);
    try {
      const raw = await req.text();
      if (raw.length > 12000) return err("Request too large", 413);
      b = JSON.parse(raw);
    } catch {
      return err("Invalid request");
    }
    if (!b || typeof b !== "object") return err("Invalid request");
  }
  const action = b.action,
    team = get ? uri.searchParams.get("id") : b.id;
  if (get && !team)
    return resultJSON({
      teams: await list(
        "SELECT t.id,t.name,m.role FROM members m JOIN teams t ON t.id=m.team WHERE m.actor=? ORDER BY m.joined DESC",
        actor,
      ),
      scope: actor.slice(0, 24),
    });
  if (action === "create" || action === "join") {
    if (!isString(b.alias, 40)) return err("Enter a display name");
    if (
      (await single("SELECT count(*) AS n FROM members WHERE actor=?", actor))
        .n >= 12
    )
      return err("Workspace limit reached");
    const mid = uuid();
    if (action === "create") {
      if (!isString(b.name, 60)) return err("Enter a team name");
      const id = uuid();
      await db.batch([
        stmt(
          "INSERT INTO teams(id,name,created) VALUES(?,?,?)",
          id,
          b.name,
          now,
        ),
        stmt(
          "INSERT INTO members VALUES(?,?,?,?, 'owner',?)",
          mid,
          id,
          actor,
          b.alias,
          now,
        ),
      ]);
      return resultJSON({ id });
    }
    if (!isString(b.code, 100)) return err("Enter an invite code");
    const digest = await fingerprint(b.code.trim());
    // The INSERT and consume are atomic. Only the newly inserted membership can claim this code.
    const output = await db.batch([
      stmt(
        `INSERT OR IGNORE INTO members(id,team,actor,alias,role,joined)
 SELECT ?,i.team,?,?,i.role,? FROM invites i JOIN teams t ON i.team=t.id
 WHERE i.digest=? AND i.expires>? AND i.used IS NULL AND
 (SELECT count(*) FROM members WHERE team=i.team)<CASE WHEN t.plan='plus' AND t.verified>? THEN 20 ELSE 3 END`,
        mid,
        actor,
        b.alias,
        now,
        digest,
        now,
        now - 86400000,
      ),
      stmt(
        "UPDATE invites SET used=? WHERE digest=? AND EXISTS(SELECT 1 FROM members WHERE id=?)",
        mid,
        digest,
        mid,
      ),
    ]);
    if (!changed(output[0]))
      return err(
        "Invalid or expired invite, already joined or team at capacity.",
        409,
      );
    return resultJSON({
      id: (await single("SELECT team FROM members WHERE id=?", mid)).team,
    });
  }
  if (!isString(team, 40)) return err("Select a team");
  const me = await single(
    "SELECT id,role FROM members WHERE team=? AND actor=?",
    team,
    actor,
  );
  if (!me) return denied();
  const t = await single("SELECT * FROM teams WHERE id=?", team);
  const owner = me.role === "owner";
  if (get) {
    const members = await list(
      "SELECT id,alias,role FROM members WHERE team=? ORDER BY joined",
      team,
    );
    const items = await list(
      "SELECT id,snapshot,status,revision,updated FROM decisions WHERE team=? ORDER BY updated DESC LIMIT 100",
      team,
    );
    const responses = await list(
      "SELECT member,result,score,message,updated FROM responses WHERE team=? AND (?=1 OR member=?) ORDER BY updated DESC",
      team,
      owner ? 1 : 0,
      me.id,
    );
    return resultJSON({
      id: team,
      name: t.name,
      me,
      members,
      items: items.map((v) => ({ ...v, snapshot: JSON.parse(v.snapshot) })),
      responses,
      plan: t.plan,
      verified: t.verified,
      capacity: t.plan === "plus" && t.verified > now - 86400000 ? 20 : 3,
      mode: billingMode(env),
      customer: !!t.customer,
      pending: !!t.checkout,
    });
  }
  if (action === "feedback") {
    if (
      !["Completed", "Needed help", "Blocked"].includes(b.result) ||
      !Number.isInteger(b.score) ||
      b.score < 1 ||
      b.score > 5 ||
      !isString(b.message, 600)
    )
      return err("Include task outcome, rating and comments");
    await write(
      "INSERT OR REPLACE INTO responses VALUES(?,?,?,?,?,?)",
      team,
      me.id,
      b.result,
      b.score,
      b.message,
      now,
    );
    return ok();
  }
  if (action === "withdraw") {
    await write("DELETE FROM responses WHERE team=? AND member=?", team, me.id);
    return ok();
  }
  if (action === "share" || action === "stage") {
    if (!owner && me.role !== "editor") return denied();
    if (!stages.includes(b.status)) return err("Invalid stage");
    if (action === "stage") {
      if (!Number.isInteger(b.revision) || !isString(b.item, 40))
        return err("Invalid version");
      const r = await write(
        "UPDATE decisions SET status=?,revision=revision+1,updated=? WHERE id=? AND team=? AND revision=?",
        b.status,
        now,
        b.item,
        team,
        b.revision,
      );
      return changed(r)
        ? ok()
        : err("Status already changed. Refresh the board.", 409);
    }
    const p = b.snapshot;
    if (
      !p ||
      !isString(p.title, 150) ||
      !isString(p.metric, 100) ||
      !isString(p.unit, 40) ||
      !isString(p.end, 10) ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(p.end) ||
      !["above", "below"].includes(p.dir) ||
      ![p.target, p.expected, p.cost].every(Number.isFinite)
    )
      return err("Invalid plan");
    const { title, metric, unit, end, target, expected, cost, dir } = p;
    const r = await write(
      "INSERT INTO decisions SELECT ?,?,?,?,?,1,? WHERE (SELECT count(*) FROM decisions WHERE team=?)<100",
      uuid(),
      team,
      me.id,
      JSON.stringify({ title, metric, unit, end, target, expected, cost, dir }),
      b.status,
      now,
      team,
    );
    return changed(r) ? ok() : err("Board full. Remove an old decision.", 409);
  }
  if (!owner) return denied();
  switch (action) {
    case "invite": {
      if (!memberRole(b.role)) return err("Invalid role");
      const code = uuid();
      await db.batch([
        stmt(
          "DELETE FROM invites WHERE team=? AND role=? AND used IS NULL",
          team,
          b.role,
        ),
        stmt(
          "INSERT INTO invites VALUES(?,?,?,?,NULL)",
          await fingerprint(code),
          team,
          b.role,
          now + 86400000,
        ),
      ]);
      return resultJSON({ code });
    }
    case "revoke":
      await write("DELETE FROM invites WHERE team=? AND used IS NULL", team);
      return ok();
    case "remove":
    case "role": {
      if (!isString(b.member, 40) || b.member === me.id) return denied();
      if (action === "role") {
        if (!memberRole(b.role)) return err("Invalid role");
        await write(
          "UPDATE members SET role=? WHERE team=? AND id=? AND role!='owner'",
          b.role,
          team,
          b.member,
        );
      } else
        await db.batch([
          stmt(
            "DELETE FROM members WHERE team=? AND id=? AND role!='owner'",
            team,
            b.member,
          ),
          stmt(
            "DELETE FROM responses WHERE team=? AND member=?",
            team,
            b.member,
          ),
        ]);
      return ok();
    }
    case "delete":
      if (!isString(b.item, 40)) return err("Invalid decision");
      await write("DELETE FROM decisions WHERE team=? AND id=?", team, b.item);
      return ok();
    case "checkout":
    case "verify":
    case "portal":
      return billing(t, action, env, uri.origin);
    default:
      return err("Unknown action");
  }
}

export async function systemHealth(db) {
  if (!db) return err("No database configured", 503);
  try {
    const slot = Math.floor(Date.now() / 3600000);
    const { results } = await db
      .prepare(
        "SELECT slot,route,requests,faults,fallbacks,duration FROM health WHERE slot>=? ORDER BY slot DESC",
      )
      .bind(slot - 23)
      .all();
    const recent = await db
      .prepare("SELECT max(checked) AS checked FROM refreshes")
      .bind()
      .first();
    const feeds = (
      await db
        .prepare(
          "SELECT series,attempted,ok,provider,verified,period FROM feed_state ORDER BY attempted DESC",
        )
        .bind()
        .all()
    ).results;
    const recentFaults = results.some((r) => r.slot >= slot - 1 && r.faults);
    const incidents = results.some(
      (r) => r.slot >= slot - 1 && (r.faults || r.fallbacks),
    );
    return resultJSON({
      status:
        recentFaults || feeds.some((f) => !f.ok) || (!feeds.length && incidents)
          ? "degraded"
          : "operational",
      feeds,
      recentIncidents: incidents,
      lastCheck: recent.checked,
      results,
    });
  } catch {
    return err("Storage check failed", 503);
  }
}
export async function recordRequest(db, path, status, elapsed, fallback) {
  const route = path.startsWith("/api/feed/")
    ? "feeds"
    : path === "/api/catalog"
      ? "catalog"
      : "workspace";
  const slot = Math.floor(Date.now() / 3600000);
  const q = db
    .prepare(
      `INSERT INTO health VALUES(?,?,1,?,?,?) ON CONFLICT(slot,route) DO UPDATE SET requests=requests+1,faults=faults+excluded.faults,fallbacks=fallbacks+excluded.fallbacks,duration=duration+excluded.duration`,
    )
    .bind(slot, route, status >= 500 ? 1 : 0, fallback ? 1 : 0, elapsed);
  await db.batch([
    q,
    db.prepare("DELETE FROM health WHERE slot<?").bind(slot - 168),
  ]);
}
