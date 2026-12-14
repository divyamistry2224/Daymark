import { fingerprint } from "./ledger.js";
import { plannerTools, plannerInstructions, validateTools } from "./routing.js";
export async function assistantRoute(req, env) {
  const enabled = !!(env.OPENAI_API_KEY && env.DB);
  const actor = req.headers.get("oai-authenticated-user-id");
  const out = (body, status = 200) =>
    Response.json(body, {
      status,
      headers: { "cache-control": "private,no-store" },
    });
  if (req.method === "GET")
    return out({
      enabled,
      signedIn: !!actor,
      mode: !enabled ? "unconfigured" : actor ? "available" : "sign-in",
      tools: Object.keys(plannerTools).filter((k) => k !== "unknown").length,
    });
  if (
    req.method !== "POST" ||
    !actor ||
    req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type") !== "application/json"
  )
    return out({ error: "Sign in to use hosted tools." }, 403);
  if (!enabled) return out({ error: "Hosted routing unavailable." }, 503);
  const size = Number(req.headers.get("content-length"));
  if (size <= 0 || !Number.isFinite(size) || size > 2048)
    return out({ error: "Use a short question." }, 413);
  const body = await req.json().catch(() => null);
  if (
    !body ||
    Object.keys(body).sort().join(",") !== "horizon,previous,question" ||
    typeof body.question !== "string" ||
    !body.question.trim() ||
    body.question.length > 300 ||
    !Object.hasOwn(plannerTools, body.previous) ||
    typeof body.previous !== "string" ||
    !Number.isInteger(body.horizon) ||
    body.horizon < 1 ||
    body.horizon > 6
  )
    return out({ error: "Invalid request." }, 400);
  const day = new Date().toISOString().slice(0, 10);
  const hash = await fingerprint(["assistant", day, actor]);
  // The conditional UPSERT reserves capacity before any billable call.
  const allowance = await env.DB.prepare(
    `INSERT INTO assistant_budget(day,actor,uses)
    SELECT ?,?,1 WHERE (SELECT COALESCE(SUM(uses),0) FROM assistant_budget WHERE day=?)<200
    ON CONFLICT(day,actor) DO UPDATE SET uses=uses+1 WHERE uses<20 RETURNING uses`,
  )
    .bind(day, hash, day)
    .first();
  if (!allowance) return out({ error: "Daily hosted limit reached." }, 429);
  await env.DB.prepare("DELETE FROM assistant_budget WHERE day<?")
    .bind(day)
    .run();
  const tools = Object.entries(plannerTools).map(([name, description]) => ({
    type: "function",
    name,
    description,
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: { horizon: { type: "integer", enum: [1, 2, 3, 4, 5, 6] } },
      required: ["horizon"],
    },
  }));
  try {
    const r = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.OPENAI_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        store: false,
        instructions: plannerInstructions,
        input: JSON.stringify(body),
        tools,
        tool_choice: "required",
        max_output_tokens: 300,
      }),
      signal: AbortSignal.timeout(14000),
    });
    if (!r.ok) {
      if (r.status === 429)
        return out({ error: "Model capacity or provider quota reached." }, 429);
      if ([401, 403].includes(r.status))
        return out({ error: "Model authorization unavailable." }, 503);
      throw Error();
    }
    const payload = await r.json();
    if (payload.status !== "completed") throw Error();
    const calls = validateTools(
      payload.output
        .filter((item) => item.type === "function_call")
        .map((item) => {
          const args = JSON.parse(item.arguments);
          if (!args || Object.keys(args).join(",") !== "horizon") throw Error();
          return { name: item.name, horizon: args.horizon };
        }),
    );
    return out({ calls });
  } catch {
    return out({ error: "Model unavailable. Local tools are available." }, 502);
  }
}
