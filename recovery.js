import { validState } from "./validate.js";
export const emptyState = () => ({
  schema: 1,
  jobs: [],
  custom: [],
  rules: {},
  plans: [],
  events: [],
});
export function parseBackup(raw) {
  if (typeof raw !== "string" || raw.length > 5000000)
    throw Error("Choose a Daymark JSON backup up to 5 MB.");
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw Error("This file is not valid JSON. Your workspace was not changed.");
  }
  if (!validState(data))
    throw Error(
      "Backup validation failed. Check the records and file version.",
    );
  return data;
}
export function deviceStore(storage, key) {
  const checkpoint = key + "-checkpoint";
  let base = null,
    broken = false,
    loaded = emptyState(),
    warning = "";
  try {
    base = storage.getItem(key);
    if (base !== null) loaded = parseBackup(base);
  } catch {
    broken = true;
    warning =
      base === null
        ? "Device storage unavailable. Download a backup before leaving."
        : "Saved data could not be read. The original is preserved. Open Settings to recover it.";
  }
  function assertCurrent() {
    if (storage.getItem(key) !== base)
      throw Error(
        "Another tab changed your workspace. Download your edits, then reload before continuing.",
      );
  }
  function write(next, mode = "edit") {
    if (!validState(next))
      throw Error(
        "Cannot save invalid records. Download your data for review.",
      );
    if (mode === "edit" && broken) throw Error(warning);
    assertCurrent();
    const raw = JSON.stringify(next);
    if (mode === "replace" && base !== null) storage.setItem(checkpoint, base);
    // Only replace the active key after the recovery copy is durable.
    assertCurrent();
    storage.setItem(key, raw);
    base = raw;
    broken = false;
    warning = "";
  }
  return {
    loaded,
    write,
    assertCurrent,
    get warning() {
      return warning;
    },
    get broken() {
      return broken;
    },
    get original() {
      return base;
    },
    previous() {
      try {
        return storage.getItem(checkpoint);
      } catch {
        return null;
      }
    },
    clear() {
      assertCurrent();
      storage.removeItem(checkpoint);
      storage.removeItem(key);
      base = null;
      broken = false;
      warning = "";
    },
  };
}
