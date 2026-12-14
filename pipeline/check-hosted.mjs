// Only request the Worker's fixed public series. No write key is needed.
import { sources } from "../series.js";
import { fingerprint } from "../ledger.js";

const origin = "https://daymark.divyamistry2224-642.workers.dev/api/";
async function get(path) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error("HTTP " + response.status);
  return response.json();
}
const ids = Object.keys(sources);
const results = new Map();
async function check(id) {
  try {
    const feed = await get("feed/" + id);
    if (!feed.live || !feed.verified || !feed.via ||
        !(Date.parse(feed.checked) >= Date.now() - 26 * 3600000) ||
        feed.digest !== await fingerprint(feed.rows))
      throw Error("No recent verified release");
    results.set(id, feed);
    console.log(id, feed.via, feed.checked, feed.rows.at(-1)[0], feed.verified);
  } catch (error) {
    console.error(id, error.message);
    process.exitCode = 1;
  }
}
for (let i = 0; i < ids.length; i += 3) await Promise.all(ids.slice(i, i + 3).map(check));
const report = await get("monitor");
for (const [id, feed] of results) {
  const item = report.signals.find((row) => row.series === id);
  if (!item?.ok || item.digest !== feed.digest || item.items.length !== 12)
    throw Error("Missing or mismatched monitoring entry for " + id);
}
console.log(results.size + "/" + ids.length + " fresh sources with matching backtests");
