import { execFileSync } from "node:child_process";
import { unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { experimental_readRawConfig } from "wrangler";

function run(args, capture = false) {
  return execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args], {
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
  });
}

export function publish(config, wrangler = run) {
  const binding = config.d1_databases.find((item) => item.binding === "DB");
  const name = binding.database_name;
  if (!name) throw new Error("Missing D1 database name");
  // Deploy-to-Cloudflare copies may already have a real binding. A direct
  // GitHub connection needs to resolve or provision it before migrations.
  const valid = (id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
    && /[1-9a-f]/i.test(id);
  if (!valid(binding.database_id)) {
    const lookup = () => JSON.parse(wrangler(["d1", "list", "--json"], true))
      .find((db) => db.name === name);
    let db = lookup();
    if (!db) {
      wrangler(["d1", "create", name, "--update-config=false"]);
      db = lookup();
    }
    if (!valid(db?.uuid)) throw new Error("Unable to resolve D1 database " + name);
    binding.database_id = db.uuid;
  }
  // Keep relative paths intact and use the same database for both operations.
  const file = ".daymark-deploy-" + randomUUID() + ".jsonc";
  writeFileSync(file, JSON.stringify(config), { flag: "wx", mode: 0o600 });
  try {
    wrangler(["d1", "migrations", "apply", "DB", "--remote", "--config", file]);
    wrangler(["deploy", "--config", file]);
  } finally {
    unlinkSync(file);
  }
}

if (import.meta.main) {
  publish(experimental_readRawConfig({ config: "wrangler.jsonc" }).rawConfig);
}
