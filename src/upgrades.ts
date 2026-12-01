import type { Config } from "./config";

/**
 * The robot's upgrades (#135, design-notes 4.4). Each part gives one upgrade, always the same
 * one: part n gives UPGRADES[n]. Added capacity (plates, cells, rack slots) arrives full;
 * nothing else is restored. The values are placeholders in `config.upgrades`.
 */
export const UPGRADES = ["armour", "energy", "rack", "turret", "countermeasures", "grid"] as const;

export type Upgrade = (typeof UPGRADES)[number];

/** The part after the upgrades: the signal decoder (#126), which reads the machines' messages. */
export const DECODER_PART = UPGRADES.length;

/** Short names for the name bar, where every upgrade is listed and the held ones lit. */
export const UPGRADE_LABELS: Record<Upgrade, string> = {
  armour: "ARMOUR",
  energy: "ENERGY",
  rack: "RACK",
  turret: "TURRET",
  countermeasures: "COUNTER",
  grid: "GRID",
};

/** What a part gives, shown as it is collected. */
export function partDescription(part: number, cfg: Config): string {
  const upgrade = upgradeOf(part);
  if (upgrade === undefined) return "SIGNAL DECODER";
  const u = cfg.upgrades;
  switch (upgrade) {
    case "armour":
      return `ARMOUR +${u.armourPlates} PLATES`;
    case "energy":
      return `ENERGY +${u.energyCells} CELLS`;
    case "rack":
      return `MISSILE RACK +${u.rackSlots}`;
    case "turret":
      return "TURRET: FASTER, FOUR GUNS";
    case "countermeasures":
      return "COUNTERMEASURES: JAMMING RESISTED";
    case "grid":
      return "GRID DISABLE: LONGER, SOONER";
  }
}

/** The upgrade a part gives; undefined for the decoder. */
export function upgradeOf(part: number): Upgrade | undefined {
  return UPGRADES[part];
}

/** Whether the robot has the signal decoder (#126). */
export function hasDecoder(parts: readonly number[]): boolean {
  return parts.includes(DECODER_PART);
}

/** Whether the robot holds an upgrade: whether it has collected that upgrade's part. */
export function holds(parts: readonly number[], upgrade: Upgrade): boolean {
  return parts.includes(UPGRADES.indexOf(upgrade));
}

let cached: { cfg: Config; parts: readonly number[]; result: Config } | null = null;

/**
 * The settings for a missile flight and an attack, with the robot's turret and countermeasures
 * applied. The dashboard reads its own upgraded values from the world (dashboard.ts). Cached on
 * the parts array, which is replaced, never changed, when a part is collected.
 */
export function withUpgrades(cfg: Config, parts: readonly number[]): Config {
  if (cached && cached.cfg === cfg && cached.parts === parts) return cached.result;
  const u = cfg.upgrades;
  let result = cfg;
  if (holds(parts, "turret")) {
    result = {
      ...result,
      defence: { ...result.defence, turnRateDegreesPerSecond: u.turnRateDegreesPerSecond, guns: u.guns, fireIntervalSeconds: u.fireIntervalSeconds },
    };
  }
  if (holds(parts, "countermeasures")) {
    const j = result.jammer;
    result = {
      ...result,
      jammer: { ...j, spellSecondsMin: j.spellSecondsMin * u.jamSpellScale, spellSecondsMax: j.spellSecondsMax * u.jamSpellScale, maxLevel: u.jamMaxLevel },
    };
  }
  cached = { cfg, parts, result };
  return result;
}
