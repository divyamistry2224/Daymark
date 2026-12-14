import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { teams, health } from "./teams.js";
import { openDatabase } from "./database.js";
import app from "./dist/server/index.js";
test("Hosted flow in simulated DOM: create, share, invite, feedback, billing status and monitoring", async (t) => {
  const dom = new JSDOM('<main id="root"></main>', {
    url: "https://test.example",
  });
  const DB = openDatabase(":memory:");
  t.after(() => {
    dom.window.close();
    DB.close();
  });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    FormData: dom.window.FormData,
    confirm: () => true,
  });
  globalThis.fetch = (path, opts = {}) =>
    app.fetch(
      new Request("https://test.example" + path, {
        ...opts,
        headers: {
          ...opts.headers,
          origin: "https://test.example",
          "oai-authenticated-user-id": "owner",
        },
      }),
      { DB },
    );
  const root = document.querySelector("main"),
    q = (s) => root.querySelector(s);
  const until = async (f) => {
    for (let i = 0; i < 100; i++) {
      if (f()) return;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw Error(root.textContent);
  };
  const tab = async (id, s) => {
    q('[data-id="' + id + '"]').click();
    await until(() => q(s));
  };
  const job = {
    name: "Increase shifts",
    end: "2026-11",
    target: 1234,
    expected: 555,
    status: "Planned",
    dir: "above",
    cost: 100,
    key: "RSAFS",
  };
  await teams(root, { jobs: [job], custom: [] }, () => {});
  q("[name=name]").value = "West";
  q("[name=alias]").value = "Owner";
  q("[data-op=create] button").click();
  await until(() => q("[data-op=share]"));
  q("[data-op=share] button").click();
  await until(() => q("[data-stage]"));
  assert.match(q(".case").textContent, /Increase shifts/);
  await tab("Members", "[data-op=invite]");
  q("[data-op=invite] button").click();
  await until(() => q(".teamnotice").textContent.includes("single-use"));
  await tab("Pilot", "[data-op=feedback]");
  q("[name=result]").value = "Completed";
  q("[name=score]").value = "4";
  q("[name=message]").value = "Sample test only";
  q("[data-op=feedback] button").click();
  await until(() => q("[data-team=withdraw]"));
  assert.match(root.textContent, /0 \/ 0 completed/);
  await tab("Billing", "article:nth-child(2)");
  await until(() => root.textContent.includes("Payments are off"));
  await health(root);
  assert.match(root.textContent, /Service health/);
});

import { createDemo } from "./teamDemo.js";
import snapshot from "./economic.json" with { type: "json" };
function demoSetup(t) {
  const dom = new JSDOM("<main></main>", {
    url: "https://test.example/workspace?team=demo",
  });
  const root = dom.window.document.querySelector("main");
  const mount = createDemo(snapshot.series);
  const q = (s) => root.querySelector(s);
  const click = (a) => q('[data-demo="' + a + '"]').click();
  const change = (s, val) => {
    const el = q(s);
    el.value = String(val);
    el.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  };
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (...args) => {
    calls.push(args);
    throw Error("Network access in sandbox");
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    assert.equal(calls.length, 0);
    assert.equal(dom.window.localStorage.length, 0);
    dom.window.close();
  });
  mount(root, true);
  return { root, q, click, change, mount };
}
test("Guest closes a real historical replay, switches tabs and resets the demo", (t) => {
  const { root, q, click, change, mount } = demoSetup(t);
  assert.equal(root.querySelectorAll(".demoCard").length, 3);
  assert.match(q(".demoTotals").textContent, /\$8,600/);
  assert.doesNotMatch(root.textContent, /92,921/);
  change('[data-move="0"]', 2);
  assert.match(root.textContent, /Reported · 92,921 USD M/);
  assert.match(q(".demoTotals").textContent, /2 closed/);
  click("Activity");
  assert.match(root.textContent, /Moved .*weekend staffing.*Closed/);
  mount(root, true);
  click("Board");
  assert.equal(q('[data-move="0"]').value, "2");
  click("reset");
  assert.equal(q('[data-move="0"]').value, "0");
  assert.match(q(".demoTotals").textContent, /1 closed/);
  click("Activity");
  assert.doesNotMatch(root.textContent, /Moved /);
});
test("Sample member roles restrict editing and only the owner can change access", (t) => {
  const { root, q, click, change } = demoSetup(t);
  change("#demoAs", 2);
  assert(!q("[data-move]") && !q("[data-demo=review]"));
  click("Members");
  assert(!q("[data-permission]"));
  change("#demoAs", 0);
  change('[data-permission="2"]', 0);
  change("#demoAs", 2);
  assert(!q("[data-permission]"));
  click("Board");
  assert(q("[data-move]") && q("[data-demo=review]"));
  change('[data-move="1"]', 2);
  click("Activity");
  assert.match(root.textContent, /Asha Patel/);
  click("reset");
  change("#demoAs", 2);
  assert(!q("[data-move]"));
});
test("Review, cancel and share sample summaries without duplication or remote writes", (t) => {
  const { root, q, click, change, mount } = demoSetup(t);
  click("review");
  change("#demoDraft", 4);
  assert.match(q("#demoSummary").textContent, /production review/);
  click("cancel");
  assert.equal(root.querySelectorAll(".demoCard").length, 3);
  click("review");
  click("share");
  assert.equal(root.querySelectorAll(".demoCard").length, 4);
  assert.match(q(".demoTotals").textContent, /\$9,950/);
  click("review");
  assert.equal(q("#demoDraft").options.length, 1);
  click("share");
  assert(!q("[data-demo=review]"));
  assert.match(q(".demoTotals").textContent, /\$13,150/);
  mount(root, false);
  assert(q('a[href="/workspace?team=mine"]'));
  assert(!q('a[href="/signin-with-chatgpt"]'));
});
