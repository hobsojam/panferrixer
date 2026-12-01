import { describe, expect, it } from "vitest";
import { updateApp, type AppState } from "../src/app";
import { config } from "../src/config";
import { createDashboardState, energyMax, gridDisableReady, isSuppressed, missileRack, networkOf, stepDashboard, worldFor, type DashboardState, type World } from "../src/dashboard";
import { createDefence, stepDefence } from "../src/defence";
import { createInitialState, jamLevel } from "../src/flight";
import type { Supply, Target } from "../src/local-map";
import { DECODER_PART, UPGRADES, holds, upgradeOf, withUpgrades, type Upgrade } from "../src/upgrades";

// Upgrades (#135, design-notes 4.4): each part gives one upgrade, always the same one. Added
// capacity arrives full; nothing else is restored.
const DT = 1 / 60;
const base = worldFor(config);
const u = config.upgrades;
const partFor = (upgrade: Upgrade) => UPGRADES.indexOf(upgrade);

/** A world of one ruined dome holding the given part and supplies, with the robot standing on it. */
function onRuin(part: number, supplies: Supply[] = [], over: Partial<DashboardState> = {}): { s: DashboardState; world: World } {
  const dome: Target = { col: 5, row: 5, kind: "dome", supplies, part, network: 1 };
  const world: World = { ...base, targets: [dome] };
  return { s: { ...createDashboardState(config), pos: { x: 5, y: 5 }, ruins: [0], ...over }, world };
}

function collect(part: number, supplies: Supply[] = [], over: Partial<DashboardState> = {}): DashboardState {
  const { s, world } = onRuin(part, supplies, over);
  return stepDashboard(s, [], DT, world).state;
}

describe("the set of upgrades", () => {
  it("has one upgrade for every part but the last, the decoder, each different", () => {
    expect(UPGRADES.length).toBe(config.localMap.partCount - 1);
    expect(DECODER_PART).toBe(config.localMap.partCount - 1);
    expect(upgradeOf(DECODER_PART)).toBeUndefined();
    expect(new Set(UPGRADES).size).toBe(UPGRADES.length);
  });

  it("each part always gives the same upgrade", () => {
    for (let part = 0; part < UPGRADES.length; part++) expect(upgradeOf(part)).toBe(UPGRADES[part]);
  });

  it("an upgrade is held once its part is collected", () => {
    const s = collect(partFor("rack"));
    expect(holds(s.parts, "rack")).toBe(true);
    expect(holds(s.parts, "armour")).toBe(false);
  });

  it("the part just collected is remembered with the time, for the message", () => {
    const s = collect(partFor("energy"), [], { time: 12 });
    expect(s.lastPart?.part).toBe(partFor("energy"));
    expect(s.lastPart?.at).toBeCloseTo(12 + DT, 9);
  });
});

describe("capacity upgrades", () => {
  it("armour adds whole plates at the ends of the arc, keeping the others in order", () => {
    const hpp = config.dashboard.hitsPerPlate;
    const start = createDashboardState(config).plates.map((p, i) => (i === 2 ? 1 : i === 5 ? 0 : p));
    const s = collect(partFor("armour"), [], { plates: start });
    expect(s.plates.length).toBe(start.length + u.armourPlates);
    expect(s.plates[0]).toBe(hpp);
    expect(s.plates[s.plates.length - 1]).toBe(hpp);
    // The plates already there keep their damage: nothing is restored.
    expect(s.plates.slice(1, 1 + start.length)).toEqual(start);
  });

  it("energy adds charged cells, and raises the bank's full mark", () => {
    const s = collect(partFor("energy"), [], { energyCells: 4.5 });
    // Less a step's drain.
    expect(s.energyCells).toBeCloseTo(4.5 + u.energyCells, 2);
    expect(energyMax(s, base)).toBe(config.dashboard.energyCells + u.energyCells);
  });

  it("the rack adds loaded slots, and raises the rack's full mark", () => {
    const s = collect(partFor("rack"), [], { missiles: 3 });
    expect(s.missiles).toBe(3 + u.rackSlots);
    expect(missileRack(s, base)).toBe(config.dashboard.missileRack + u.rackSlots);
  });

  it("no other part changes the gauges", () => {
    const start: Partial<DashboardState> = { energyCells: 5, missiles: 2 };
    for (const upgrade of ["turret", "countermeasures", "grid"] as const) {
      const s = collect(partFor(upgrade), [], start);
      expect(s.energyCells, upgrade).toBeCloseTo(5, 2);
      expect(s.missiles, upgrade).toBe(2);
      expect(s.plates, upgrade).toEqual(createDashboardState(config).plates);
    }
  });
});

describe("the grid upgrade", () => {
  const station = base.targets.find((t) => t.kind === "power")!;
  const network = networkOf(station);
  const choosing = (parts: number[]): DashboardState => ({
    ...createDashboardState(config),
    parts,
    mode: "targeting",
    purpose: "gridDisable",
    cross: { col: station.col, row: station.row },
    target: base.targets.indexOf(station),
  });

  it("keeps the shields down longer and is ready again sooner", () => {
    const plain = stepDashboard(choosing([]), ["activate"], DT, base).state;
    const fitted = stepDashboard(choosing([partFor("grid")]), ["activate"], DT, base).state;
    const between = { ...fitted, time: config.dashboard.suppressionSeconds + 1 };
    expect(isSuppressed({ ...plain, time: between.time }, network)).toBe(false);
    expect(isSuppressed(between, network)).toBe(true);
    expect(isSuppressed({ ...fitted, time: u.suppressionSeconds + 1 }, network)).toBe(false);
    const ready = u.gridDisableCooldownSeconds + 1;
    expect(gridDisableReady({ ...plain, time: ready })).toBe(false);
    expect(gridDisableReady({ ...fitted, time: ready })).toBe(true);
  });
});

describe("the turret upgrade", () => {
  it("leaves the settings alone without it", () => {
    expect(withUpgrades(config, [])).toBe(config);
  });

  it("turns faster and fires twice as often, from four guns", () => {
    const fitted = withUpgrades(config, [partFor("turret")]);
    expect(fitted.defence.guns).toBe(4);
    const turned = (cfg: typeof config) => stepDefence(createDefence(3, cfg), { yaw: 1, pitch: 0 }, false, DT, cfg).yaw - createDefence(3, cfg).yaw;
    expect(turned(fitted) / turned(config)).toBeCloseTo(u.turnRateDegreesPerSecond / config.defence.turnRateDegreesPerSecond, 5);
    const shots = (cfg: typeof config) => {
      let d = createDefence(3, cfg);
      for (let i = 0; i < 60; i++) d = stepDefence(d, { yaw: 0, pitch: 0 }, true, DT, cfg);
      return d.shots.length;
    };
    expect(shots(fitted)).toBeGreaterThanOrEqual(2 * shots(config) - 1);
  });

  it("applies in an attack once the part is held", () => {
    const hunter = base.targets.findIndex((t) => t.kind === "hunter");
    const attack = (parts: number[]): number => {
      const state: AppState = { screen: "defence", dashboard: { ...createDashboardState(config), parts }, defence: createDefence(3, config), attacker: hunter };
      const next = updateApp(state, { actions: [], steering: 0, aim: { yaw: 1, pitch: 0 } }, DT, config, () => 1);
      if (next.screen !== "defence") throw new Error("the attack ended");
      return next.defence.yaw - state.defence.yaw;
    };
    expect(attack([partFor("turret")])).toBeGreaterThan(attack([]));
  });
});

describe("the countermeasures upgrade", () => {
  const jammed = (cfg: typeof config) => createInitialState(1, cfg, config.flight.durationSeconds, { jammer: true });

  it("never lets a spell take the marker away", () => {
    const fitted = withUpgrades(config, [partFor("countermeasures")]);
    const f = jammed(fitted);
    expect(f.jams.length).toBeGreaterThan(0);
    let deepest = 0;
    for (let t = 0; t < 30; t += DT) deepest = Math.max(deepest, jamLevel({ ...f, elapsed: t }, fitted));
    expect(deepest).toBeGreaterThan(0);
    expect(deepest).toBeLessThan(1);
  });

  it("shortens the spells", () => {
    const fitted = withUpgrades(config, [partFor("countermeasures")]);
    const longest = (cfg: typeof config) => Math.max(...jammed(cfg).jams.map((s) => s.end - s.start));
    expect(longest(fitted)).toBeLessThanOrEqual(config.jammer.spellSecondsMax * u.jamSpellScale + 1e-9);
  });
});
