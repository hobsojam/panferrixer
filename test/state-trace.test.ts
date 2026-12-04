import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { createDashboardState, isThreatened, worldFor, type DashboardState } from "../src/dashboard";
import { record, type GameEventBody } from "../src/events";
import type { Cell } from "../src/route";
import { moodOf } from "../src/state-trace";

// The state-of-mind trace shows the robot's sense of danger: dread while threatened, a jolt at
// an alarming event, and a skipping beat when energy or armour runs low.
const world = worldFor(config);
const T = config.dashboard.trace;
const hunter = world.targets.findIndex((t) => t.kind === "hunter");
const fresh = (over: Partial<DashboardState> = {}): DashboardState => ({ ...createDashboardState(config), time: 100, ...over });

/** An alerted hunter standing `cells` to the robot's east. */
function hunted(cells: number, over: Partial<DashboardState> = {}): DashboardState {
  const s = fresh(over);
  return { ...s, alerted: [hunter], hunterPos: { [hunter]: { x: s.pos.x + cells, y: s.pos.y } } };
}

/** The state with one event recorded `ago` seconds before now. */
function after(s: DashboardState, body: GameEventBody & { network: number; at: Cell }, ago: number): DashboardState {
  return { ...s, events: record(s.events, { ...body, time: s.time - ago }) };
}

describe("dread", () => {
  it("is nothing when safe", () => {
    expect(moodOf(fresh(), world, config).dread).toBe(0);
  });

  it("shows exactly when the robot is threatened, so it tells when a save or a rest will work", () => {
    for (const s of [fresh(), fresh({ breatherUntil: 105 }), hunted(3), hunted(world.scanRadius + 1), hunted(world.scanRadius - 0.5)]) {
      expect(moodOf(s, world, config).dread > 0).toBe(isThreatened(s, world));
    }
  });

  it("rises as an alerted enemy comes nearer", () => {
    const far = moodOf(hunted(world.scanRadius - 1), world, config).dread;
    const near = moodOf(hunted(2), world, config).dread;
    expect(near).toBeGreaterThan(far);
    expect(near).toBeLessThanOrEqual(1);
  });

  it("the breather after an attack alone gives the base level", () => {
    expect(moodOf(fresh({ breatherUntil: 105 }), world, config).dread).toBe(T.breatherDread);
  });

  it("an enemy that has not noticed the robot, or is destroyed, gives none", () => {
    expect(moodOf({ ...hunted(2), alerted: [] }, world, config).dread).toBe(0);
    expect(moodOf({ ...hunted(2), ruins: [hunter] }, world, config).dread).toBe(0);
  });
});

describe("jolt", () => {
  it("a comms report jolts the robot, fading away", () => {
    const s = fresh();
    const at = s.pos;
    const now = moodOf(after(s, { kind: "robotReported", network: 0, at }, 0), world, config).jolt;
    const later = moodOf(after(s, { kind: "robotReported", network: 0, at }, T.joltSeconds / 2), world, config).jolt;
    const gone = moodOf(after(s, { kind: "robotReported", network: 0, at }, T.joltSeconds + 0.1), world, config).jolt;
    expect(now).toBe(1);
    expect(later).toBeCloseTo(0.5);
    expect(gone).toBe(0);
  });

  it("an enemy noticing the robot nearby jolts it; one far away does not", () => {
    const s = fresh();
    const near = { x: s.pos.x + 3, y: s.pos.y };
    const far = { x: s.pos.x + world.scanRadius * T.joltReach + 5, y: s.pos.y };
    expect(moodOf(after(s, { kind: "enemyAlerted", enemy: hunter, network: 0, at: near }, 0), world, config).jolt).toBe(1);
    expect(moodOf(after(s, { kind: "enemyAlerted", enemy: hunter, network: 0, at: far }, 0), world, config).jolt).toBe(0);
  });

  it("a boss coming out jolts it, wherever it is; a dome building does not", () => {
    const s = fresh();
    const far = { x: s.pos.x + 200, y: s.pos.y };
    expect(moodOf(after(s, { kind: "bossOut", enemy: hunter, network: 0, at: far }, 0), world, config).jolt).toBe(1);
    expect(moodOf(after(s, { kind: "buildStarted", enemy: hunter, dome: 0, network: 0, at: s.pos }, 0), world, config).jolt).toBe(0);
  });
});

describe("walking", () => {
  it("is on the move, not standing or with time stopped in a chooser", () => {
    const route = [{ x: 1, y: 1 }];
    expect(moodOf(fresh(), world, config).walking).toBe(false);
    expect(moodOf(fresh({ route }), world, config).walking).toBe(true);
    expect(moodOf(fresh({ route, mode: "moving" }), world, config).walking).toBe(false);
  });
});

describe("failing", () => {
  it("shows low energy or low armour, apart from danger", () => {
    expect(moodOf(fresh(), world, config).failing).toBe(false);
    const low = moodOf(fresh({ energyCells: config.dashboard.lowThreshold }), world, config);
    expect(low.failing).toBe(true);
    expect(low.dread).toBe(0);
    expect(moodOf(fresh({ plates: [3, 3, 0, 0, 0, 0, 0, 0] }), world, config).failing).toBe(true);
  });
});
