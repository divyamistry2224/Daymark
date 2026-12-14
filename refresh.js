// Explicit release command: no background writes, no partial snapshots.
import { readFile, writeFile, rename } from "node:fs/promises";
import { parseFeed, sources } from "./series.js";
import { differences, fingerprint } from "./ledger.js";
const old = JSON.parse(await readFile("economic.json", "utf8"));
const series = {},
  manifest = {};
for (const id of Object.keys(sources)) {
  const url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + id;
  const source = await fetch(url, { signal: AbortSignal.timeout(24000) });
  if (!source.ok) throw Error(id + " HTTP " + source.status);
  const rows = parseFeed(await source.text(), id);
  const changes = differences(old.series[id] || [], rows);
  manifest[id] = {
    url,
    digest: await fingerprint(rows),
    first: rows[0][0],
    last: rows.at(-1)[0],
    count: rows.length,
  };
  series[id] = rows;
  console.log(id, rows.length, changes);
  await new Promise((r) => setTimeout(r, 400));
}
if (process.argv.includes("--write")) {
  await writeFile(
    "economic.tmp",
    JSON.stringify({ checked: new Date().toISOString(), series, manifest }),
  );
  await rename("economic.tmp", "economic.json");
} else console.log("Dry run only. Pass --write to update the release.");
