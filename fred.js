import { parseFeed, shiftMonth } from "./series.js";
import { fingerprint } from "./ledger.js";

// Only monthly series for which the Worker has seen upstream HTTP 520s.
export const fredIds = ["FEDFUNDS", "GS10", "HOUST", "INDPRO", "RSAFS", "RSFSDP"];
export const fredUrl = (id) =>
  "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + id;

export async function validateFredRelease(id, release, baseline, now = Date.now()) {
  if (!fredIds.includes(id) || release?.id !== id || release.url !== fredUrl(id))
    throw Error("Unexpected FRED series");
  const time = Date.parse(release.checked);
  if (!Number.isFinite(time) || time > now + 60000 || now - time > 26 * 3600000)
    throw Error("Expired or invalid source check");
  if (typeof release.csv !== "string" || release.csv.length > 100000 ||
      !release.csv.startsWith("observation_date," + id + "\n"))
    throw Error("Invalid FRED CSV");
  const rows = parseFeed(release.csv, id);
  const month = new Date(time).toISOString().slice(0, 7);
  const last = rows.at(-1)[0];
  if (rows[0][0] !== baseline[0][0] || last < baseline.at(-1)[0] ||
      last < shiftMonth(month, -3) || last > month)
    throw Error("FRED coverage regressed or is out of date");
  if (await fingerprint(rows) !== release.digest) throw Error("FRED digest mismatch");
  return rows;
}
