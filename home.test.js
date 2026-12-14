import test from "node:test";
import { JSDOM } from "jsdom";
import app from "./dist/server/index.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sources } from "./series.js";
const get = (p) => app.fetch(new Request("https://example.org" + p));
test("Public homepage and planner links use distinct pages", async () => {
  const home = await (await get("/")).text();
  assert.match(home, /Plan for/);
  for (const path of [
    "/workspace",
    "/workspace?series=HOUST",
    "/?demo=RSFSDP",
    "/?billing=success",
  ]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /id="content"/);
  }
  for (const asset of [
    "mark.svg",
    "home.css",
    "home.js",
    "theme.css",
    "assets/dmsans0.woff2",
    "assets/dmserifdisplay0.woff2",
    "assets/dmserifdisplay1.woff2",
  ]) {
    const r = await get("/" + asset);
    assert.equal(r.status, 200);
    assert.doesNotMatch(r.headers.get("content-type"), /text\/html/);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), readFileSync(asset));
  }
  assert.equal((await get("/assets/unknown")).status, 404);
  for (const path of ["/", "/workspace", "/home.css", "/style.css"]) {
    assert.doesNotMatch(await (await get(path)).text(), /\.webp/);
  }
});
let instance=0;
async function init(failed = false) {
  const dom = new JSDOM(await (await get("/")).text(), {
    url: "https://example.org/",
  });
  const win = dom.window;
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.Option = win.Option;
  globalThis.fetch = failed ? async () => Response.error() : get;
  await import("./home.js?test=" + (++instance));
  return dom;
}
test("Home explorer supports all public series, shortcuts, numeric views and keyboard dismissal", async () => {
  const dom = await init();
  const q = (s) => document.querySelector(s);
  assert.equal(document.querySelectorAll(".signal").length, 4);
  assert.equal(q("#series").options.length, 16);
  q("#toggle").click();
  assert.equal(q("#toggle").getAttribute("aria-expanded"), "true");
  document.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "Escape" }),
  );
  assert.equal(q("#toggle").getAttribute("aria-expanded"), "false");
  q('[data-series="HOUST"]').click();
  assert.equal(q("#series").value, "HOUST");
  assert.match(q("#history").textContent, /1,309 K units SAAR/);
  for (const key of Object.keys(sources)) {
    q("#series").value = key;
    q("#series").dispatchEvent(new window.Event("change"));
    assert.equal(q("#lab").getAttribute("href"), "/workspace?series=" + key);
    assert.equal(
      document.querySelectorAll("#history details .range").length,
      12,
    );
    assert.equal(
      q("#history a").href,
      "https://fred.stlouisfed.org/series/" + key,
    );
  }
  dom.window.close();
});
test("Catalog failure retains the links to the demo and workspace", async () => {
  const dom = await init(true);
  assert(document.querySelector("#signals").hidden);
  assert(document.querySelector("#retry"));
  assert(document.querySelector('.actions a[href="/workspace"]'));
  assert(document.querySelector('.actions a[href="/?demo=RSFSDP"]'));
  dom.window.close();
});
test("Outlook draws real forecasts, switches date ranges and shows focused values", async () => {
  const dom = await init();
  const q = (s) => document.querySelector(s);
  for (const n of [12, 24, 36]) {
    q('[data-range="' + n + '"]').click();
    assert.equal(document.querySelectorAll("[data-observation]").length, n + 3);
    const dot = q('[data-observation="' + (n + 2) + '"]');
    dot.dispatchEvent(new window.FocusEvent("focusin", { bubbles: true }));
    assert.match(q("#outlookGraph output").textContent, /forecast/);
    assert.equal(
      q("#outlookGraph output").textContent,
      dot.getAttribute("aria-label"),
    );
    assert.equal(q("#outlookGraph output").hidden, false);
  }
  dom.window.close();
});
