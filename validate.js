import { monthKey, sources } from "./series.js";
export function validState(s) {
  try {
    if (
      !s ||
      s.schema !== 1 ||
      !Array.isArray(s.jobs) ||
      !Array.isArray(s.custom) ||
      !Array.isArray(s.events) ||
      !Array.isArray(s.plans) ||
      Object.getPrototypeOf(s.rules) !== Object.prototype ||
      s.custom.length > 100 ||
      s.events.length > 150
    )
      return false;
    const str = (v) => typeof v === "string" && v.length < 4000;
    const finite = Number.isFinite,
      period = (v) => str(v) && v.length === 7 && Number.isFinite(monthKey(v));
    const ids = new Set(Object.keys(sources)),
      uuid = (x) => typeof x === "string" && /^[a-f0-9-]{36}$/.test(x);
    const unique = (rows) =>
      new Set(rows.map((r) => r.id)).size === rows.length;
    if (!unique(s.jobs) || !unique(s.plans)) return false;
    for (const m of s.custom) {
      if (
        !uuid(m.id) ||
        ids.has(m.id) ||
        ![m.name, m.sector, m.unit, m.checked].every(str) ||
        !/^\d{4}-\d{2}-\d{2}T/.test(m.checked) ||
        !Number.isFinite(Date.parse(m.checked)) ||
        m.provider ||
        !Array.isArray(m.rows) ||
        m.rows.length < 36 ||
        m.rows.length > 600
      )
        return false;
      ids.add(m.id);
      if (
        !m.rows.every(
          (p, i) =>
            Array.isArray(p) &&
            p.length === 2 &&
            period(p[0]) &&
            finite(p[1]) &&
            Math.abs(p[1]) <= 1e14 &&
            (!i || monthKey(p[0]) - monthKey(m.rows[i - 1][0]) === 1),
        )
      )
        return false;
    }
    const rule = (r) =>
      finite(r.target) &&
      Math.abs(r.target) <= 1e14 &&
      ["above", "below"].includes(r.dir);
    for (const [id, r] of Object.entries(s.rules))
      if (
        !ids.has(id) ||
        !rule(r) ||
        !Number.isInteger(r.h) ||
        r.h < 1 ||
        r.h > 6
      )
        return false;
    const logs = (arr) =>
      Array.isArray(arr) &&
      arr.every((v) => Array.isArray(v) && v.length === 2 && v.every(str));
    const plan = (p) =>
      uuid(p.id) &&
      ids.has(p.key) &&
      str(p.name) &&
      rule(p) &&
      period(p.end) &&
      [p.base, p.expected, p.cost].every(finite);
    return (
      logs(s.events) &&
      s.plans.every(
        (p) =>
          plan(p) &&
          finite(p.gap) &&
          finite(p.delivery) &&
          (p.simulation === undefined || finite(p.simulation?.rate)),
      ) &&
      s.jobs.every(
        (j) =>
          plan(j) &&
          [j.note, j.owner, j.due].every(str) &&
          /^\d{4}-\d\d-\d\d$/.test(j.due) &&
          ["Planned", "In progress", "Closed"].includes(j.status) &&
          logs(j.history),
      )
    );
  } catch {
    return false;
  }
}
