import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "./database.js";
import app from "./dist/server/index.js";
import { recordRequest, systemHealth } from "./service.js";
const base = "https://test.example";
function setup(t) {
  const DB = openDatabase(":memory:");
  t.after(() => DB.close());
  const env = { DB };
  const req = async (user, body = null, id = "", origin = base) => {
    const headers = { "Content-Type": "application/json", origin };
    if (user) headers["oai-authenticated-user-id"] = user;
    const r = await app.fetch(
      new Request(base + "/api/teams?id=" + id, {
        headers,
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
    );
    return { status: r.status, ...(await r.json()) };
  };
  const create = async (name = "Ops") =>
    (await req("one", { action: "create", name, alias: "Owner" })).id;
  const invite = async (id, role = "editor") =>
    (await req("one", { action: "invite", role, id })).code;
  const join = (user, code) => req(user, { action: "join", code, alias: user });
  return { req, DB, env, create, invite, join };
}
const share = {
  action: "share",
  snapshot: {
    title: "Add shifts",
    end: "2027-03",
    metric: "Orders",
    unit: "Orders",
    target: 300,
    dir: "above",
    expected: 333,
    cost: 100,
    privateNote: "excluded",
  },
  status: "Planned",
};
test("Unauthenticated and cross-origin writes fail closed", async (t) => {
  const { req } = setup(t);
  assert.equal((await req("")).status, 401);
  assert.equal(
    (await req("one", { action: "create" }, "", "https://invalid.local"))
      .status,
    403,
  );
});
test("Owner can create a team and no other user can read it", async (t) => {
  const { req, create } = setup(t);
  const id = await create();
  assert.ok(id);
  assert.equal((await req("one", null, id)).me.role, "owner");
  assert.deepEqual((await req("two")).teams, []);
  assert.equal((await req("two", null, id)).status, 403);
  assert.equal((await req("two", { ...share, id })).status, 403);
});
test("Single use codes, revocation, expiry and viewer restrictions", async (t) => {
  const { req, create, invite, join, DB } = setup(t);
  const id = await create();
  const code = await invite(id, "viewer");
  assert.equal((await join("viewer", code)).id, id);
  assert.equal((await join("other", code)).status, 409);
  assert.equal((await req("viewer", { ...share, id })).status, 403);
  assert.equal(
    (await req("viewer", { id, action: "invite", role: "editor" })).status,
    403,
  );
  const old = await invite(id);
  await req("one", { id, action: "revoke" });
  assert.equal((await join("other", old)).status, 409);
  const gone = await invite(id);
  DB.prepare("UPDATE invites SET expires=0").bind().run();
  assert.equal((await join("other", gone)).status, 409);
});
test("Owner can promote and remove a member", async (t) => {
  const { req, create, invite, join } = setup(t);
  const id = await create();
  await join("v", await invite(id, "viewer"));
  const member = (await req("v", null, id)).me.id;
  await req("one", { id, action: "role", member, role: "editor" });
  assert.equal((await req("v", { ...share, id })).status, 200);
  await req("one", { id, action: "remove", member });
  assert.equal((await req("v", null, id)).status, 403);
});
test("Decision field allowlist and stale revision conflict", async (t) => {
  const { req, create } = setup(t);
  const id = await create(),
    other = await create("Other");
  await req("one", { id, ...share });
  const d = (await req("one", null, id)).items[0];
  assert.equal(d.snapshot.privateNote, undefined);
  const stage = {
    id,
    action: "stage",
    item: d.id,
    status: "Closed",
    revision: 1,
  };
  assert.equal((await req("one", { ...stage, id: other })).status, 409);
  assert.equal((await req("one", stage)).status, 200);
  assert.equal((await req("one", stage)).status, 409);
});
test("Pilot tier enforces three seats, including owner", async (t) => {
  const { create, invite, join } = setup(t);
  const id = await create();
  for (const user of ["a", "b"])
    assert.equal((await join(user, await invite(id))).status, 200);
  assert.equal((await join("c", await invite(id))).status, 409);
});
test("Pilot feedback is private, editable and withdrawable", async (t) => {
  const { req, create, invite, join } = setup(t);
  const id = await create();
  for (const user of ["a", "b"]) await join(user, await invite(id));
  const response = {
    id,
    action: "feedback",
    message: "The axis is clear",
    result: "Completed",
    score: 4,
  };
  assert.equal((await req("a", { ...response, score: 0 })).status, 400);
  await req("a", response);
  await req("a", { ...response, score: 5 });
  const entries = (await req("one", null, id)).responses;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].score, 5);
  assert.equal((await req("b", null, id)).responses.length, 0);
  await req("a", { id, action: "withdraw" });
  assert.equal((await req("one", null, id)).responses.length, 0);
});
test("No payments without configuration or owner privileges", async (t) => {
  const { req, create, invite, join, env } = setup(t);
  const id = await create();
  env.STRIPE_SECRET_KEY = "sk_live_fixture";
  env.STRIPE_PRICE_ID = "price_abc";
  assert.equal((await req("one", { id, action: "checkout" })).status, 503);
  await join("v", await invite(id));
  assert.equal((await req("v", { id, action: "checkout" })).status, 403);
});
test("Stripe test double: checkout, identity mismatch, verification, portal and cancellation", async (t) => {
  const { req, create, env } = setup(t);
  const id = await create();
  env.STRIPE_SECRET_KEY = "sk_test_fixture";
  env.STRIPE_PRICE_ID = "price_test";
  let status = "active",
    bound = "another";
  t.mock.method(globalThis, "fetch", async (url, opt) => {
    if (url.endsWith("checkout/sessions")) {
      assert.equal(opt.body.get("client_reference_id"), id);
      assert.equal(opt.body.get("line_items[0][price]"), "price_test");
      return Response.json({
        id: "cs_1",
        url: "https://checkout.stripe.com/demo",
      });
    }
    if (url.endsWith("cs_1"))
      return Response.json({
        livemode: false,
        status: "complete",
        subscription: "sub_1",
        client_reference_id: id,
      });
    if (url.endsWith("billing_portal/sessions"))
      return Response.json({ url: "https://billing.stripe.com/demo" });
    return Response.json({
      customer: "cus_1",
      metadata: { team: bound },
      status,
      livemode: false,
      items: { data: [{ price: { id: "price_test" } }] },
    });
  });
  assert.equal(
    (await req("one", { id, action: "checkout" })).url,
    "https://checkout.stripe.com/demo",
  );
  assert.equal((await req("one", { id, action: "verify" })).status, 409);
  bound = id;
  assert.equal((await req("one", { id, action: "verify" })).status, 200);
  assert.equal((await req("one", null, id)).capacity, 20);
  assert.equal(
    (await req("one", { id, action: "portal" })).url,
    "https://billing.stripe.com/demo",
  );
  status = "canceled";
  await req("one", { id, action: "verify" });
  assert.equal((await req("one", null, id)).capacity, 3);
});
test("Monitoring counts service errors and stale data", async (t) => {
  const { DB } = setup(t);
  await recordRequest(DB, "/api/feed/INDPRO", 200, 43, true);
  await recordRequest(DB, "/api/feed/INDPRO", 503, 41, false);
  const r = await (await systemHealth(DB)).json();
  assert.equal(r.status, "degraded");
  assert.equal(r.results[0].requests, 2);
  assert.equal(r.results[0].faults, 1);
  assert.equal(r.results[0].fallbacks, 1);
  assert.equal(r.results[0].duration, 84);
});
import { recordFeed } from "./ledger.js";
test("Feed recovery preserves incident history and does not mask another outage", async (t) => {
  const { DB } = setup(t);
  await recordRequest(DB, "/api/feed/INDPRO", 200, 29, true);
  for (const id of ["INDPRO", "RSAFS"])
    await recordFeed(DB, id, false, "FRED", 0, "2026-10", "");
  const status = async () => (await systemHealth(DB)).json();
  assert.equal((await status()).status, "degraded");
  await recordFeed(DB, "INDPRO", true, "FRED", 142, "2026-10", "a");
  assert.equal((await status()).status, "degraded");
  await recordFeed(DB, "RSAFS", true, "FRED", 142, "2026-10", "b");
  const recovered = await status();
  assert.equal(recovered.status, "operational");
  assert(recovered.recentIncidents);
  assert.equal(recovered.results[0].fallbacks, 1);
  assert.equal(recovered.feeds.length, 2);
});
