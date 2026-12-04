import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const FIX = join(fileURLToPath(new URL(".", import.meta.url)), "../../fixtures");

/** Stable key for an RPC request: method + params with sorted object keys. */
export function rpcKey(method: string, params: unknown): string {
  const norm = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(norm) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, norm(x)])) : v;
  return `${method} ${JSON.stringify(norm(params ?? []))}`;
}

export type Recording = Record<string, unknown>;

export function loadRecording(name: string): Recording {
  const p = join(FIX, name);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Recording) : {};
}

export function saveRecording(name: string, rec: Recording) {
  writeFileSync(join(FIX, name), JSON.stringify(rec));
}
