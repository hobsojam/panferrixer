import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { generateWorld, isEnemyKind } from "../src/local-map";
import { cellKey } from "../src/route";
import { MANY_WORLDS_TIMEOUT_MS } from "./helpers";

// #19: buildings keep a gap between them, so their 16-pixel icons do not merge on the 9-pixel cells
// of the local map.

describe("buildings keep a gap", () => {
  const worlds = Array.from({ length: 12 }, (_, i) => generateWorld({ ...config.localMap, worldSeed: i + 1 }));
  const gap = config.localMap.buildingGapCells;

  it("keeps at least one empty cell between any two buildings, diagonals included", () => {
    expect(gap).toBeGreaterThanOrEqual(1);
    for (const { targets } of worlds) {
      const buildings = targets.filter((t) => !isEnemyKind(t.kind));
      buildings.forEach((a, i) => {
        for (const b of buildings.slice(i + 1)) {
          expect(Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row))).toBeGreaterThan(gap);
        }
      });
    }
  }, MANY_WORLDS_TIMEOUT_MS);

  it("still places every building in every town", () => {
    const perTown = 1 + config.localMap.domesPerTown + config.localMap.otherBuildingsPerTown;
    for (const { targets, towns } of worlds) {
      for (let network = 0; network < towns.length; network++) {
        const buildings = targets.filter((t) => t.network === network && !isEnemyKind(t.kind));
        expect(buildings.length).toBe(perTown);
      }
    }
  }, MANY_WORLDS_TIMEOUT_MS);

  it("never starts two targets on one cell, so a defender's post is never the hunter's or another defender's", () => {
    for (const { map, targets } of worlds) {
      const cells = targets.map((t) => cellKey(map, t.col, t.row));
      expect(new Set(cells).size).toBe(cells.length);
    }
  }, MANY_WORLDS_TIMEOUT_MS);
});
