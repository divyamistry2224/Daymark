import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { benchmark } from "../series.js";
import { policy, scoreWindows } from "../monitor.js";
import { demandService } from "../demand.js";

const out = "dist/pages";
mkdirSync(out + "/workspace", { recursive: true });
mkdirSync(out + "/data", { recursive: true });
const read = (path) => readFileSync(path, "utf8");
const save = (path, content) => writeFileSync(out + "/" + path, content);
const json = (path, data) => save("data/" + path + ".json", JSON.stringify(data));
const root = "/Daymark/";
const source = "https://github.com/divyamistry2224/Daymark";
const asset = (content) => content
  .replace(/(["'`(])\/(workspace(?=[?"'`])|(?=[\w.-]+\.(?:js|css|svg|json)\b)|assets\/|(?=[#"'?`]))/g,
    (_, prefix, route) => prefix + root + (route === "workspace" ? "workspace/" : route))
  .replaceAll("/api/catalog", root + "data/catalog.json")
  .replaceAll("/api/demand", root + "data/demand.json")
  .replaceAll("/api/monitor", root + "data/monitor.json")
  .replaceAll("/api/", root + "unavailable/")
  .replaceAll('href="/source.zip"', 'href="' + source + '"')
  .replaceAll("Download source", "Source code");

const snapshot = JSON.parse(read("economic.json"));
json("catalog", snapshot);
json("demand", await demandService(new Request("https://example.com")).json());
json("monitor", {
  policy,
  signals: Object.entries(snapshot.series).map(([series, rows]) => ({
    series,
    period: rows.at(-1)[0],
    evaluated: snapshot.checked,
    attempted: snapshot.checked,
    ok: 0,
    reason: "Bundled snapshot",
    ...scoreWindows(benchmark(rows, 3).predictions),
  })),
});
save("index.html", asset(read("home.html")));
save("workspace/index.html", asset(read("index.html")));
for (const file of [
  "home.css", "home.js", "theme.css", "style.css", "mark.svg",
  "client.js", "capacity.js", "capacity.css", "insights.js", "recovery.js",
  "workspaces.js", "teamDemo.js", "teams.js", "planning.js", "validate.js",
  "series.js", "routing.js", "advisor.js", "smol.js",
]) {
  let content = read(file);
  if (file === "client.js") {
    content = content.replace("const scope = await account();", 'const scope = "device";')
      .replace('btn("refresh", "Refresh", m.id, "chip")', '""');
    content = content.replace(/fetch\("\/api\/workspace"\)(?=\s*\.then)/, 'Promise.reject(new Error("Local workspace"))');
  }
  save(file, asset(content));
}
cpSync("assets", out + "/assets", { recursive: true });
cpSync("releases/semantic.json", out + "/semantic.json");
cpSync("node_modules/@wllama/wllama/esm/index.min.js", out + "/wllama.js");
cpSync("node_modules/@wllama/wllama/esm/single-thread/wllama.wasm", out + "/assets/wllama.wasm");
save(".nojekyll", "");
