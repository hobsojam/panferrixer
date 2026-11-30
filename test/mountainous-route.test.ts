import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { createInitialState } from "../src/flight";
import { routeRuggedness } from "../src/local-map";
import { findPassablePath, generateTerrain } from "../src/terrain";
import type { Terrain } from "../src/types";
import { mapOf } from "./helpers";

// #22: high ground between the robot and its target never blocks a missile; it makes the flight denser.

const hazards = (t: Terrain): number =>
  t.bands.reduce((n, b) => n + b.peaks.filter((p) => p.height > config.camera.height).length, 0);

describe("routeRuggedness", () => {
  it("is 0 over open ground", () => {
    const map = mapOf(["1111111", "1111111", "1111111"]);
    expect(routeRuggedness(map, { x: 0, y: 1 }, { x: 6, y: 1 })).toBe(0);
  });

  it("is 1 when every cell between is high ground", () => {
    const map = mapOf(["1111111", "1222221", "1111111"]);
    expect(routeRuggedness(map, { x: 0, y: 1 }, { x: 6, y: 1 })).toBe(1);
  });

  it("is the share of the cells between that are high ground", () => {
    const map = mapOf(["1111111", "1122111", "1111111"]);
    expect(routeRuggedness(map, { x: 0, y: 1 }, { x: 6, y: 1 })).toBeCloseTo(2 / 5);
  });

  it("leaves out the robot's cell and the target's", () => {
    const map = mapOf(["2111112"]);
    expect(routeRuggedness(map, { x: 0, y: 0 }, { x: 6, y: 0 })).toBe(0);
  });

  it("counts high ground off to the side only if the line crosses it", () => {
    const map = mapOf(["2222222", "1111111", "2222222"]);
    expect(routeRuggedness(map, { x: 0, y: 1 }, { x: 6, y: 1 })).toBe(0);
  });

  it("follows a diagonal line", () => {
    const map = mapOf(["1111", "1211", "1121", "1111"]);
    expect(routeRuggedness(map, { x: 0, y: 0 }, { x: 3, y: 3 })).toBe(1);
  });

  it("handles a moving target between cells", () => {
    const map = mapOf(["1121111"]);
    expect(routeRuggedness(map, { x: 0, y: 0 }, { x: 5.4, y: 0.2 })).toBeCloseTo(1 / 4);
  });

  it("is 0 for a target next to the robot", () => {
    const map = mapOf(["22"]);
    expect(routeRuggedness(map, { x: 0, y: 0 }, { x: 1, y: 0 })).toBe(0);
  });
});

describe("a mountainous route makes the flight denser", () => {
  const seeds = Array.from({ length: 100 }, (_, i) => i + 1);

  it("leaves a route with no high ground exactly as before", () => {
    for (const seed of seeds.slice(0, 20)) {
      expect(generateTerrain(seed, config, config.flight.totalDistance, 0)).toEqual(generateTerrain(seed, config));
    }
  });

  it("puts more mountains in the way as the route gets more mountainous", () => {
    const total = (r: number) => seeds.reduce((n, seed) => n + hazards(generateTerrain(seed, config, config.flight.totalDistance, r)), 0);
    const open = total(0);
    const half = total(0.5);
    const full = total(1);
    expect(half).toBeGreaterThan(open);
    expect(full).toBeGreaterThan(half);
    expect(full).toBeGreaterThan(open * 1.6); // clearly heavier, not a token change
  });

  it("is always flyable, and never falls back to an empty course", () => {
    for (const seed of seeds) {
      for (const duration of [config.flight.baseSeconds + config.flight.secondsPerCell, config.flight.durationSeconds]) {
        const s = createInitialState(seed, config, duration, {}, 1);
        expect(hazards(s.terrain)).toBeGreaterThan(0);
        expect(
          findPassablePath(s.terrain, config.terrain.pathCellCount, config.terrain.maxLateralStepPerBand, config.camera.height)
        ).not.toBeNull();
      }
    }
  });

  it("still keeps the launch corridor clear", () => {
    for (const seed of seeds) {
      const t = generateTerrain(seed, config, config.flight.totalDistance, 1);
      for (const band of t.bands.slice(0, config.terrain.launchClearBands)) {
        for (const p of band.peaks.filter((q) => q.height > config.camera.height)) {
          expect(Math.abs(p.center)).toBeGreaterThanOrEqual(config.terrain.launchCorridorHalfWidth + p.halfWidth - 1e-9);
        }
      }
    }
  });
});
