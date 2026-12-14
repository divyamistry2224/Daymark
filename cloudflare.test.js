import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./cloudflare.js";
import { openDatabase } from "./database.js";

const get = (path, env) =>
  worker.fetch(new Request("https://daymark.example" + path, {
    headers: { "oai-authenticated-user-id": "untrusted" },
  }), env);

test("The public Worker keeps personal and team data private", async (t) => {
  const DB = openDatabase(":memory:");
  t.after(() => DB.close());
  const env = { BUCKET: {}, OPENAI_API_KEY: "unused", DB };
  assert.equal((await get("/api/teams", env)).status, 401);
  assert.equal((await get("/api/workspace", env)).status, 403);
  const state = await (await get("/api/assistant", env)).json();
  assert.equal(state.signedIn, false);
  assert.equal(state.enabled, false);
});

test("The public Worker serves the planner, D1 health and release data", async (t) => {
  const DB = openDatabase(":memory:");
  t.after(() => DB.close());
  const json = async (path) => {
    const response = await get(path, { DB });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await get("/workspace", { DB })).status, 200);
  assert.equal((await json("/api/health")).status, "operational");
  assert.equal(Object.keys((await json("/api/catalog")).series).length, 16);
  assert.equal((await json("/api/demand")).forecast.length, 56);
  assert.equal((await get("/source.zip", { DB })).status, 302);
});
