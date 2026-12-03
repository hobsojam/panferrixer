import type { Config } from "./config";
import {
  createDashboardState,
  disturbPatrollers,
  scareHaulers,
  drainEnergy,
  hunterInRange,
  isOutOfEnergy,
  isPaused,
  isShielded,
  leaveTargeting,
  stillTrue,
  stepSaves,
  destroyEnemy,
  markRuin,
  moveHunters,
  networkOf,
  openWindow,
  positionOf,
  spendAttack,
  startHeldWaits,
  stepDashboard,
  wakeDefender,
  worldFor,
  type Action,
  type DashboardState,
  type World,
} from "./dashboard";
import { hitPlate, plateFacing, standing } from "./armour";
import { hasDecoder, withUpgrades } from "./upgrades";
import { catchUp, stepDecoder } from "./signals";
import { NO_SAVES, menuOptions, stepMenu, type SaveSlots } from "./save";
import { createDefence, fanHalfArc, hitBearings, stepDefence, summaryOver, type Aim, type DefenceState } from "./defence";
import { createInitialState, flightSecondsFor, updateFlight } from "./flight";
import { isEnemyKind, routeRuggedness, type Target } from "./local-map";
import type { FlightState } from "./types";

/**
 * The screens. The dashboard is persistent: a missile flight or a hunter's attack is
 * opened from it and returns to it, keeping the dashboard's selection and location.
 * `shielded` is decided at launch: it is the state of the network's shields when the missile was fired.
 * `destroyed` is death (design-notes 3, items 17 and 18), with its cause: the last shield plate
 * broke during an attack, or the batteries ran flat. A power-down keeps the screen the robot
 * was on (`from`), frozen, so it can flicker and fade. After death the chooser offers the saves
 * (#136) or a fresh game.
 * `won` is the ending (#128): the assessor destroyed. It leads only to a fresh game, too.
 * `title` is shown on opening the page when there are saves (#136): continue or start afresh.
 * After death, the same chooser offers the saves (`choice` is the line chosen; unset, the default).
 */
export type AppState =
  | LiveState
  | { screen: "destroyed"; cause: DeathCause; elapsed: number; seed: number; from: LiveState | null; choice?: number }
  | { screen: "won"; elapsed: number; summary: RunSummary }
  | { screen: "title"; choice?: number };

/** The run, as the ending shows it (#128). */
export interface RunSummary {
  seconds: number; // game time: the clock stops while a chooser is open
  machinesDestroyed: number;
  missilesFired: number;
}

/** Every screen on which the robot is still running. */
export type LiveState =
  | { screen: "dashboard"; dashboard: DashboardState }
  | { screen: "flight"; dashboard: DashboardState; flight: FlightState; target: Target; targetIndex: number; shielded: boolean }
  | { screen: "defence"; dashboard: DashboardState; defence: DefenceState; attacker: number };

/** Whether the robot is running: a screen with a dashboard behind it. */
export function isLive(s: AppState): s is LiveState {
  return s.screen === "dashboard" || s.screen === "flight" || s.screen === "defence";
}

/** Why the robot stopped: shields gone, or energy gone. */
export type DeathCause = "shields" | "energy";

/** How long the death screen shows before a press can start a new game. */
export function restartAfter(cause: DeathCause, cfg: Config): number {
  return cause === "energy" ? cfg.death.powerDownSeconds + cfg.death.restartAfterSeconds : cfg.death.restartAfterSeconds;
}

export interface AppInput {
  actions: readonly Action[]; // discrete presses this step; ignored during flight
  steering: number; // held left/right, -1..1
  aim?: Aim; // held turning on both axes, -1..1 each; the defence turret. Missing means no turning
  fire?: boolean; // fire held; the defence guns. Missing means not firing
}

export function createAppState(cfg: Config): AppState {
  return { screen: "dashboard", dashboard: createDashboardState(cfg) };
}

function isResult(phase: FlightState["phase"]): boolean {
  return phase === "hit" || phase === "crash" || phase === "miss" || phase === "shotDown";
}

/** The armour as shown during an attack: each plate's integrity, and which plate took the last hit. */
export interface ShieldView {
  plates: number[];
  lastHit: number | null;
}

/**
 * The armour as it stands mid-attack: the dashboard's, less every hit taken so far, each on
 * the plate facing it (armour.ts). Shown live, so each hit is felt where it lands; the same
 * plates are written back to the dashboard once, when the attack ends, so nothing is counted twice.
 */
export function shieldsDuringAttack(dashboard: DashboardState, defence: DefenceState, cfg: Config): ShieldView {
  let plates = dashboard.plates;
  let lastHit: number | null = null;
  for (const yaw of hitBearings(defence)) {
    const hit = hitPlate(plates, plateFacing(yaw, plates.length, fanHalfArc(cfg)));
    plates = hit.plates;
    if (hit.took >= 0) lastHit = hit.took;
  }
  return { plates, lastHit };
}

/** How many volleys an enemy's attack has: a patroller is lightly armed, the assessor heavily. */
function volleysFor(kind: Target["kind"], cfg: Config): number {
  if (kind === "patroller") return cfg.dashboard.patrollerVolleys;
  if (kind === "assessor") return cfg.dashboard.assessorVolleys;
  return cfg.defence.volleys;
}

/** How far the robot is from a target, in map cells. A hunter may have moved from its post. */
function rangeTo(dashboard: DashboardState, index: number, world: World): number {
  const p = positionOf(dashboard, index, world);
  return Math.hypot(p.x - dashboard.pos.x, p.y - dashboard.pos.y);
}

/** The chooser on the title and death screens (#136): load the chosen save, or start a new game. */
function choose<S extends Extract<AppState, { choice?: number }>>(state: S, held: S, input: AppInput, saves: SaveSlots, cfg: Config): AppState {
  const options = menuOptions(saves);
  const { choice, picked } = stepMenu(state.choice, input.actions, options);
  if (picked?.kind === "load") {
    const dashboard = picked.save.dashboard;
    return { screen: "dashboard", dashboard: { ...dashboard, saveNotice: { text: picked.save.kind === "auto" ? "AUTOSAVE LOADED" : "SAVE LOADED", at: dashboard.time } } };
  }
  if (picked?.kind === "new") return createAppState(cfg);
  return { ...held, choice };
}

function summaryOf(s: DashboardState): RunSummary {
  return { seconds: s.time, machinesDestroyed: s.stats.machinesDestroyed, missilesFired: s.stats.missilesFired };
}

/**
 * Back on the dashboard after a flight or an attack: the decoder's signals were held while it
 * lasted, and now it shows at most the most important one still true (#126).
 */
function backFrom(s: DashboardState, world: World, cfg: Config): DashboardState {
  const decoder = catchUp(s.decoder, s.events, s.time, s.location, hasDecoder(s.parts), world, cfg.decoder, (signal) => stillTrue(signal, s));
  return { ...s, decoder };
}

/**
 * Pure fixed-timestep update for the whole app. Zero energy is death (design-notes 3, item 18)
 * on whichever screen the batteries run flat, so it is checked once, after the screen's own step.
 */
export function updateApp(
  state: AppState,
  input: AppInput,
  dt: number,
  cfg: Config,
  newSeed: () => number,
  saves: SaveSlots = NO_SAVES
): AppState {
  if (state.screen === "destroyed") {
    // The wreck shows for a moment; after that the chooser offers the saves, or a new game (#136).
    const elapsed = state.elapsed + dt;
    if (elapsed < restartAfter(state.cause, cfg)) return { ...state, elapsed };
    return choose(state, { ...state, elapsed }, input, saves, cfg);
  }
  if (state.screen === "title") return choose(state, state, input, saves, cfg);
  if (state.screen === "won") {
    // The ending plays out; after that a press starts a new game. There is nothing left to do in this one.
    const elapsed = state.elapsed + dt;
    if (elapsed >= cfg.victory.restartAfterSeconds && input.actions.includes("activate")) return createAppState(cfg);
    return { ...state, elapsed };
  }
  const next = updateLive(state, input, dt, cfg, newSeed);
  if (isLive(next) && isOutOfEnergy(next.dashboard)) {
    return { screen: "destroyed", cause: "energy", elapsed: 0, seed: newSeed(), from: next };
  }
  return next;
}

function updateLive(state: LiveState, input: AppInput, dt: number, base: Config, newSeed: () => number): AppState {
  // Flights and attacks run with the robot's turret and countermeasures upgrades (#135).
  const cfg = withUpgrades(base, state.dashboard.parts);
  const world = worldFor(cfg);

  if (state.screen === "dashboard") {
    // Saving is not a dashboard control: it is handled after the step (stepSaves).
    const step = stepDashboard(state.dashboard, input.actions.filter((a) => a !== "save"), dt, world);
    // Hunters move in real time, on every screen, so they keep coming during a flight or an
    // attack. While a chooser is open time stops (design-notes 4.10): they hold still, and
    // nobody attacks.
    const paused = isPaused(state.dashboard);
    const moved = paused ? step.state : moveHunters(step.state, world, dt);
    // The decoder reads what happened (#126). It runs on the dashboard only: what happens during
    // a flight or an attack waits in the log until the robot is back.
    const dashboard: DashboardState = {
      ...moved,
      decoder: stepDecoder(moved.decoder, moved.events, moved.time, moved.location, hasDecoder(moved.parts), world, cfg.decoder),
    };
    if (step.fire) {
      return {
        screen: "flight",
        dashboard,
        // A nearer target is a shorter flight (design-notes 4.10).
        // Point defence (design-notes 4.11) and jamming (4.1) come with hardened enemies, placed
        // further from the start (4.5); the feel-test toggles put them on every target.
        flight: createInitialState(
          newSeed(),
          cfg,
          flightSecondsFor(rangeTo(dashboard, world.targets.indexOf(step.fire), world), cfg),
          {
            pointDefence: cfg.feelTestToggles.pointDefenceEverywhere || (step.fire.defences?.pointDefence ?? false),
            jammer: cfg.feelTestToggles.jammingEverywhere || (step.fire.defences?.jammer ?? false),
          },
          // High ground between the robot and the target makes the flight denser (#22).
          routeRuggedness(world.map, dashboard.pos, positionOf(dashboard, world.targets.indexOf(step.fire), world))
        ),
        target: step.fire,
        targetIndex: world.targets.indexOf(step.fire),
        shielded: isShielded(dashboard, step.fire),
      };
    }
    if (paused) return { screen: "dashboard", dashboard: stepSaves(dashboard, input.actions, world) };
    // An alerted hunter that is close enough, and ready, opens fire, unless the breather after
    // the last attack is still running. A nearer hunter's missiles arrive sooner. There is no
    // breather after the player's own flight: fights alternate turns.
    const hunter = hunterInRange(dashboard, world, cfg.dashboard.hunterEngageRange);
    if (hunter !== null) {
      // A patroller is lightly armed: one volley, against a hunter's three (#66).
      const volleys = volleysFor(world.targets[hunter].kind, cfg);
      const defence = createDefence(newSeed(), cfg, rangeTo(dashboard, hunter, world), volleys);
      return { screen: "defence", dashboard, defence, attacker: hunter };
    }
    return { screen: "dashboard", dashboard: stepSaves(dashboard, input.actions, world) };
  }

  if (state.screen === "defence") {
    // The shield clock and the hunters run during an attack, as they do during a flight.
    const timed = moveHunters(drainEnergy({ ...state.dashboard, time: state.dashboard.time + dt }, dt, 0, world), world, dt);
    // A fresh press fires as well as holding, so a quick tap is never lost between steps.
    const fire = (input.fire ?? false) || input.actions.includes("activate");
    const defence = stepDefence(state.defence, input.aim ?? { yaw: 0, pitch: 0 }, fire, dt, cfg);
    // Zero shields is death (design-notes 3, item 17), the moment the last plate breaks.
    const shields = shieldsDuringAttack(timed, defence, cfg);
    if (standing(shields.plates) === 0) return { screen: "destroyed", cause: "shields", elapsed: 0, seed: newSeed(), from: null };
    // Over, but the summary shows for a moment before the dashboard returns by itself.
    if (!summaryOver(defence, cfg)) return { ...state, dashboard: timed, defence };
    // The attack is over: every missile that got through is a hit on the shields. Then a short
    // breather, so the player always has time to open Missile (which stops time) and strike
    // back. The attacker spends one from its magazine, and withdraws to rearm once it is empty
    // (design-notes 4.10).
    const hit: DashboardState = { ...timed, plates: shields.plates };
    const spent = spendAttack(hit, state.attacker, world);
    return { screen: "dashboard", dashboard: backFrom({ ...spent, breatherUntil: spent.time + world.attackBreatherSeconds }, world, cfg) };
  }

  // Flight: presses are ignored, so a key tapped mid-flight cannot skip the result.
  if (isResult(state.flight.phase) && input.actions.includes("activate")) {
    const back = leaveTargeting(state.dashboard);
    // A missile that destroyed an unshielded building or hunter leaves a ruin, and any drop under it can now be found.
    // A deflected missile and a power station hit leave nothing behind.
    const destroyed = state.flight.phase === "hit" && !state.shielded && state.target.kind !== "power";
    // Destroying the assessor wins the game (#128). The listener is optional.
    if (destroyed && state.target.kind === "assessor") return { screen: "won", elapsed: 0, summary: summaryOf(back) };
    const ruined = destroyed ? markRuin(back, state.targetIndex) : back;
    // A defender woken by this missile starts its wait before attacking only now (design-notes 4.4).
    return { screen: "dashboard", dashboard: backFrom(startHeldWaits(ruined, world), world, cfg) };
  }

  // The shield clock and the batteries run in real time, so they keep running while a missile is in the air.
  const timed: DashboardState = moveHunters(drainEnergy({ ...state.dashboard, time: state.dashboard.time + dt }, dt, 0, world), world, dt);
  const flight = updateFlight(state.flight, input.steering, dt, cfg);

  // A missile hit is a disturbance: patrollers within earshot come to look (#66), and haulers
  // within earshot flee from it (#67).
  const struck = flight.phase === "hit" && state.flight.phase !== "hit";
  const spot = positionOf(timed, state.targetIndex, world);
  const scared = struck
    ? scareHaulers(disturbPatrollers(timed, spot, world.patrollerHearingCells, world), spot, world.haulerHearingCells, world, state.targetIndex)
    : timed;
  // An enemy is destroyed the moment it is hit (it has no shield), so it stops where it was struck
  // while the result shows, and its wreck, with any cargo, lies there (#67).
  const heard = struck && isEnemyKind(state.target.kind) ? destroyEnemy(scared, state.targetIndex, world) : scared;
  // A hit on a power station takes its network's shields down. The station itself survives.
  if (struck && state.target.kind === "power") {
    return { ...state, dashboard: openWindow(heard, networkOf(state.target), world), flight };
  }
  // A hit on a dome wakes its defender, if it has one, whether the missile destroys the dome
  // or the shield deflects it (design-notes 4.4). It comes out while the result shows, but
  // holds its first attack until the player is back at the dashboard.
  if (struck && state.target.kind === "dome") {
    return { ...state, dashboard: wakeDefender(heard, state.targetIndex, world), flight };
  }
  return { ...state, dashboard: heard, flight };
}
