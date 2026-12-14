import { fredIds, validateFredRelease } from "./fred.js";
import { demandService } from "./demand.js";
import { assistantRoute } from "./cloud.js";
import {
  mirrorPublic,
  verifiedSnapshot,
  persistObservation,
  monitorReport,
  publicCatalog,
  policy,
} from "./monitor.js";
import { teamService, systemHealth, recordRequest } from "./service.js";
import { validState } from "./validate.js";
import { archive, history, latestFeed, recordFeed } from "./ledger.js";
import {
  agencyRows,
  retailTotal,
  officialLink,
  sources,
  parseFeed,
  points,
  shiftMonth,
} from "./series.js";
import economic from "./economic.json" with { type: "json" };
const cache = new Map();
const reply = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { "cache-control": "private,no-store" },
  });
async function workspace(request, env) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user || !env.BUCKET)
    return reply({ error: "Cloud storage unavailable" }, 403);
  const key = "plans/" + encodeURIComponent(user) + "/workspace.json";
  if (request.method === "GET") {
    const blob = await env.BUCKET.get(key);
    return reply({
      version: blob?.etag || "",
      state: blob ? await blob.json() : null,
    });
  }
  if (
    request.method !== "PUT" ||
    request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("content-type") !== "application/json"
  )
    return reply({ error: "Invalid request" }, 403);
  if (+request.headers.get("content-length") > 1500000)
    return reply({ error: "Limit 1.5 MB" }, 413);
  const text = await request.text();
  if (text.length > 1500000)
    return reply({ error: "Workspace too large" }, 413);
  let state, version;
  try {
    ({ state, version } = JSON.parse(text));
  } catch {
    return reply({ error: "Malformed request" }, 400);
  }
  if (typeof version !== "string" || !validState(state))
    return reply({ error: "Invalid format" }, 400);
  const result = await env.BUCKET.put(key, JSON.stringify(state), {
    onlyIf: version ? { etagMatches: version } : { etagDoesNotMatch: "*" },
  });
  return result
    ? reply({ version: result.etag })
    : reply({ error: "Newer cloud copy exists. Restore before saving." }, 409);
}
async function readFred(id, baseline, checks) {
  const signal = AbortSignal.timeout(7500);
  let rows;
  // Retry a stale or incomplete full-series response with just our supported dates.
  for (const range of ["", "&cosd=2015-01-01"]) {
    const r = await fetch(
      "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + id + range,
      { signal, cf: { cacheTtl: 21600, cacheEverything: true } },
    );
    const check = { source: "FRED", status: r.status };
    checks.push(check);
    if (!r.ok) {
      if (r.status === 429 || r.status === 403)
        throw Error("Upstream rate or access limit");
      continue;
    }
    try {
      const candidate = parseFeed(await r.text(), id);
      check.months = candidate.length;
      check.period = candidate.at(-1)[0];
      check.first = candidate[0][0];

      if (
        candidate[0][0] !== baseline[0][0] ||
        candidate.at(-1)[0] < baseline.at(-1)[0] ||
        candidate.at(-1)[0] < economic.series[id].at(-1)[0]
      )
        continue;
      rows = candidate;
      break;
    } catch {
      check.reason = "Invalid monthly history";
    }
  }
  if (!rows) throw Error("Incomplete release");

  return rows;
}
// BLS v2 public data allows a maximum of ten years per anonymous request.
async function hospitalHistory(checks) {
  const signal = AbortSignal.timeout(6500);
  const id = "CES6562200001",
    end = new Date().getUTCFullYear();
  const table = [["month", id]];
  for (let from = 2015; from <= end; from += 9) {
    const through = Math.min(end, from + 8);
    const result = await fetch(
      "https://api.bls.gov/publicAPI/v2/timeseries/data/" +
        id +
        "?startyear=" +
        from +
        "&endyear=" +
        through,
      { signal, cf: { cacheTtl: 21600, cacheEverything: true } },
    );
    const check = { source: "BLS", from, through, status: result.status };
    checks.push(check);
    if (!result.ok) throw Error("BLS unavailable");
    const release = await result.json();
    if (release.status !== "REQUEST_SUCCEEDED")
      check.issue = /threshold|limit|maximum|quota/i.test(
        JSON.stringify(release.message),
      )
        ? "Quota"
        : "Request rejected";
    check.result =
      release.status === "REQUEST_SUCCEEDED" ? "success" : "unavailable";
    const data = release.Results?.series?.[0];
    if (
      release.status !== "REQUEST_SUCCEEDED" ||
      data?.seriesID !== id ||
      !Array.isArray(data.data)
    )
      throw Error("Missing BLS series");
    check.months = data.data.length;
    for (const r of data.data) {
      if (r.period === "M13") continue;
      if (
        !/^M(0[1-9]|1[0-2])$/.test(r.period) ||
        +r.year < from ||
        +r.year > through ||
        !(+r.value > 0)
      )
        throw Error("Bad BLS row");
      table.push([r.year + "-" + r.period.slice(1), String(r.value)]);
    }
  }
  const rows = points(table, 0, 1);
  checks.at(-1).period = rows.at(-1)[0];
  return rows;
}
// FRED also publishes a human-readable observation table. Require its exact
// series header and only accept a contiguous, complete set of monthly numbers.
function hospitalTable(html, id = "CES6562200001") {
  if (
    /<th[^>]*>\s*Series ID\s*<\/th>\s*<td[^>]*>\s*(\w+)\s*<\/td>/i.exec(
      html,
    )?.[1] !== id
  )
    throw Error("Series mismatch");
  const rows = [["month", "value"]];
  for (const [, day, value] of html.matchAll(
    /<th[^>]*>\s*(\d{4}-\d{2}-01)\s*<\/th>\s*<td[^>]*>\s*([^<]*)<\/td>/gi,
  )) {
    if (day >= "2015-01-01") rows.push([day, value.trim()]);
  }
  const extra =
    html.split('<div id="extra-rows">')[1]?.split("</div>")[0] || "";
  for (const [, day, value] of extra.matchAll(
    /#(\d{4}-\d{2}-01)\|\s*([+-]?[\d.]+)/g,
  ))
    if (day >= "2015-01-01") rows.push([day, value]);
  return points(rows, 0, 1);
}
// Filter the official BLS establishment employment file one chunk at a time.
async function hospitalFile(body) {
  const decoder = new TextDecoder();
  const rows = [["month", "value"]];
  let rest = "",
    bytes = 0;
  function consume(line) {
    if (!line.startsWith("CES6562200001")) return;
    const [code, year, period, value] = line.trim().split(/\s+/);
    if (code !== "CES6562200001" || period === "M13" || Number(year) < 2015)
      return;
    if (!/^M(0[1-9]|1[0-2])$/.test(period))
      throw Error("Unexpected BLS period");
    rows.push([year + "-" + period.slice(1), value]);
  }
  for await (const part of body) {
    bytes += part.byteLength;
    if (bytes > 16000000) throw Error("Oversized release");
    const lines = (rest + decoder.decode(part, { stream: true })).split("\n");
    rest = lines.pop();
    if (rest.length > 4096) throw Error("Invalid BLS data");
    for (const line of lines) consume(line);
  }
  consume(rest + decoder.decode());
  return points(rows, 0, 1);
}
function recentHospital(html, source, base, info, id = "CES6562200001") {
  const update = new Map();
  const put = (key, num) => {
    const n = Number(num.replaceAll(",", "").trim());
    if (!Number.isFinite(n) || n <= 0 || update.has(key))
      throw Error("Invalid payroll");
    update.set(key, n);
  };
  const monthly = (name, year) => {
    const i = "jan feb mar apr may jun jul aug sep oct nov dec"
      .split(" ")
      .indexOf(name.slice(0, 3).toLowerCase());
    if (i < 0) throw Error("Invalid date");
    return year + "-" + String(i + 1).padStart(2, "0");
  };
  if (source === "BLS series") {
    if (
      !html.includes(">" + id + "</td>") ||
      !html.includes("Seasonally Adjusted")
    )
      throw Error("Identity");
    for (const [, year, block] of html.matchAll(
      /<th scope="row">(\d{4})<\/th>([\s\S]*?)<\/tr>/gi,
    )) {
      const cells = [...block.matchAll(/<td>(.*?)<\/td>/gi)];
      if (cells.length !== 12) throw Error("Incomplete calendar");
      cells.forEach(([, value], i) => {
        if (!value.includes("nbsp"))
          put(
            year + "-" + String(i + 1).padStart(2, "0"),
            value.replace(/\(P\)/gi, ""),
          );
      });
    }
  } else if (source === "BLS payroll report") {
    if (!html.includes('id="ces_table1.h.1.6">Seasonally adjusted</th>'))
      throw Error("Unknown units");
    const row =
      html
        .split(/<tr\b/i)
        .find((r) => r.split(/<\/tr>/i)[0].includes(">Hospitals</p>"))
        ?.split(/<\/tr>/i)[0] || "";
    for (const [, column, mon, year] of html.matchAll(
      /headers="ces_table1\.h\.1\.6" id="ces_table1\.h\.2\.(\d+)">([a-zA-Z]+)\.?<br\s*\/?>(\d{4})/gi,
    )) {
      const value = row
        .split(" ces_table1.h.1.6 ces_table1.h.2." + column + '">')[1]
        ?.match(/^\s*<span class="datavalue">([0-9.,]+)<\/span>/);
      if (value) put(monthly(mon, year), value[1]);
    }
  } else {
    if (!html.includes("(" + id + ")")) throw Error("Identity");
    for (const [, mon, year, value] of html.matchAll(
      />([a-zA-Z]+) (\d{4}):&nbsp;<\/td>\s*<td[^>]*class="series-obs value">([\d.,]+)<\/td>/gi,
    ))
      put(monthly(mon, year), value);
  }
  const periods = [...update.keys()].sort();
  info.updated = periods.length;
  info.period = periods.at(-1);
  if (
    periods.length < 3 ||
    info.period < base.at(-1)[0] ||
    !update.has(base.at(-1)[0])
  )
    throw Error("No current release");
  for (
    let i = 1;
    i < (source === "BLS payroll report" ? 3 : periods.length);
    i++
  )
    if (shiftMonth(periods.at(-i - 1), 1) !== periods.at(-i))
      throw Error("Data gap");
  const merged = new Map(base);
  for (const [key, value] of update)
    if (key >= base[0][0]) merged.set(key, value);
  return points(
    [["month", "value"], ...[...merged].map(([d, v]) => [d, String(v)])],
    0,
    1,
  );
}

async function hospitalRelease(checks, baseline) {
  const id = "CES6562200001";
  const targets = [
    ["BLS series", "https://data.bls.gov/timeseries/" + id],
    ["FRED table", "https://fred.stlouisfed.org/data/" + id],
    [
      "BLS file",
      "https://download.bls.gov/pub/time.series/ce/ce.data.65a.EducationAndHealthCare.Employment",
    ],

    ["BLS payroll report", "https://www.bls.gov/news.release/empsit.t17.htm"],
    ["FRED observations", "https://fred.stlouisfed.org/series/" + id],
    ["BLS API", null],
  ];
  for (const [source, url] of targets) {
    const info = { source };
    try {
      let rows;
      if (url) {
        checks.push(info);
        const r = await fetch(url, {
          signal: AbortSignal.timeout(7500),
          cf: { cacheTtl: 21600, cacheEverything: true },
        });
        info.status = r.status;
        if (!r.ok) continue;
        rows =
          source === "BLS file"
            ? await hospitalFile(r.body)
            : source === "FRED table"
              ? hospitalTable(await r.text())
              : recentHospital(await r.text(), source, baseline, info);
      } else rows = await hospitalHistory(checks);
      info.months = rows.length;
      info.period = rows.at(-1)[0];
      if (
        rows[0][0] !== baseline[0][0] ||
        info.period < baseline.at(-1)[0] ||
        info.period < economic.series[id].at(-1)[0] ||
        rows.some(([, v]) => v <= 0)
      )
        continue;
      return { rows, via: source.startsWith("BLS") ? "BLS" : "FRED" };
    } catch (e) {
      info.reason = e.name === "TimeoutError" ? "Timeout" : "Invalid response";
    }
  }
  throw Error("Hospital history unavailable");
}

async function scheduledFred(id, checks, base, previous) {
  const info = { source: "FRED via GitHub Actions" };
  checks.push(info);
  try {
    const url = "https://raw.githubusercontent.com/divyamistry2224/Daymark/economic-data/fred.json";
    const response = await fetch(url, {
      redirect: "manual", // Reject 3xx below without following another origin.
      signal: AbortSignal.timeout(6000),
      cf: { cacheTtl: 300, cacheEverything: true },
    });
    info.status = response.status;
    if (!response.ok) throw Error("Scheduled release unavailable");
    const release = (await response.json())[id];
    const rows = await validateFredRelease(id, release, base);
    if (previous && Date.parse(release.checked) < Date.parse(previous))
      throw Error("Older check");
    info.period = rows.at(-1)[0];
    info.updated = rows.length;
    info.checked = release.checked;
    return { rows, via: info.source, checked: release.checked };
  } catch {
    info.reason = "Scheduled release unavailable, invalid or stale";
    throw Error("No fresh FRED release");
  }
}
async function officialRelease(id, checks, base, previous) {
  try {
    return { rows: await readFred(id, base, checks), via: "FRED" };
  } catch {}
  const bls =
    {
      USGOOD: "CES0600000001",
      USLAH: "CES7000000001",
      PAYEMS: "CES0000000001",
    }[id] || (id.startsWith("CES") ? id : null);
  const agency =
    ["RSGCS", "RSFSDP", "RSAFS"].includes(id)
      ? "Census"
      : ["IPG311S", "IPG2211A2N", "INDPRO"].includes(id)
        ? "Federal Reserve"
        : null;
  const urls = [
    ...(agency ? [[agency, officialLink(id, agency)]] : []),
    ...(agency === "Federal Reserve"
      ? [[agency, officialLink(id, agency).replace("/Revisions", "")]]
      : []),
    ...(bls ? [["BLS series", "https://data.bls.gov/timeseries/" + bls]] : []),
    ["FRED table", "https://fred.stlouisfed.org/data/" + id],
    ["FRED observations", "https://fred.stlouisfed.org/series/" + id],
  ];
  for (const [source, url] of urls) {
    const info = { source };
    checks.push(info);
    try {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(8000),
        cf: { cacheTtl: 21600, cacheEverything: true },
      });
      info.status = r.status;
      if (!r.ok) continue;
      const html = await r.text();
      let food;
      if (id === "RSAFS" && source === "Census") {
        info.component = officialLink("RSFSDP", "Census");
        const second = await fetch(info.component, {
          signal: AbortSignal.timeout(8000),
          cf: { cacheTtl: 21600, cacheEverything: true },
        });
        if (!second.ok) throw Error("Missing food service sales");
        food = await second.text();
      }
      const rows =
        source === agency
          ? (food !== undefined ? retailTotal(html, food) : agencyRows(id, html))
          : source === "FRED table"
            ? hospitalTable(html, id)
            : recentHospital(
                html,
                source,
                base,
                info,
                source === "BLS series" ? bls : id,
              );
      if (rows[0][0] !== base[0][0] || rows.at(-1)[0] < base.at(-1)[0])
        continue;
      return {
        rows,
        via:
          source === agency ? agency : source === "BLS series" ? "BLS" : "FRED",
      };
    } catch {
      info.reason = "Invalid source or coverage";
    }
  }
  if (fredIds.includes(id)) return scheduledFred(id, checks, base, previous);
  throw Error("Missing release");
}
function decodeAsset(data) {
  const raw = atob(data),
    bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
async function dispatch(request, env) {
  if (new URL(request.url).pathname === "/api/teams")
    return teamService(request, env);
  if (new URL(request.url).pathname === "/api/health")
    return systemHealth(env.DB);

  const url = new URL(request.url);
  const path =
    url.pathname === "/" &&
    (url.searchParams.has("demo") || url.searchParams.has("billing"))
      ? "/workspace"
      : url.pathname;
  if (path === "/api/demand") return demandService(request);
  if (path === "/api/assistant") return assistantRoute(request, env);
  if (path === "/api/workspace") return workspace(request, env);
  if (path.startsWith("/api/releases/")) {
    const parts = path.match(/^\/api\/releases\/([A-Z0-9]+)\/([a-f0-9]{64})$/);
    if (!parts || !Object.hasOwn(sources, parts[1]))
      return reply({ error: "Unknown release" }, 404);
    const [, id, digest] = parts;
    const snapshot = await verifiedSnapshot(env, id, digest);
    if (!snapshot) return reply({ error: "Release unavailable" }, 404);
    return Response.json(
      { series: id, digest, rows: snapshot.rows },
      {
        headers: {
          "content-disposition":
            'attachment; filename="Daymark-' +
            id +
            "-" +
            digest.slice(0, 10) +
            '.json"',
          "x-daymark-storage": snapshot.storage,
          "cache-control": "private,no-store",
        },
      },
    );
  }
  if (path.startsWith("/api/history/")) {
    const id = path.split("/").pop();
    if (!Object.hasOwn(sources, id))
      return reply({ error: "Unknown series" }, 404);
    try {
      return reply({ entries: await history(env.DB, id), enabled: !!env.DB });
    } catch {
      return reply({ error: "History unavailable" }, 503);
    }
  }
  if (path === "/api/catalog")
    return reply(await publicCatalog(env.DB, economic).catch(() => economic));
  if (path === "/api/monitor")
    return env.DB
      ? reply(await monitorReport(env.DB))
      : reply({ error: "Monitor unavailable" }, 503);
  if (path.startsWith("/api/feed/")) {
    const id = path.split("/").pop();
    if (!Object.hasOwn(sources, id))
      return reply({ error: "Unknown series" }, 404);
    if (request.method !== "GET") return reply({ error: "Read only" }, 405);
    let old = env.DB ? null : cache.get(id);
    if (!old)
      try {
        old = await latestFeed(env.DB, id);
      } catch {}
    if (
      old &&
      old.via &&
      old.rows.at(-1)[0] >= economic.series[id].at(-1)[0] &&
      Date.now() - Date.parse(old.checked) < 6 * 3600000
    ) {
      if (
        env.DB &&
        !(await env.DB.prepare(
          "SELECT status FROM model_scores WHERE series=? AND digest=? AND policy=?",
        )
          .bind(id, old.digest, policy)
          .first())
      )
        await persistObservation(
          env.DB,
          id,
          old.rows,
          old.rows,
          old.checked,
          old.via,
          old.verified || old.rows.length,
        );
      const mirrored = await mirrorPublic(env.BUCKET, id, old).catch(
        () => false,
      );
      return reply({ ...old, cached: true, mirrored });
    }
    if (old && old.rows.at(-1)[0] < economic.series[id].at(-1)[0]) old = null;
    const checks = [];
    let phase = "FRED";
    try {
      const baseline = old?.rows || economic.series[id];
      let rows, sourceTime,
        via = "FRED";
      if (id === "CES6562200001") {
        phase = "Hospital releases";
        try {
          ({ rows, via } = await hospitalRelease(checks, baseline));
        } catch {
          phase = "FRED";
          rows = await readFred(id, baseline, checks);
        }
      } else ({ rows, via, checked: sourceTime } =
        await officialRelease(id, checks, baseline, old?.checked));
      phase = "Archive";
      const attempted = new Date().toISOString();
      const checked = sourceTime || attempted;
      const verified = checks.at(-1)?.updated || rows.length;
      const saved = await persistObservation(
        env.DB,
        id,
        rows,
        baseline,
        checked,
        via,
        verified,
        "",
        attempted,
      );
      const value = {
        ...saved,
        rows,
        checked,
        via,
        verified,
        checks,
        live: true,
      };
      value.mirrored = await mirrorPublic(env.BUCKET, id, value).catch(
        () => false,
      );
      if (!env.DB) cache.set(id, value);
      return reply(value);
    } catch (err) {
      const reason =
        err.name === "TimeoutError"
          ? "Timeout"
          : err.name === "TypeError"
            ? "Connection failed"
            : phase === "Archive"
              ? "Storage failed"
              : "Incomplete response";
      const prior = old?.rows || economic.series[id];
      if (phase === "Archive") throw err;
      await persistObservation(
        env.DB,
        id,
        prior,
        prior,
        new Date().toISOString(),
        phase,
        0,
        reason,
      );
      return reply({
        checks,
        phase,
        reason,
        rows: old?.rows || economic.series[id],
        checked: old?.checked || economic.checked,
        live: false,
      });
    }
  }
  if (path === "/source.zip")
    return new Response(
      Uint8Array.from(atob(zip64), (s) => s.charCodeAt(0)),
      {
        headers: {
          "content-type": "application/zip",
          "content-disposition": 'attachment; filename="Daymark.zip"',
        },
      },
    );
  if (path.startsWith("/assets/") && Object.hasOwn(media, path)) {
    return new Response(
      typeof Uint8Array.fromBase64 === "function"
        ? Uint8Array.fromBase64(media[path])
        : decodeAsset(media[path]),
      {
        headers: {
          "content-type": path.endsWith(".wasm")
            ? "application/wasm"
            : path.endsWith(".woff2")
              ? "font/woff2"
              : "image/webp",
          "cache-control": "public,max-age=86400",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }
  if (!Object.hasOwn(files, path))
    return new Response("Not found", { status: 404 });
  return new Response(files[path], {
    headers: {
      "Content-Type":
        (path.endsWith(".json")
          ? "application/json"
          : path === "/licenses"
            ? "text/plain"
            : path.endsWith(".svg")
              ? "image/svg+xml"
              : path.endsWith("js")
                ? "text/javascript"
                : path.endsWith("css")
                  ? "text/css"
                  : "text/html") + "; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        (path === "/workspace"
          ? "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' https://huggingface.co https://*.hf.co https://*.huggingface.co; "
          : "") +
        "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'",
    },
  });
}
export default {
  async fetch(request, env = {}, ctx) {
    const start = Date.now(),
      path = new URL(request.url).pathname;
    let response;
    try {
      response = await dispatch(request, env);
    } catch {
      response = reply({ error: "Service unavailable. Retry shortly." }, 503);
    }
    if (
      env.DB &&
      (/^\/api\/(catalog|workspace|teams)$/.test(path) ||
        path.startsWith("/api/feed/"))
    ) {
      const fallback =
        path.startsWith("/api/feed/") &&
        response.ok &&
        !(await response.clone().json()).live;
      const task = recordRequest(
        env.DB,
        path,
        response.status,
        Date.now() - start,
        fallback,
      ).catch(() => console.warn("Metrics storage unavailable"));
      if (ctx?.waitUntil) ctx.waitUntil(task);
      else await task;
    }
    return response;
  },
};
