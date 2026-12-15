import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { readEnv } from "./env";

/**
 * Optional disk persistence for the Solana coin map (CoinGecko id -> mint). METADATA ONLY: never prices, pools or quotes.
 * Active only when DATA_DIR is set (a Railway volume mount); otherwise everything stays in memory. The file is validated
 * on read and replaced atomically on write, so a corrupt or partial file is ignored instead of served.
 */
const FileShape = z.object({ v: z.literal(1), at: z.number().int().positive(), entries: z.array(z.tuple([z.string().min(1).max(200), z.string().min(32).max(44)])).min(1).max(100_000) });

export function coinMapPersistence(dir: string | null | undefined = readEnv().dataDir) {
  if (!dir) return undefined;
  const file = path.join(dir, "coin-map-solana.json");
  return {
    read(): { value: Map<string, string>; at: number } | null {
      let raw: string;
      try { raw = readFileSync(file, "utf8"); } catch { return null; } // no file yet
      const p = FileShape.safeParse(JSON.parse(raw));
      return p.success ? { value: new Map(p.data.entries), at: p.data.at } : null;
    },
    write(value: Map<string, string>, at: number) {
      mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ v: 1, at, entries: [...value] }));
      renameSync(tmp, file);
    },
  };
}
