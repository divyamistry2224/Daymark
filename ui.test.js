import { JSDOM } from "jsdom";
import assert from "node:assert/strict";
import fs from "node:fs";
import app from "./dist/server/index.js";
import test from "node:test";
import { validState } from "./validate.js";
test("Integrated UI: views, solver, CSV round trip, realized outcomes", async () => {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), {
    url: "https://example.org/workspace?series=HOUST",
  });
  for (const k of [
    "window",
    "document",
    "innerWidth",
    "Option",
    "localStorage",
    "FormData",
  ])
    globalThis[k] = dom.window[k];
  window.scrollTo = () => {};
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  globalThis.fetch = async (path) =>
    path.includes("/feed/")
      ? Response.json({ live: false })
      : app.fetch(new Request("https://example.org" + path));
  const src = fs
    .readFileSync("client.js", "utf8")
    .replace(
      /from "\/(\w+).js"/g,
      (_, file) =>
        'from "' + new URL("./" + file + ".js", import.meta.url).href + '"',
    );
  let errors = [];
  window.addEventListener("error", (e) => errors.push(e.message));
  await import(
    "data:text/javascript;base64," + Buffer.from(src).toString("base64")
  );
  const q = (s) => document.querySelector(s);
  const click = (s) => {
    if (!q(s)) throw Error("Missing " + s + " " + errors.join());
    q(s).click();
  };
  const action = (a) => click('[data-a="' + a + '"]');
  assert.equal(q("h1").textContent, "Forecast lab");
  assert.equal(q("#metric").value, "HOUST");
  q("#metric").value = "RSAFS";
  q("#metric").dispatchEvent(new window.Event("change"));
  click('nav [data-id="0"]');
  assert.equal(document.querySelectorAll(".tile").length, 185);
  q(".tile").dispatchEvent(new window.Event("focusin", { bubbles: true }));
  assert(q("#heatLabel").textContent.includes("%"));
  click("[data-a=watch][data-id=Table]");
  assert(q(".watch").textContent.includes("Trend"));
  click('[data-a=span][data-id="36"]');
  assert.equal(document.querySelectorAll(".probe").length, 39);
  globalThis.innerWidth = 390;
  window.dispatchEvent(new window.Event("resize"));
  assert(q(".chart").getAttribute("viewBox").includes("350"));
  q(".probe").dispatchEvent(new window.Event("focusin", { bubbles: true }));
  assert(q("#readout").textContent.includes("Actual"));
  click('nav [data-id="6"]');
  assert(q("#winner").textContent.includes("cost"));
  q("[name=budget]").value = 0;
  click("#solve button");
  assert.equal(q("#inspect").options.length, 1);
  click("#adopt");
  assert(q(".scroll").textContent.includes("hit rate"));
  for (const page of [1, 2, 3, 4, 5, 0]) click('nav [data-id="' + page + '"]');
  action("rule");
  q("[name=target]").value = "800000";
  click("#rule button");
  click('nav [data-id="2"]');
  click("#scenarioForm button");
  action("task");
  click("#task button");
  action("edit");
  q("[name=status]").value = "Closed";
  click("#task button");
  assert(q(".case").textContent.includes("Closed"));
  click("#import");
  const data = await (
    await app.fetch(new Request("https://example.org/api/catalog"))
  ).json();
  const file = () => ({
    name: "Orders.csv",
    size: 500,
    text: async () =>
      "month,orders\n" +
      data.series.RSAFS.slice(0, -3)
        .map((v) => v.join(","))
        .join("\n"),
  });
  Object.defineProperty(q("#file"), "files", { value: [file()] });
  await q("#file").onchange();
  click("#commit");
  click("#rule button");
  assert(q("#content").textContent.includes("Orders"));
  assert.equal(errors.length, 0, errors.join());
  console.log("DOM workflow passed");

  click('nav [data-id="2"]');
  click("#scenarioForm button");
  action("task");
  click("#task button");
  assert(q(".case").textContent.includes("Waiting for observed"));
  click('nav [data-id="4"]');
  action("replace");
  const update = {
    name: "Orders.csv",
    size: 500,
    text: async () =>
      "month,orders\n" + data.series.RSAFS.map((v) => v.join(",")).join("\n"),
  };
  Object.defineProperty(q("#file"), "files", { value: [update] });
  await q("#file").onchange();
  click("#commit");
  click("#rule button");
  click('nav [data-id="3"]');
  assert(q(".case").textContent.includes("748,220"));
  console.log("Frozen outcome check passed");

  assert(validState(JSON.parse(localStorage.getItem("daymark-v3-guest"))));
  const saved = localStorage.getItem("daymark-v3-guest");
  click('nav [data-id="7"]');
  assert.match(q("#teamSpace").textContent, /Harbor Market/);
  assert(!q("#teamSpace").textContent.includes("Orders"));
  click('[data-demo="review"]');
  assert(!q("#teamSpace").textContent.includes("Orders"));
  click('[data-demo="share"]');
  assert.equal(localStorage.getItem("daymark-v3-guest"), saved);
  click('nav [data-id="0"]');
  click('nav [data-id="7"]');
  assert.equal(document.querySelectorAll(".demoCard").length, 4);
  click("#tour");
  assert(q("#demoMetric").value === "RSFSDP");
  click("#pickBase");
  assert.equal(q("#reported").textContent, "92,921 USD M");
  click("#demoLab");
  assert.equal(q("h1").textContent, "Forecast lab");
  assert.equal(localStorage.getItem("daymark-v3-guest"), saved);
  let report;
  const orig = URL.createObjectURL;
  URL.createObjectURL = (file) => {
    report = file;
    return "blob:sample";
  };
  window.HTMLAnchorElement.prototype.click = function () {};
  action("report");
  URL.createObjectURL = orig;
  const html = await report.text();
  assert.match(html, /Food service &amp; bar sales/);
  assert.match(html, /Walk-forward evaluation/);
  assert(!html.includes("<script") && !html.includes("Add shifts"));
  click('nav [data-id="5"]');
  action("loadBackup");
  const restore = async (text) => {
    Object.defineProperty(q("#restorePicker"), "files", {
      value: [{ size: text.length, text: async () => text }],
      configurable: true,
    });
    await q("#restorePicker").onchange({ target: q("#restorePicker") });
  };
  await restore("not json");
  assert(q("#applyBackup").disabled);
  const blank = {
    schema: 1,
    custom: [],
    jobs: [],
    plans: [],
    rules: {},
    events: [],
  };
  await restore(JSON.stringify(blank));
  click("#applyBackup");
  assert.equal(
    JSON.parse(localStorage.getItem("daymark-v3-guest")).jobs.length,
    0,
  );
  action("undo");
  click("#applyBackup");
  assert.equal(localStorage.getItem("daymark-v3-guest"), saved);
  assert.deepEqual(errors, []);
  dom.window.close();
});
