import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { verify, readBytes, scores, route } from "./smol.js";
import head from "./releases/semantic.json" with { type: "json" };
import app from "./dist/server/index.js";
import { corpus } from "./advisor.js";
import { plannerTools } from "./routing.js";

test("SmolLM2 download verifies SHA-256 and rejects tampering, truncation and overflow", async () => {
  const control = new AbortController();
  const good = Buffer.from("abc");
  const expected = {
    size: 3,
    sha256: createHash("sha256").update(good).digest("hex"),
  };
  const load = (t) => readBytes(new Response(t), control.signal, () => {}, 3);
  await verify(await load("abc"), expected);
  await assert.rejects(verify(await load("abd"), expected), /checksum/);
  await assert.rejects(load("ab"), /Incomplete/);
  await assert.rejects(load("abcd"), /large/);
  control.abort();
  await assert.rejects(load("abc"), /abort/i);
});
test("Installed model only accepts 576 finite features and routes to known tools", () => {
  assert.equal(head.mean.length, 576);
  assert.deepEqual(
    Object.keys(head.weights).sort(),
    Object.keys(plannerTools).sort(),
  );
  for (const w of Object.values(head.weights)) assert.equal(w.length, 576);
  assert.throws(() => scores([3], head));
  assert.throws(() => scores(head.mean, head));
  assert.throws(() => scores([...head.mean.slice(1), NaN], head));
});
test("No inference for write attempts, out of scope commands and contextual horizon changes", async () => {
  for (const [question, expected] of [
    ["email my forecast", "unknown"],
    ["save my taxi plan", "unknown"],
    ["and 4 months?", "risk"],
  ]) {
    assert.deepEqual(
      await route({}, { question, horizon: 3, previous: "risk" }),
      [{ name: expected, horizon: 3 }],
    );
  }
});
test("Semantics and explicit tools compose without model-generated answers", async () => {
  const seen = [];
  const model = {
    async createEmbedding(q) {
      seen.push(q);
      return head.weights.forecast;
    },
  };
  const list = await route(
    { model, head },
    { question: "Forecast and check accuracy", horizon: 3 },
  );
  assert.deepEqual(
    list.map((r) => r.name),
    ["forecast", "accuracy"],
  );
  assert.deepEqual(seen, ["Forecast", "check accuracy"]);
});
test("Test questions do not duplicate training or validation examples", () => {
  const known = new Set(
    Object.values(corpus).join("|").toLowerCase().split("|"),
  );
  for (const file of ["validation", "test"]) {
    const items = Object.values(
      JSON.parse(readFileSync("pipeline/" + file + ".json")),
    ).flat();
    assert.equal(items.length, 30);
    for (const q of items) {
      assert(!known.has(q.toLowerCase()));
      known.add(q.toLowerCase());
    }
  }
});
test("Worker delivers the pinned CPU runtime with correct MIME and scoped permissions", async () => {
  const get = (p) => app.fetch(new Request("https://app.test" + p));
  const wasm = await get("/assets/wllama.wasm");
  assert.equal(wasm.headers.get("content-type"), "application/wasm");
  assert.deepEqual(
    Buffer.from(await wasm.arrayBuffer()),
    readFileSync("node_modules/@wllama/wllama/esm/single-thread/wllama.wasm"),
  );
  assert.deepEqual(await (await get("/semantic.json")).json(), head);
  const security = async (p) =>
    (await get(p)).headers.get("content-security-policy");
  assert.match(await security("/workspace"), /wasm-unsafe-eval/);
  assert.doesNotMatch(await security("/workspace"), /'unsafe-eval'/);
  assert.doesNotMatch(await security("/"), /huggingface/);
});
