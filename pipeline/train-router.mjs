import { Worker } from "node:worker_threads";
import fs from "node:fs";
import { resolveObjectURL } from "node:buffer";
import { Wllama } from "../node_modules/@wllama/wllama/esm/index.min.js";
globalThis.document = { baseURI: "https://localhost/" };
globalThis.Worker = class {
  constructor(url) {
    this.p = resolveObjectURL(url)
      .text()
      .then((s) => {
        const w = new Worker(
          `
 const {parentPort}=require('node:worker_threads')
 const wasm=require('node:fs').readFileSync('node_modules/@wllama/wllama/esm/single-thread/wllama.wasm')
 globalThis.postMessage=(m,t)=>parentPort.postMessage(m,t)
 globalThis.self=globalThis; self.location={href:"https://localhost/"}
 globalThis.fetch=async()=>new Response(wasm,{headers:{"content-type":"application/wasm"}})
 globalThis.WorkerGlobalScope=Object
 globalThis.process=undefined
 ` +
            s +
            `
 parentPort.on('message', data=>globalThis.onmessage({data}))
 `,
          { eval: true },
        );
        w.on("message", (data) => this.onmessage({ data }));
        w.on("error", (e) => {
          console.error(e);
          process.exit(1);
        });
        return w;
      });
  }
  postMessage(...args) {
    this.p.then((w) => w.postMessage(...args));
  }
  terminate() {
    this.p.then((w) => w.terminate());
  }
};
// The browser runtime uses an inline module worker. In this CLI the worker above
// runs only the locked npm package's glue and serves its bundled WASM from disk.
import { corpus } from "../advisor.js";
import { fit } from "./head.mjs";
import { options, verify, route } from "../smol.js";
const file = await fs.openAsBlob(process.argv[2]);
await verify(await file.arrayBuffer());
const llm = new Wllama(
  { "single-thread/wllama.wasm": "/assets/wllama.wasm" },
  { suppressNativeLog: true },
);
await llm.loadModel([file], options);
try {
  const rows = [];
  const taxi =
    "NYC taxi shifts|when is yellow cab demand highest|peak trips in new york|busy taxi periods|which shift has most pickups|TLC passenger demand|demand lab|how many cabs";
  for (const [label, questions] of Object.entries({ ...corpus, taxi }))
    for (const q of questions.split("|")) {
      rows.push({ label, v: await llm.createEmbedding(q) });
    }
  const head = fit(rows);
  fs.writeFileSync("releases/semantic.json", JSON.stringify(head));
  console.log("Training rows", rows.length);
  for (const split of ["validation", "test"]) {
    let total = 0,
      correct = 0;
    for (const [label, questions] of Object.entries(
      JSON.parse(fs.readFileSync("pipeline/" + split + ".json")),
    ))
      for (const question of questions) {
        const result = await route(
          { model: llm, head },
          { question, previous: "unknown", horizon: 3 },
        );
        total++;
        if (result[0].name === label) correct++;
        else console.log(question, label, result[0].name);
      }
    console.log(split, correct, total);
  }
} finally {
  await llm.exit();
}
