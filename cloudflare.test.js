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

import { publish } from "./deploy.js";
import { existsSync, readFileSync } from "node:fs";

const uuid = "1ccdc510-421b-4788-8a84-d335d471dadf";
const config = () => ({ d1_databases: [{ binding: "DB", database_name: "daymark-public" }] });
for (const mode of ["existing", "create", "bound"]) {
  test("Deployment resolves D1 before publishing: " + mode, () => {
    const cfg = config();
    if (mode === "bound") cfg.d1_databases[0].database_id = uuid;
    const databases = [{ name: "other", uuid: "wrong" }];
    const db = { name: "daymark-public", uuid };
    if (mode === "existing") databases.push(db);
    const calls = [];
    let file;
    publish(cfg, (args) => {
      const operation = args[0] === "d1" ? args[1] : args[0];
      calls.push(operation);
      if (operation === "list") return JSON.stringify(databases);
      if (operation === "create") {
        assert.equal(args[2], db.name);
        databases.push(db);
        return;
      }
      file = args.at(-1);
      assert.equal(JSON.parse(readFileSync(file)).d1_databases[0].database_id, uuid);
    });
    const setup = mode === "bound" ? [] : mode === "existing" ? ["list"] : ["list", "create", "list"];
    assert.deepEqual(calls, [...setup, "migrations", "deploy"]);
    assert(!existsSync(file));
  });
}

test("D1 errors stop publication", () => {
  const calls = [];
  assert.throws(() => publish(config(), (args) => {
    calls.push(args[1]);
    throw Error("Permission denied");
  }), /Permission denied/);
  assert.deepEqual(calls, ["list"]);
});
