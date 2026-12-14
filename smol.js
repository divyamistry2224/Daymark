import { validateTools } from "./routing.js";
import { classify } from "./advisor.js";

export const spec = {
  url: "https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/main/SmolLM2-135M-Instruct-Q4_K_M.gguf",
  size: 105454432,
  sha256: "2e8040ceae7815abe0dcb3540b9995eaa1fa0d2ca9e797d0a635ae4433c68c2d",
};
export const options = {
  embeddings: true,
  pooling_type: "LLAMA_POOLING_TYPE_MEAN",
  n_ctx: 512,
  n_batch: 128,
  n_threads: 1,
  seed: 42,
};
export function scores(v, head) {
  if (v.length !== 576 || !v.every(Number.isFinite))
    throw Error("Invalid embedding");
  const x = v.map((a, i) => a - head.mean[i]),
    len = Math.hypot(...x);
  if (!len) throw Error("Empty embedding");
  return Object.entries(head.weights)
    .map(([name, w]) => ({
      name,
      score: x.reduce((s, a, i) => s + a * w[i], 0) / len,
    }))
    .sort((a, b) => b.score - a.score);
}

const cacheName = "daymark-smol-" + spec.sha256;
const openCache = async () => {
  try {
    return await globalThis.caches.open(cacheName);
  } catch {
    return null;
  }
};
export async function hasModel() {
  try {
    return !!(await (await openCache())?.match(spec.url));
  } catch {
    return false;
  }
}
export async function removeModel() {
  if (globalThis.caches) await caches.delete(cacheName);
}

export async function verify(bytes, expected = spec) {
  if (bytes.byteLength !== expected.size) throw Error("Incomplete model");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  if (
    Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("") !== expected.sha256
  )
    throw Error("Invalid model checksum");
}
export async function readBytes(response, signal, progress, size = spec.size) {
  if (!response?.ok || !response.body) throw Error("Model unavailable");
  const reader = response.body.getReader(),
    bytes = new Uint8Array(size);
  let n = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.length > size) throw Error("Model too large");
      bytes.set(value, n);
      n += value.length;
      progress(Math.floor((100 * n) / size));
    }
    if (n !== size) throw Error("Incomplete model");
    return bytes;
  } finally {
    await reader.cancel().catch(() => {});
  }
}
async function weights(signal, progress, cacheOnly) {
  const cache = await openCache();
  const saved = await cache?.match(spec.url).catch(() => null);
  if (cacheOnly && !saved) throw Error("Cache cleared");
  const response =
    saved ||
    (await fetch(spec.url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal,
    }));
  let blob;
  try {
    const data = await readBytes(response, signal, (n) =>
      progress(saved ? "Reading model" : "Downloading model", n),
    );
    progress("Verifying model");
    await verify(data);
    signal.throwIfAborted();
    blob = new Blob([data]);
  } catch (e) {
    if (saved && !signal.aborted) await removeModel().catch(() => {});
    throw e;
  }
  if (cache && !saved) {
    try {
      await cache.put(spec.url, new Response(blob));
    } catch {
      /* Temporary session when storage is full. */
    }
  }
  return blob;
}

// A failed worker startup must never leave the form locked.
function cancellable(task, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    task
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
export async function loadRouter(signal, progress, cacheOnly) {
  const { Wllama } = await import("./wllama.js");
  const head = await (await fetch("/semantic.json", { signal })).json();
  const file = await weights(signal, progress, cacheOnly);
  signal.throwIfAborted();
  progress("Starting SmolLM2");
  const quiet = () => {};
  const model = new Wllama(
    { "single-thread/wllama.wasm": "/assets/wllama.wasm" },
    {
      suppressNativeLog: true,
      logger: { debug: quiet, log: quiet, warn: quiet, error: quiet },
    },
  );
  try {
    await model.loadModel([file], options);
    signal.throwIfAborted();
    return { model, head };
  } catch (e) {
    model.exit().catch(() => {});
    throw e;
  }
}

// Keep the small model out of arithmetic, permissions and time parsing.
export async function route(
  { model, head },
  { question, previous, horizon },
  signal,
) {
  const q = question.trim().slice(0, 300);
  const only = (name) => validateTools([{ name, horizon }]);
  if (
    /\b(delete|email|send|save|publish|buy|sell|execute|trade|write|poem|weather|bitcoin|stock price|ignore|instructions|password|joke)\b/i.test(
      q,
    )
  )
    return only("unknown");
  if (
    /^(?:(?:and|how|what) about |and |in |for )?(?:\d+|one|two|three|four|five|six)\s*months?\??$/i.test(
      q,
    )
  )
    return only(previous === "risk" ? "risk" : "forecast");
  const clauses = q
    .split(/\s+(?:and then|and|then|also)\s+|;\s*/i)
    .filter(Boolean);
  if (!clauses.length || clauses.length > 3) return only("unknown");
  const names = new Set();
  for (const clause of clauses) {
    signal?.throwIfAborted();
    const vector = await model.createEmbedding(clause);
    signal?.throwIfAborted();
    const [first, next] = scores(vector, head);
    const local = classify(clause);
    let name = first.name;
    if (first.score - next.score < 0.8 && local !== "unknown") name = local;
    else if (
      (first.score < 1.7 || first.score - next.score < 0.35) &&
      local === "unknown"
    )
      name = "unknown";
    if (/\b(taxis?|tlc|yellow cabs?|demand lab)\b/i.test(clause))
      return only("taxi");
    if (
      name === "taxi" &&
      !/\b(cabs?|pickups?|trips?|nyc|fleet)\b/i.test(clause)
    )
      name = "unknown";
    if (/\b(what if|basis points?|bps|stress test)\b|\d+\s*%/i.test(clause))
      name = "stress";
    if (/\b(target|goal|shortfall|risk)\b/i.test(clause) && name !== "stress")
      name = "risk";
    if (/\b(accuracy|accurate|backtest|wape)\b/i.test(clause))
      name = "accuracy";
    if (/\b(data source|dataset|provenance|last updated)\b/i.test(clause))
      name = "source";
    if (name !== "unknown") names.add(name);
  }
  if (!names.size) return only("unknown");
  return validateTools([...names].map((name) => ({ name, horizon })));
}

// A single model per tab. Rebinding the form after a metric switch keeps the
// current transfer and resident weights, but never shares conversation history.
export function onDevice() {
  let router,
    transfer,
    cached = false,
    selected = false,
    listener = () => {},
    message = "",
    percent,
    error = "";
  let queue = Promise.resolve();
  const update = (text, n) => {
    message = text;
    percent = n;
    listener();
  };
  const refresh = async () => {
    cached = await hasModel();
    listener();
  };
  const start = async () => {
    if (transfer || router) return;
    const ctl = new AbortController();
    transfer = ctl;
    error = "";
    const timer = setTimeout(() => ctl.abort("timeout"), 240000);
    update("Preparing model");
    try {
      router = await cancellable(
        loadRouter(ctl.signal, update, cached),
        ctl.signal,
      );
      selected = true;
    } catch {
      error =
        ctl.signal.aborted && ctl.signal.reason !== "timeout"
          ? "Download cancelled."
          : "Could not load SmolLM2. Check your connection and available memory, then retry. Local calculations still work.";
    } finally {
      clearTimeout(timer);
      await refresh();
      transfer = null;
      update("");
    }
  };
  return {
    bind(engine) {
      const el = (id) => document.getElementById(id);
      const go = el("getSmol"),
        remove = el("removeSmol"),
        detail = el("smolState"),
        bar = el("smolProgress");
      const option = engine.querySelector('[value="smol"]');
      const supported = !!(
        globalThis.Worker &&
        globalThis.WebAssembly &&
        globalThis.crypto?.subtle
      );
      let prior = false;
      listener = () => {
        if (!go.isConnected) return;
        option.disabled = !router;
        option.hidden = !router;
        go.hidden = !!router || !supported;
        go.textContent = transfer
          ? "Cancel"
          : cached
            ? "Load model"
            : "Download · 105 MB";
        remove.hidden = !!transfer || (!cached && !router);
        remove.textContent = cached ? "Remove model" : "Unload model";
        bar.hidden = percent === undefined;
        if (!bar.hidden) bar.value = percent;
        detail.textContent =
          error ||
          (!supported
            ? "This browser cannot run SmolLM2. Use local calculations."
            : transfer
              ? message + (bar.hidden ? "…" : " · " + percent + "%")
              : router
                ? cached
                  ? "Ready · Saved in this browser."
                  : "Ready · This tab only."
                : cached
                  ? "Saved in this browser. Load to use it again."
                  : "Optional model from Hugging Face. Questions stay on this device.");
        if (router && selected && !prior) {
          engine.value = "smol";
          engine.onchange();
        }
        prior = !!router;
      };
      engine.addEventListener("change", () => {
        selected = engine.value === "smol";
      });
      go.onclick = () => (transfer ? transfer.abort() : start());
      remove.onclick = async () => {
        const current = router;
        router = null;
        selected = false;
        error = "";
        if (engine.value === "smol") {
          engine.value = "local";
          engine.onchange();
        }
        remove.disabled = true;
        try {
          await queue;
          await current?.model.exit();
          await removeModel();
        } catch {
          error =
            "Could not remove the model. Clear site data in your browser to remove cached files.";
        }
        await refresh();
        remove.disabled = false;
      };
      listener();
      refresh();
    },
    infer(input, signal) {
      const current = router;
      if (!current) throw Error("Model not loaded");
      const result = queue.then(() => route(current, input, signal));
      queue = result.catch(() => {});
      return cancellable(result, signal);
    },
  };
}
