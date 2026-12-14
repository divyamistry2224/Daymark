import { test, expect } from "@playwright/test";
async function go(page, label) {
  const select = page.locator("#mobileMenu");
  if (await select.isVisible()) await select.selectOption({ label });
  else await page.locator("nav").getByText(label).click();
}
test.beforeEach(async ({ page }) => {
  await page.route("**/api/feed/*", (r) =>
    r.fulfill({ json: { live: false } }),
  );
  await page.goto("/workspace");
  await expect(page.locator("h1")).toHaveText("Operations overview");
});
test("metric graphics and keyboard inspection", async ({ page }, testInfo) => {
  await expect(page.locator(".tile")).toHaveCount(185);
  await page.getByRole("button", { name: "36M" }).click();
  await expect(page.locator(".probe")).toHaveCount(39);
  await page.locator(".probe").last().focus();
  await expect(page.locator("#readout")).toContainText("Forecast");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: testInfo.outputPath("overview.png"),
    fullPage: true,
  });
});
test("solver to saved action survives reload", async ({ page }) => {
  await go(page, "Optimizer");
  await page.locator("#adopt").click();
  await page.getByText("Create action").first().click();
  await page.getByText("Save action").click();
  await page.reload();
  await go(page, "Action board");
  await expect(page.locator(".case")).toHaveCount(1);
});
test("CSV with a repeated month is blocked", async ({ page }) => {
  await page.locator("#import").click();
  await page.locator("#file").setInputFiles({
    name: "duplicates.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("date,value\n" + "2020-01,4\n".repeat(36)),
  });
  await expect(page.locator("#preview")).toContainText("Duplicate");
  await expect(page.locator("#commit")).toBeDisabled();
});
test("Demo shows a withheld observation and opens the right forecast", async ({
  page,
}) => {
  await page.goto("/?demo=RSFSDP");
  await page.locator("#pickModel").click();
  await expect(page.locator("#reported")).toContainText("92,921");
  await page.locator("#demoLab").click();
  await expect(page.locator("#metric")).toHaveValue("RSFSDP");
  const wait = page.waitForEvent("download");
  await page.getByRole("button", { name: "Report" }).click();
  expect((await wait).suggestedFilename()).toMatch(
    /^Daymark-forecast-.*\.html$/,
  );
});
test("Homepage to selected forecast and back", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".signal")).toHaveCount(4);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.locator('[data-series="HOUST"]').click();
  await expect(page.locator("#series")).toHaveValue("HOUST");
  await page.locator("#lab").click();
  await expect(page.locator("#metric")).toHaveValue("HOUST");
  await expect(page.locator("h1")).toHaveText("Forecast lab");
  await page.locator(".brand").click();
  await expect(page.locator("#intro")).toBeVisible();
});
test("Guest team demo can close an action and switch perspectives", async ({
  page,
}, info) => {
  await page.route("**/api/teams", (r) =>
    r.fulfill({ status: 401, json: { error: "Sign in" } }),
  );
  await page.goto("/workspace?team=demo");
  await expect(page.locator(".demoCard")).toHaveCount(3);
  await page.screenshot({ path: info.outputPath("team.png"), fullPage: true });
  await page.locator('[data-move="0"]').selectOption("2");
  await expect(page.locator("#teamSpace")).toContainText(
    "Reported · 92,921 USD M",
  );
  await page.locator("#demoAs").selectOption("2");
  await expect(page.locator("[data-move]")).toHaveCount(0);
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.locator('[data-move="0"]')).toHaveValue("0");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
test("Landing page and catalog in Chromium", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.locator("#signals a")).toHaveCount(4);
  await page.evaluate(() => document.fonts.ready);
  await page.locator("#intro").evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished));
  });
  await page.screenshot({ path: info.outputPath("home.png") });
});
test("Industry workflow, cost comparison and forecast link", async ({
  page,
}, info) => {
  await page.goto("/workspace?industry=retail");
  await expect(page.locator("#calculated")).toContainText("$39,200");
  await page.locator("#comparePlan").click();
  await page.locator("[name=f1]").fill("10600");
  await expect(page.locator("#calculated")).toContainText("-$2,800");
  const file = page.waitForEvent("download");
  await page.locator("#industryExport").click();
  expect((await file).suggestedFilename()).toBe("Daymark-retail-plan.txt");
  for (const sector of [
    "retail",
    "healthcare",
    "logistics",
    "manufacturing",
    "finance",
  ]) {
    await page.locator('[data-industry="' + sector + '"]').click();
    await expect(page.locator(".industrySignals button")).toHaveCount(3);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: info.outputPath(sector + ".png"),
      fullPage: true,
    });
  }
  await page.locator('[data-signal="GS10"]').click();
  await page.getByRole("button", { name: "Ask assistant" }).click();
  await expect(page.locator("#metric")).toHaveValue("GS10");
  await page.locator("[data-ask]").filter({ hasText: "50 bps" }).click();
  await expect(page.locator(".askReply")).toContainText("50 basis point");
});
test("Assistant answers grounded questions and clears conversation", async ({
  page,
}, info) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/workspace?assistant=1&series=RSFSDP");
  await expect(page.locator("#metric")).toHaveValue("RSFSDP");
  await page.locator("#question").fill("Forecast six months ahead");
  await page.locator("#askForm button").click();
  await expect(page.locator(".askReply")).toContainText("6-month forecast");
  await page.getByText("Will we hit our target?", { exact: true }).click();
  await expect(page.locator(".askReply").last()).toContainText("Apr 2027");
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.screenshot({
    path: info.outputPath("assistant.png"),
    fullPage: true,
  });
  await page.locator("#question").fill("How accurate was it?");
  await page.locator("#question").press("Enter");
  await expect(page.locator(".askReply").last()).toContainText("held-out");
  await page.locator("#clearChat").click();
  await expect(page.locator(".askReply")).toHaveCount(0);
  await page.locator("#metric").selectOption("GS10");
  await expect(page.locator(".askContext")).toContainText("Treasury");
  expect(errors).toEqual([]);
});
test("Workspace navigation stays readable and leads to the correct views", async ({
  page,
}, info) => {
  const mobile = info.project.name === "phone";
  const menu = page.locator("#mobileMenu");
  if (mobile) {
    await expect(menu).toBeVisible();
    await expect(page.locator("aside nav")).toBeHidden();
    expect(
      await menu.evaluate(
        (el) =>
          el.getBoundingClientRect().left >
          document.querySelector(".brand").getBoundingClientRect().right,
      ),
    ).toBeTruthy();
  } else {
    await expect(menu).toBeHidden();
    expect(
      await page
        .locator("nav button")
        .evaluateAll((nodes) =>
          nodes.every((el) => el.scrollWidth <= el.clientWidth),
        ),
    ).toBeTruthy();
  }
  await go(page, "Industries");
  await expect(page.locator("#industryForm")).toBeVisible();
  await go(page, "Assistant");
  await expect(page.locator("#askForm")).toBeVisible();
  if (mobile) await expect(menu).toHaveValue("9");
  await page.screenshot({
    path: info.outputPath("welcome.png"),
    fullPage: true,
  });
});
test("Decision brief and historical errors download", async ({
  page,
}, info) => {
  await expect(page.locator(".decisionBar")).toContainText("Decision brief");
  await page.getByRole("button", { name: "Backtest", exact: true }).click();
  await expect(page.locator(".auditScores")).toContainText("Model WAPE");
  await expect(page.locator(".evidenceChart tbody tr")).toHaveCount(12);
  const wait = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download results" }).click();
  expect((await wait).suggestedFilename()).toMatch(/^Daymark-errors-.*.csv$/);
  await page.screenshot({
    path: info.outputPath("backtest.png"),
    fullPage: true,
  });
  await page.locator('[data-id="outlook"]').click();
  await expect(page.locator(".heroGraph .plot")).toBeVisible();
});
test("Data studio can locate and filter the hospital feed", async ({
  page,
}, info) => {
  await page.goto("/workspace?data=1");
  const search = page.locator("#sourceSearch");
  await search.fill("hospital");
  await expect(page.locator(".registry tbody tr:visible")).toHaveCount(2);
  await search.fill("hospital employment");
  await expect(page.locator(".registry tbody tr:visible")).toHaveCount(1);
  await page.locator('[data-filter="Private"]').click();
  await expect(page.locator(".registry tbody tr:visible")).toHaveCount(0);
  await page.locator('[data-filter="All"]').click();
  await expect(page.locator(".registry tbody tr:visible")).toHaveCount(1);
  await page.screenshot({
    path: info.outputPath("registry.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Hospital employment" }).click();
  await expect(page.locator("#metric")).toHaveValue("CES6562200001");
});
if (process.env.DAYMARK_LIVE === "1")
  test("Production healthcare checks the actual BLS or FRED feed", async ({
    page,
  }, info) => {
    await page.unroute("**/api/feed/*");
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/api/feed/CES6562200001"),
    );
    await page.goto("/workspace?industry=healthcare");
    const body = await (await response).json();
    expect(body.live).toBe(true);
    expect(body.rows.length).toBeGreaterThanOrEqual(143);
    await expect(
      page.locator('[data-signal="CES6562200001"] .origin'),
    ).toContainText("checked");
    await page.screenshot({
      path: info.outputPath("hospital.png"),
      fullPage: true,
    });
    await go(page, "Overview");
    await expect(page.locator("#metric")).toHaveValue("CES6562200001");
    await expect(page.locator(".feedStrip")).toContainText("checked");
    await expect(page.locator(".feedStrip")).toContainText(
      body.rows.length + " months",
    );
    for (const view of ["Outlook", "Backtest"]) {
      await page.getByRole("button", { name: view, exact: true }).click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath("hospital-" + view + ".png"),
        fullPage: true,
      });
    }
  });
test("Assistant composes two read-only tools", async ({ page }) => {
  await go(page, "Assistant");
  await page.getByText("Forecast and check accuracy", { exact: true }).click();
  const result = page.locator(".askReply");
  await expect(result).toContainText("forecast (3M) + accuracy (3M)");
  await expect(result).toContainText("held-out");
});
if (process.env.DAYMARK_LIVE === "1")
  test("Monitor reads live scores, filters and exports", async ({
    page,
  }, info) => {
    await page.goto("/workspace?monitor=1");
    await expect(page.locator("button.scoreRow")).toHaveCount(16);
    await expect(page.locator(".errorBars i")).toHaveCount(12);
    await page.screenshot({ path: info.outputPath("monitor.png") });
    await page.locator("#scoreFilter").selectOption("review");
    await expect(
      page.locator("button.scoreRow .flag:not(.review)"),
    ).toHaveCount(0);
    await page.locator("#scoreFilter").selectOption("all");
    await page
      .locator("button.scoreRow")
      .filter({ hasText: "Hospital employment" })
      .click();
    await expect(page.locator(".driftCopy h2")).toHaveText(
      "Hospital employment",
    );
    await page.locator(".driftDetails summary").click();
    await expect(page.locator(".driftDetails tbody tr")).toHaveCount(12);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page
      .locator(".driftDetails")
      .screenshot({ path: info.outputPath("expanded.png") });
    const file = page.waitForEvent("download");
    await page.locator("#auditCSV").click();
    expect((await file).suggestedFilename()).toBe("Daymark-monitor.csv");
    await page.locator(".inspect").click();
    await expect(page.locator("#metric")).toHaveValue("CES6562200001");
  });
test("Homepage outlook works by keyboard and adapts to narrow screens", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator('[data-range="36"]').click();
  await expect(page.locator("[data-observation]")).toHaveCount(39);
  await page.locator("[data-observation]").last().focus();
  await expect(page.locator("#outlookGraph output")).toContainText("forecast");
  for (const width of [320, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      String(width),
    ).toBe(true);
  }
});

test("Demand lab scores, shift capacity, evidence downloads and assistant", async ({
  page,
}, info) => {
  await page.goto("/workspace?demand=1");
  await expect(page.locator(".dayBar")).toHaveCount(14);
  await page.locator("#methodChoice").selectOption("2");
  await page.locator("#shiftChoice").selectOption("1");
  const peak = page.locator(".shiftSummary strong").last();
  const units = await peak.textContent();
  await page.locator("#perVehicle").fill("0");
  await expect(page.locator("#exportShift")).toBeDisabled();
  await page.locator("#perVehicle").fill("9");
  await expect(peak).not.toHaveText(units);
  await page.screenshot({
    path: info.outputPath("demand.png"),
    fullPage: true,
  });
  const first = page.waitForEvent("download");
  await page.locator("#exportShift").click();
  expect((await first).suggestedFilename()).toBe("Daymark-shift-plan.csv");
  await page.locator(".runCard summary").first().click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const second = page.waitForEvent("download");
  await page.locator("#auditShifts").click();
  expect((await second).suggestedFilename()).toBe("Daymark-demand-test.csv");
  await page.getByRole("button", { name: "Ask assistant" }).click();
  await page
    .getByText("When is NYC taxi demand highest?", { exact: true })
    .click();
  await expect(page.locator(".askReply")).toContainText("LightGBM");
  await page.locator(".askReply button").click();
  await expect(page.locator(".dayBar")).toHaveCount(14);
});

test("SmolLM2 is opt-in and the calculator works after a failed download", async ({
  page,
}) => {
  const downloads = [],
    posts = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/assistant"))
      posts.push(r);
  });
  await page.route("https://huggingface.co/**", (r) => {
    downloads.push(r.request().url());
    return r.abort();
  });
  await page.goto("/workspace?assistant=1");
  await expect(page.locator("#engine")).toHaveValue("local");
  await expect(page.locator("#getSmol")).toBeVisible();
  expect(downloads).toHaveLength(0);
  await page.locator("#getSmol").click();
  await expect(page.locator("#smolState")).toContainText("Could not load", {
    timeout: 15000,
  });
  expect(downloads).toHaveLength(1);
  await page.getByText("Forecast 3 months ahead", { exact: true }).click();
  await expect(page.locator(".askReply")).toContainText("3-month forecast");
  expect(posts).toHaveLength(0);
});

if (process.env.DAYMARK_MODEL_TEST === "1") {
  test("Real SmolLM2 download, local inference, cache reuse and removal", async ({
    page,
  }, info) => {
    test.setTimeout(300000);
    const requests = [];
    page.on("console", (m) => {
      if (m.type() === "error")
        console.log(m.text().split("?")[0].slice(0, 160));
    });
    page.on("requestfailed", (r) =>
      console.log(new URL(r.url()).hostname, r.failure()?.errorText),
    );
    page.on("request", (r) => {
      if (
        r.method() === "POST" ||
        r.url().startsWith("https://huggingface.co/")
      )
        requests.push([r.method(), new URL(r.url()).pathname]);
    });
    await page.goto("/workspace?assistant=1");
    const status = page.locator("#smolState");
    await page.locator("#getSmol").click();
    await expect(status).toHaveText(/Ready|Could not load/, {
      timeout: 250000,
    });
    await expect(status).toContainText("Ready");
    await expect(page.locator("#engine")).toHaveValue("smol");
    await page
      .getByText("Forecast and check accuracy", { exact: true })
      .click();
    const reply = page.locator(".askReply").last();
    await expect(reply).toContainText("SmolLM2", { timeout: 30000 });
    await expect(reply).toContainText("held-out");
    await expect(reply).toContainText("month forecast");
    await page
      .locator("#question")
      .fill("What is our projected volume in two months?");
    await page.locator("#question").press("Enter");
    await expect(reply).toContainText("2-month forecast", { timeout: 30000 });
    await expect(reply).toContainText("SmolLM2");
    await page.screenshot({
      path: info.outputPath("local-ai.png"),
      fullPage: true,
    });
    await page.reload();
    await expect(page.locator("#getSmol")).toHaveText("Load model");
    await page.locator("#getSmol").click();
    await expect(status).toContainText("Ready", { timeout: 30000 });
    await page.locator("#removeSmol").click();
    await expect(page.locator("#engine")).toHaveValue("local");
    await expect(page.locator("#getSmol")).toContainText("Download");
    expect(
      requests.filter(
        ([method, path]) => method === "POST" && path === "/api/assistant",
      ),
    ).toHaveLength(0);
    expect(
      requests.filter(
        ([method, path]) => method === "GET" && path.includes(".gguf"),
      ),
    ).toHaveLength(1);
  });
}
