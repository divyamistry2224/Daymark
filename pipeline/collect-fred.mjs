// Fetch the official release outside the Worker network. Preserve source
// timestamps independently so that a partial outage cannot refresh stale data.
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { fredIds, fredUrl, validateFredRelease } from "../fred.js";
import { parseFeed } from "../series.js";
import { fingerprint } from "../ledger.js";
import seed from "../economic.json" with { type: "json" };

const path = process.argv[2];
const previous = JSON.parse(await readFile(path, "utf8"));
const result = {};
let successes = 0;
for (const id of fredIds) {
  const url = fredUrl(id);
  let baseline = seed.series[id];
  if (previous[id]) {
    const record = previous[id];
    baseline = await validateFredRelease(id, record, baseline, Date.parse(record.checked));
    result[id] = record;
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url + (attempt ? "&cosd=2015-01-01" : ""), {
        signal: AbortSignal.timeout(18000), redirect: "error",
      });
      if (!response.ok) throw Error("HTTP " + response.status);
      const checked = new Date().toISOString();
      const rows = parseFeed(await response.text(), id);
      const csv = ["observation_date," + id, ...rows.map(([m,v]) => m + "-01," + v)].join("\n");
      const entry = { id, url, checked, digest: await fingerprint(rows), csv };
      await validateFredRelease(id, entry, baseline);
      result[id] = entry;
      console.log(id, checked, rows.length, "months through", rows.at(-1)[0], entry.digest);
      successes++;
      break;
    } catch (error) {
      console.warn(id, error.message);
      if (attempt === 0) await pause(1500);
    }
  }
  await pause(500);
}
if (!successes) throw Error("No FRED releases available");
await writeFile(path, JSON.stringify(result) + "\n");
if (successes !== fredIds.length) {
  console.warn("::warning::Some FRED checks failed. Previous timestamps retained.");
}
