import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packs = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "packs.json"), "utf8"),
);

const MODULES = ["frame", "grammar", "logic", "rhetoric", "audit"];

export function modulePack(caseId, moduleId) {
  if (!MODULES.includes(moduleId)) return null;
  const pack = packs[caseId];
  const mod = pack?.modules?.[moduleId];
  if (!pack || !mod) return null;
  return { caseId, moduleId, short: pack.short, ...mod };
}
