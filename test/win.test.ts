import { describe, expect, it } from "vitest";
import { createAppState, updateApp, type AppState } from "../src/app";
import { config } from "../src/config";
import { createDashboardState, destroyEnemy, positionOf, worldFor, type DashboardState } from "../src/dashboard";
import { createInitialState } from "../src/flight";
import { eventsBetween } from "../src/sound";
import type { FlightState } from "../src/types";
import { clock, summaryLines } from "../src/won-render";

// The win condition (#128): destroying the assessor ends the game.
const world = worldFor(config);
const DT = 1 / 60;
const ASSESSOR = world.targets.findIndex((t) => t.kind === "assessor");
const LISTENER = world.targets.findIndex((t) => t.kind === "listener");
const press = { actions: ["activate" as const], steering: 0 };
const idle = { actions: [], steering: 0 };

/** A flight at `target` that has reached `phase`, from a dashboard at the given time. */
function flightAt(target: number, phase: FlightState["phase"], over: Partial<DashboardState> = {}): Extract<AppState, { screen: "flight" }> {
  const dashboard = { ...createDashboardState(config), ...over };
  const flight = { ...createInitialState(1, config), phase };
  return { screen: "flight", dashboard, flight, target: world.targets[target], targetIndex: target, shielded: false };
}

describe("winning", () => {
  it("destroying the assessor reaches the ending", () => {
    const won = updateApp(flightAt(ASSESSOR, "hit"), press, DT, config, () => 1);
    expect(won.screen).toBe("won");
  });

  it("destroying the listener alone does not", () => {
    expect(updateApp(flightAt(LISTENER, "hit"), press, DT, config, () => 1).screen).toBe("dashboard");
  });

  it.each(["miss", "crash", "shotDown"] as const)("a %s at the assessor does not", (phase) => {
    expect(updateApp(flightAt(ASSESSOR, phase), press, DT, config, () => 1).screen).toBe("dashboard");
  });

  it("the ending waits for the result to be seen: a hit with no press is still the flight", () => {
    expect(updateApp(flightAt(ASSESSOR, "hit"), idle, DT, config, () => 1).screen).toBe("flight");
  });

  it("a launch at the assessor that is cut short by death is a loss", () => {
    const flat = flightAt(ASSESSOR, "terminal", { energyCells: 0 });
    expect(updateApp(flat, idle, DT, config, () => 1).screen).toBe("destroyed");
  });
});

describe("the summary", () => {
  it("counts every launch", () => {
    const t = world.targets[ASSESSOR];
    const dashboard = { ...createDashboardState(config), pos: positionOf(createDashboardState(config), ASSESSOR, world), mode: "targeting" as const, purpose: "missile" as const, cross: { col: t.col, row: t.row }, target: ASSESSOR };
    const launched = updateApp({ screen: "dashboard", dashboard }, press, DT, config, () => 1);
    if (launched.screen !== "flight") throw new Error("no flight");
    expect(launched.dashboard.stats.missilesFired).toBe(1);
  });

  it("counts every machine destroyed, once", () => {
    const s = destroyEnemy(createDashboardState(config), LISTENER, world);
    expect(s.stats.machinesDestroyed).toBe(1);
    expect(destroyEnemy(s, LISTENER, world).stats.machinesDestroyed).toBe(1);
  });

  it("carries the run's time and counts onto the ending", () => {
    const stats = { missilesFired: 14, machinesDestroyed: 9 };
    const won = updateApp(flightAt(ASSESSOR, "hit", { time: 3725.4, stats }), press, DT, config, () => 1);
    if (won.screen !== "won") throw new Error("not won");
    expect(won.summary).toEqual({ seconds: 3725.4, machinesDestroyed: 9, missilesFired: 14 });
    expect(summaryLines(won.summary)).toEqual(["TIME 1:02:05", "MACHINES DESTROYED 9", "MISSILES FIRED 14"]);
  });

  it("shows time as minutes and seconds, with hours once past one", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(59.9)).toBe("0:59");
    expect(clock(605)).toBe("10:05");
    expect(clock(3600)).toBe("1:00:00");
  });
});

describe("after the ending", () => {
  const won: AppState = { screen: "won", elapsed: 0, summary: { seconds: 1, machinesDestroyed: 1, missilesFired: 1 } };

  it("plays out before a press is taken", () => {
    const early = updateApp(won, press, DT, config, () => 1);
    expect(early.screen).toBe("won");
  });

  it("then a press starts a fresh game", () => {
    const late = updateApp({ ...won, elapsed: config.victory.restartAfterSeconds }, press, DT, config, () => 1);
    expect(late).toEqual(createAppState(config));
  });

  it("nothing drains or attacks while it shows", () => {
    let s: AppState = won;
    for (let i = 0; i < 600; i++) s = updateApp(s, idle, DT, config, () => 1);
    expect(s.screen).toBe("won");
  });

  it("sounds once as it begins", () => {
    const flight = flightAt(ASSESSOR, "hit");
    const next = updateApp(flight, press, DT, config, () => 1);
    expect(eventsBetween(flight, next, config)).toEqual(["won"]);
    expect(eventsBetween(next, next, config)).toEqual([]);
  });
});
