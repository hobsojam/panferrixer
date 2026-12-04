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

/**
 * The heartbeat behind the trace: one sequence of beats that both draws the spikes on the
 * trace and plays the sound, so the two always agree. It follows the dashboard's clock, so it
 * stops while time is stopped in a chooser and runs on through flights and attacks. Cosmetic:
 * it is kept by main.ts beside the game state, never in it or in a save.
 *
 * - The rate rises with dread, and races for a while after a jolt.
 * - A jolt (a new alarming event) gives an immediate hard beat.
 * - While failing, every few beats are missed, as the trace skips.
 */
export interface Beat {
  at: number; // dashboard time
  strength: number; // 0 to 1: how tall the spike, how loud the thump
  hard: boolean; // the start at an alarming event
}

export interface Heart {
  at: number | null; // dashboard time last stepped; null before the first step
  phase: number; // 0 to 1 through the current beat
  count: number; // beats so far, kept or missed
  jolt: number; // the jolt last seen, to notice a new one
  recent: readonly Beat[]; // beats still on the trace
}

export const NEW_HEART: Heart = { at: null, phase: 0, count: 0, jolt: 0, recent: [] };

/** The longest step the heart takes in one go, so a jump in the clock (a load) is not a burst of beats. */
const MAX_STEP = 0.25;

export function stepHeart(heart: Heart, mood: Mood, now: number, cfg: Config): { heart: Heart; beats: Beat[] } {
  const t = cfg.dashboard.trace;
  const dt = heart.at === null ? 0 : Math.min(MAX_STEP, Math.max(0, now - heart.at));
  const beats: Beat[] = [];
  let { phase, count } = heart;
  if (mood.jolt > heart.jolt + 0.3) {
    beats.push({ at: now, strength: 1, hard: true });
    phase = 0;
    count++;
  } else {
    const bpm = t.restBpm + (t.maxBpm - t.restBpm) * mood.dread + t.joltBpm * mood.jolt;
    phase += (dt * bpm) / 60;
    while (phase >= 1) {
      phase -= 1;
      count++;
      if (!(mood.failing && count % t.skipEvery === 0)) beats.push({ at: now, strength: 0.45 + 0.55 * Math.max(mood.dread, mood.jolt), hard: false });
    }
  }
  const recent = [...heart.recent, ...beats].filter((b) => now - b.at < t.sweepSeconds);
  return { heart: { at: now, phase, count, jolt: mood.jolt, recent }, beats };
}

/**
 * How loud a beat sounds, 0 for silence. Silent when safe and well, so it never becomes
 * wallpaper; faint and uneven when failing; fading in and growing with dread. Lower during a
 * flight or an attack, whose own sounds come first.
 */
export function beatGain(beat: Beat, mood: Mood, inAction: boolean, cfg: Config): number {
  const t = cfg.dashboard.trace;
  let gain = mood.dread > 0 ? t.heartGain * (0.3 + 0.7 * mood.dread) : mood.failing ? t.failingGain : 0;
  if (beat.hard) gain = Math.max(gain, t.heartGain);
  return inAction ? gain * t.actionMix : gain;
}
