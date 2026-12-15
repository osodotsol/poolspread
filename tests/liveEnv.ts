import fs from "node:fs";
/** Test-only: load .env.local into process.env (values are never printed). */
export function loadLocalEnv() {
  try {
    const t = fs.readFileSync(".env.local", "utf8").replace(/^﻿/, "");
    for (const line of t.split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  } catch { /* no local env */ }
}
export const LIVE = process.env.LIVE === "1";
