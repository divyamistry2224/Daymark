import { createHash } from "node:crypto";
import { scoreDemand } from "./demand.js";
import {
  readFileSync as read,
  mkdirSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
const src = (p) => read(p, "utf8");
const modelText = src("releases/scorer.json"),
  reportText = src("releases/evaluation.json");
if (
  createHash("sha256").update(modelText).digest("hex") !==
  JSON.parse(reportText).scorerSha256
)
  throw Error("Release checksum mismatch");
scoreDemand();
const runtime = "node_modules/@wllama/wllama/esm/";
const files = {
  "/smol.js": src("smol.js"),
  "/wllama.js": src(runtime + "index.min.js"),
  "/semantic.json": src("releases/semantic.json"),
  "/licenses": src("THIRD_PARTY.md"),
  "/capacity.js": src("capacity.js"),
  "/capacity.css": src("capacity.css"),
  "/": src("home.html"),
  "/workspace": src("index.html"),
  "/mark.svg": src("mark.svg"),
  "/theme.css": src("theme.css"),
  "/home.css": src("home.css"),
  "/home.js": src("home.js"),
  "/style.css": src("style.css"),
  "/series.js": src("series.js"),
  "/planning.js": src("planning.js"),
  "/validate.js": src("validate.js").replace("./series.js", "/series.js"),
  "/insights.js": src("insights.js"),
  "/routing.js": src("routing.js"),
  "/advisor.js": src("advisor.js"),
  "/workspaces.js": src("workspaces.js"),
  "/teams.js": src("teams.js"),
  "/teamDemo.js": src("teamDemo.js"),
  "/recovery.js": src("recovery.js"),
  "/client.js": src("client.js"),
};
const media = Object.fromEntries(
  readdirSync("assets")
    .filter((f) => /\.(webp|woff2)$/.test(f))
    .map((f) => ["/assets/" + f, read("assets/" + f).toString("base64")]),
);
media["/assets/wllama.wasm"] = read(
  runtime + "single-thread/wllama.wasm",
).toString("base64");
const list = readdirSync(".").filter((f) =>
  /^[a-zA-Z0-9_.-]+\.(js|html|css|json|md)$/.test(f),
);
// Workers Builds serves the source archive directly from GitHub.
const zip64 = process.env.WORKERS_CI === "1" ? "" : execFileSync(
  "zip",
  [
    "-qr",
    "-",
    ...list,
    "docs/demand.png",
    "data/dataset.json",
    "data/sources.csv",
    "data/daymark-public.sqlite",
    "data/README.md",
    "pipeline",
    "releases",
    "mark.svg",
    "assets",
    ".github",
    "db",
    "drizzle",
    "drizzle.config.ts",
    "wrangler.jsonc",
    ".node-version",
    ".gitignore",
    ".env.example",
    "-x",
    "*/__pycache__/*",
    "*.pyc",
  ],
  {
    maxBuffer: 3e6,
  },
).toString("base64");
const code =
  "const weights=" +
  modelText +
  ";const evaluation=" +
  reportText +
  ";const files=" +
  JSON.stringify(files) +
  ";const media=" +
  JSON.stringify(media) +
  ';const zip64="' +
  zip64 +
  '";const economic=' +
  src("economic.json") +
  ";\n" +
  src("series.js").replaceAll("export ", "") +
  "\n" +
  [
    "demand.js",
    "validate.js",
    "ledger.js",
    "fred.js",
    "monitor.js",
    "routing.js",
    "cloud.js",
    "service.js",
  ]
    .map((file) =>
      src(file)
        .replace(/^import [^;]*;/gm, "")
        .replaceAll("export ", ""),
    )
    .join("\n") +
  "\n" +
  src("worker.js").replace(/^import [^;]*;/gm, "");
mkdirSync("dist/server", { recursive: true });
writeFileSync("dist/server/index.js", code);
