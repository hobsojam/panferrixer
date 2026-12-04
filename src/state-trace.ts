import type { Config } from "./config";
import { standing } from "./armour";
import { isHidden, isLow, isPaused, positionOf, type DashboardState, type World } from "./dashboard";

/**
 * The state-of-mind trace: the robot's sense of danger (design-notes 4.6). Pure: what the trace
 * should show, worked out from the dashboard state; drawing is in dashboard-render.ts.
 *
 * - **Dread** (0 to 1): 0 when safe. Threatened (the same test that refuses a save and stops
 *   resting) it rises, the more the nearer the closest alerted enemy; the breather after an
 *   attack alone gives the base level.
 * - **Jolt** (0 to 1): a sharp start when something alarming happens (an enemy nearby notices the
 *   robot, a comms centre reports it, a boss comes out), fading over a second or two.
 * - **Failing**: energy or armour low. Drawn as a skipping beat, so it is not mistaken for danger.
 * - **Walking**: the robot is on the move (cosmetic). A little livelier than standing still, an
 *   effect that fades out as dread rises, so danger always reads above effort.
 */
export interface Mood {
  dread: number;
  jolt: number;
  failing: boolean;
  walking: boolean;
}

export function moodOf(s: DashboardState, world: World, cfg: Config): Mood {
  const t = cfg.dashboard.trace;
  return {
    dread: dreadOf(s, world, t.breatherDread),
    jolt: joltOf(s, world, t),
    failing: isLow(s.energyCells, cfg) || isLow(standing(s.plates), cfg),
    walking: s.route.length > 0 && !isPaused(s),
  };
}

function dreadOf(s: DashboardState, world: World, breather: number): number {
  let dread = s.time < s.breatherUntil ? breather : 0;
  for (const index of s.alerted) {
    if (s.ruins.includes(index) || isHidden(s, index, world)) continue;
    const p = positionOf(s, index, world);
    const d = Math.hypot(p.x - s.pos.x, p.y - s.pos.y);
    if (d <= world.scanRadius) dread = Math.max(dread, breather + (1 - breather) * (1 - d / world.scanRadius));
  }
  return dread;
}

function joltOf(s: DashboardState, world: World, t: Config["dashboard"]["trace"]): number {
  let jolt = 0;
  for (const e of s.events.entries) {
    const age = s.time - e.time;
    if (age < 0 || age >= t.joltSeconds) continue;
    const alarming =
      e.kind === "robotReported" ||
      e.kind === "bossOut" ||
      (e.kind === "enemyAlerted" && Math.hypot(e.at.x - s.pos.x, e.at.y - s.pos.y) <= world.scanRadius * t.joltReach);
    if (alarming) jolt = Math.max(jolt, 1 - age / t.joltSeconds);
  }
  return jolt;
}
