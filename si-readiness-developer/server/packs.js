import packs from "./packs.json" with { type: "json" };

const MODULES = ["frame", "grammar", "logic", "rhetoric", "audit"];

export function modulePack(caseId, moduleId) {
  if (!MODULES.includes(moduleId)) return null;
  const pack = packs[caseId];
  const mod = pack?.modules?.[moduleId];
  if (!pack || !mod) return null;
  return { caseId, moduleId, short: pack.short, ...mod };
}
