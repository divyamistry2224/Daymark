import test from "node:test";
import assert from "node:assert/strict";
import { deviceStore, parseBackup, emptyState } from "./recovery.js";
import { fingerprint } from "./ledger.js";
import { sources } from "./series.js";
import snapshot from "./economic.json" with { type: "json" };
function setup() {
  const map = new Map();
  const storage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  return { map, storage, open: () => deviceStore(storage, "mine") };
}
const example = {
  ...emptyState(),
  rules: { RSAFS: { dir: "above", target: 100, h: 2 } },
};
test("An old tab cannot overwrite a more recent save", () => {
  const { open } = setup(),
    first = open(),
    second = open();
  first.write(example);
  assert.throws(() => second.write(emptyState()), /Another tab/);
  assert.deepEqual(open().loaded, example);
});
test("Restore and undo do not touch other profiles", () => {
  const { map, open } = setup(),
    d = open();
  map.set("other", "unrelated");
  d.write(example);
  d.write(emptyState(), "replace");
  d.write(parseBackup(d.previous()), "replace");
  assert.deepEqual(open().loaded, example);
  d.clear();
  assert.equal(map.size, 1);
  assert.equal(map.get("other"), "unrelated");
});
test("Corrupt state remains recoverable", () => {
  const { map, open } = setup();
  map.set("mine", "corrupt");
  const d = open();
  assert.ok(d.broken);
  assert.throws(() => d.write(emptyState()));
  assert.equal(d.original, "corrupt");
  d.write(example, "replace");
  assert.equal(d.previous(), "corrupt");
});
test("No destructive restore on quota failure", () => {
  const { storage, open } = setup(),
    d = open();
  d.write(example);
  storage.setItem = () => {
    throw Error("No quota");
  };
  assert.throws(() => d.write(emptyState(), "replace"));
  assert.deepEqual(open().loaded, example);
});
test("Backup rejects unsupported versions and dangling references", () => {
  for (const item of [
    { ...example, schema: 42 },
    { ...example, jobs: [{ id: "unknown" }] },
    null,
    {},
  ])
    assert.throws(() => parseBackup(JSON.stringify(item)));
});
test("All release manifests reconcile to observed data", async () => {
  assert.equal(Object.keys(sources).length, 16);
  for (const id of Object.keys(sources)) {
    const rows = snapshot.series[id],
      v = snapshot.manifest[id];
    assert.equal(v.digest, await fingerprint(rows));
    assert.equal(v.count, rows.length);
    assert.equal(v.last, rows.at(-1)[0]);
  }
});
test("Imported check dates must be valid before restoring records", () => {
  const item = {
    id: crypto.randomUUID(),
    name: "Sales",
    unit: "USD",
    sector: "Retail",
    checked: snapshot.checked,
    rows: snapshot.series.RSAFS,
  };
  const raw = () => JSON.stringify({ ...emptyState(), custom: [item] });
  assert.equal(parseBackup(raw()).custom.length, 1);
  item.checked = "malformed";
  assert.throws(() => parseBackup(raw()));
});
