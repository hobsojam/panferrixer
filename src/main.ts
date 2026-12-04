import { createAppState, isLive, shieldsDuringAttack, updateApp, type AppState, type LiveState } from "./app";
import { config } from "./config";
import { withUpgrades } from "./upgrades";
import { worldFor, type Action } from "./dashboard";
import { renderDashboard } from "./dashboard-render";
import { combineAim, mouseAim } from "./defence";
import { renderDefence } from "./defence-render";
import { LABELS, lookOf } from "./hardened";
import { renderDestroyed, renderPowerDown } from "./destroyed-render";
import { renderWon } from "./won-render";
import { renderTitle } from "./menu-render";
import { NO_SAVES, SAVE_KEYS, decodeSave, encodeSave, hasSaves, menuOptions, type SaveKind, type SaveSlots } from "./save";
import { InputController } from "./input";
import { createInputGate, gateInput } from "./input-gate";
import { render } from "./render";
import { SoundPlayer, eventsBetween } from "./sound";
import { NEW_HEART, beatGain, moodOf, stepHeart, type Heart } from "./state-trace";

const canvas = document.getElementById("flight-canvas") as HTMLCanvasElement;
canvas.width = config.canvas.width;
canvas.height = config.canvas.height;
const ctx = canvas.getContext("2d");
if (!ctx) throw new Error("2D canvas context unavailable");

const input = new InputController();
const sound = new SoundPlayer();

function newSeed(): number {
  return Math.floor(Math.random() * 0xffffffff);
}

/** Reads both save slots from the browser's storage (#136). Storage that cannot be read holds nothing. */
function readSaves(): SaveSlots {
  try {
    return { manual: decodeSave(localStorage.getItem(SAVE_KEYS.manual), config), auto: decodeSave(localStorage.getItem(SAVE_KEYS.auto), config) };
  } catch {
    return NO_SAVES;
  }
}

/** Writes a save; on failure the dashboard says so, and the slot keeps what it had. */
function writeSave(s: AppState, kind: SaveKind): AppState {
  if (s.screen !== "dashboard") return s;
  try {
    localStorage.setItem(SAVE_KEYS[kind], encodeSave(s.dashboard, kind, Date.now(), config));
    saves = readSaves();
    return s;
  } catch {
    return { ...s, dashboard: { ...s.dashboard, saveNotice: { text: "SAVE FAILED: STORAGE UNAVAILABLE", at: s.dashboard.time } } };
  }
}

let saves: SaveSlots = readSaves();
// With a save to continue, the page opens on the chooser; otherwise straight into a new game.
let state: AppState = hasSaves(saves) ? { screen: "title" } : createAppState(config);

// The mouse aims the defence turret once captured, which a browser only allows from a click.
canvas.addEventListener("click", () => {
  if (state.screen === "defence") input.lockPointer(canvas);
});

/** The name shown over an attack: the attacking enemy's kind. */
function attackerName(index: number): string {
  const target = worldFor(config).targets[index];
  return target ? LABELS[lookOf(target)] : "HUNTER";
}

const fixedDt = config.simulation.fixedDtSeconds;
let accumulator = 0;
let lastTime = performance.now();
// Presses wait here until a fixed step consumes them, so none are lost between frames.
let pending: Action[] = [];
let gate = createInputGate(state.screen);
// The heartbeat behind the state trace: cosmetic, kept beside the game state, never saved.
let heart: Heart = NEW_HEART;

/** Steps the heartbeat with the dashboard clock and plays its beats. It runs on through flights and attacks. */
function beatHeart(s: AppState): void {
  if (!isLive(s)) {
    heart = NEW_HEART;
    return;
  }
  const cfg = fitted(s);
  const mood = moodOf(s.dashboard, worldFor(cfg), cfg);
  // An incoming attack is as frightening as anything, though the trace is not on screen.
  const felt = s.screen === "defence" ? { ...mood, dread: Math.max(mood.dread, cfg.dashboard.trace.attackDread) } : mood;
  const stepped = stepHeart(heart, felt, s.dashboard.time, cfg);
  heart = stepped.heart;
  for (const beat of stepped.beats) sound.heartbeat(beatGain(beat, felt, s.screen !== "dashboard", cfg), beat.hard);
}

function frame(now: number): void {
  accumulator += (now - lastTime) / 1000;
  lastTime = now;
  pending.push(...input.consumeActions());
  if (input.consumeMute()) sound.toggleMute();

  // This frame's mouse movement is shared across its fixed steps, so turning is smooth.
  const steps = Math.floor(accumulator / fixedDt);
  // On a fast display some frames run no step; their movement waits for the next one.
  const mouse = steps > 0 ? input.consumeMouse() : { dx: 0, dy: 0 };
  while (accumulator >= fixedDt) {
    const before = state;
    const aim = combineAim(input.getAim(), mouseAim(mouse.dx / steps, mouse.dy / steps, fixedDt, fitted(state)));
    const raw = { actions: pending, steering: input.getSteering(), aim, fire: input.isFireHeld() };
    // Presses made on one screen must not spill onto the next.
    const gated = gateInput(gate, state.screen, raw, fixedDt, config);
    gate = gated.gate;
    state = updateApp(state, gated.input, fixedDt, config, newSeed, saves);
    // A save asked for on the dashboard is written now (#136).
    if (before.screen === "dashboard" && state.screen === "dashboard" && state.dashboard.lastSave !== before.dashboard.lastSave && state.dashboard.lastSave) {
      state = writeSave(state, state.dashboard.lastSave.kind);
    }
    for (const event of eventsBetween(before, state, config)) sound.play(event);
    beatHeart(state);
    pending = [];
    accumulator -= fixedDt;
  }
  // The pointer is only captured during an attack: hand it back when the attack ends.
  if (state.screen !== "defence") input.releasePointer();

  if (state.screen === "won") {
    renderWon(ctx!, state.elapsed, state.summary, config);
  } else if (state.screen === "title") {
    renderTitle(ctx!, menuOptions(saves), state.choice, config);
  } else if (state.screen !== "destroyed") {
    renderLive(state);
  } else if (state.cause === "energy" && state.from) {
    // A power-down keeps the screen the robot was on, frozen, and switches it off.
    renderLive(state.from);
    renderPowerDown(ctx!, state.elapsed, state.seed, config, menuOptions(saves), state.choice);
  } else {
    renderDestroyed(ctx!, state.elapsed, state.seed, config, menuOptions(saves), state.choice);
  }
  requestAnimationFrame(frame);
}

/** The config with the robot's turret and countermeasures upgrades (#135), as the update uses it. */
function fitted(s: AppState): typeof config {
  return isLive(s) ? withUpgrades(config, s.dashboard.parts) : config;
}

function renderLive(s: LiveState): void {
  const cfg = fitted(s);
  if (s.screen === "dashboard") {
    renderDashboard(ctx!, s.dashboard, cfg, !sound.isMuted(), heart.recent);
  } else if (s.screen === "defence") {
    renderDefence(ctx!, s.defence, shieldsDuringAttack(s.dashboard, s.defence, cfg), cfg, input.isPointerLocked(), attackerName(s.attacker));
  } else {
    render(ctx!, s.flight, cfg, lookOf(s.target), s.shielded);
  }
}

requestAnimationFrame((now) => {
  lastTime = now;
  frame(now);
});
