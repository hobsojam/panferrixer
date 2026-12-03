import { describe, expect, it } from "vitest";
import { createAppState, updateApp, type AppInput, type AppState } from "../src/app";
import { config } from "../src/config";
import { createDashboardState, routeTo, stepDashboard, stepSaves, worldFor, type DashboardState, type World } from "../src/dashboard";
import type { Target } from "../src/local-map";
import { NO_SAVES, decodeSave, defaultChoice, encodeSave, menuOptions, saveStamp, stepMenu, type SaveFile, type SaveSlots } from "../src/save";
import { eventsBetween } from "../src/sound";

// Saving (#136): a manual save when not threatened, an autosave once a part is collected, and the
// saves offered on death and on opening the page.
const DT = 1 / 60;
const world = worldFor(config);
const idle: AppInput = { actions: [], steering: 0 };
const press = (...actions: AppInput["actions"]): AppInput => ({ actions, steering: 0 });
const fresh = () => createDashboardState(config);
/** Threatened: inside the breather after an attack, the simplest threat to set up. */
const threatened = (s: DashboardState): DashboardState => ({ ...s, breatherUntil: s.time + 10 });

function run(s: AppState, steps: number, input: AppInput = idle): AppState {
  let state = s;
  for (let i = 0; i < steps; i++) state = updateApp(state, input, DT, config, () => 1);
  return state;
}

function fileOf(dashboard: DashboardState, kind: "manual" | "auto", savedAt: number): SaveFile {
  return { stamp: saveStamp(config), kind, savedAt, dashboard };
}

describe("saving by hand", () => {
  it("is allowed when not threatened, and says so", () => {
    const s = stepSaves(fresh(), ["save"], world);
    expect(s.lastSave).toEqual({ kind: "manual", at: 0 });
    expect(s.saveNotice?.text).toBe("SAVED");
  });

  it("is refused while threatened, with the reason shown", () => {
    const s = stepSaves(threatened(fresh()), ["save"], world);
    expect(s.lastSave).toBeNull();
    expect(s.saveNotice?.text).toBe("SAVE REFUSED: THREATENED");
  });

  it("works through the app on the dashboard, and S moves nothing else", () => {
    const before: AppState = { screen: "dashboard", dashboard: fresh() };
    const after = run(before, 1, press("save"));
    if (after.screen !== "dashboard") throw new Error("left the dashboard");
    expect(after.dashboard.lastSave?.kind).toBe("manual");
    const plain = run(before, 1);
    if (plain.screen !== "dashboard") throw new Error("left the dashboard");
    expect({ ...after.dashboard, lastSave: null, saveNotice: null }).toEqual(plain.dashboard);
  });

  it("is never made as a flight starts", () => {
    const t = world.targets.findIndex((x) => x.kind === "dome");
    const target = world.targets[t];
    const dashboard = { ...fresh(), pos: { x: target.col, y: target.row + 2 }, mode: "targeting" as const, purpose: "missile" as const, cross: { col: target.col, row: target.row }, target: t };
    const out = run({ screen: "dashboard", dashboard }, 1, press("activate", "save"));
    expect(out.screen).toBe("flight");
    if (out.screen === "flight") expect(out.dashboard.lastSave).toBeNull();
  });
});

describe("autosave", () => {
  /** A world of one ruined dome holding a part, with the robot standing on it. */
  function onPart(over: Partial<DashboardState> = {}): { s: DashboardState; world: World } {
    const dome: Target = { col: 5, row: 5, kind: "dome", supplies: [], part: 0, network: 1 };
    return { s: { ...fresh(), pos: { x: 5, y: 5 }, ruins: [0], ...over }, world: { ...world, targets: [dome] } };
  }

  it("collecting a part autosaves at once when not threatened", () => {
    const { s, world: w } = onPart();
    const collected = stepDashboard(s, [], DT, w).state;
    expect(collected.autosaveDue).toBe(true);
    const saved = stepSaves(collected, [], w);
    expect(saved.autosaveDue).toBe(false);
    expect(saved.lastSave?.kind).toBe("auto");
    expect(saved.saveNotice?.text).toBe("AUTOSAVED");
  });

  it("a part found under threat waits, and saves when the threat is over", () => {
    const { s, world: w } = onPart({ breatherUntil: 5 });
    const waiting = stepSaves(stepDashboard(s, [], DT, w).state, [], w);
    expect(waiting.autosaveDue).toBe(true);
    expect(waiting.lastSave).toBeNull();
    const later = stepSaves({ ...waiting, time: 6 }, [], w);
    expect(later.lastSave).toEqual({ kind: "auto", at: 6 });
  });
});

describe("what a save holds", () => {
  /** A game that has been played a little: walking across the map, with the clock and enemies moving. */
  function played(): DashboardState {
    const s = fresh();
    const route = routeTo(s, { col: s.pos.x + 12, row: s.pos.y + 6 }, world) ?? [];
    const out = run({ screen: "dashboard", dashboard: { ...s, route } }, 900);
    if (out.screen !== "dashboard") throw new Error("expected to stay on the dashboard");
    return out.dashboard;
  }

  it("a round trip gives back an equal state", () => {
    const s = played();
    const slot = decodeSave(encodeSave(s, "manual", 1, config), config);
    if (slot?.status !== "ok") throw new Error("not loaded");
    expect(slot.save.dashboard).toEqual(s);
  });

  it("play goes on the same from a loaded save as without it", () => {
    const s = played();
    const slot = decodeSave(encodeSave(s, "manual", 1, config), config);
    if (slot?.status !== "ok") throw new Error("not loaded");
    let a: AppState = { screen: "dashboard", dashboard: s };
    let b: AppState = { screen: "dashboard", dashboard: slot.save.dashboard };
    const route = { ...press("down", "activate") };
    for (let i = 0; i < 1200; i++) {
      const input = i % 200 === 0 ? route : idle;
      a = updateApp(a, input, DT, config, () => 1);
      b = updateApp(b, input, DT, config, () => 1);
    }
    expect(b).toEqual(a);
  });

  it("a save from another version is refused, not loaded", () => {
    const other = encodeSave(fresh(), "manual", 1, { ...config, localMap: { ...config.localMap, worldSeed: 99 } });
    expect(decodeSave(other, config)).toEqual({ status: "refused", reason: "version" });
  });

  it("a damaged save is refused, and an empty slot holds nothing", () => {
    expect(decodeSave("{not json", config)).toEqual({ status: "refused", reason: "corrupt" });
    expect(decodeSave(JSON.stringify({ stamp: saveStamp(config), kind: "manual" }), config)).toEqual({ status: "refused", reason: "corrupt" });
    expect(decodeSave(null, config)).toBeNull();
  });

  it("the stamp follows the config", () => {
    expect(saveStamp(config)).toBe(saveStamp(config));
    expect(saveStamp({ ...config, death: { ...config.death, restartAfterSeconds: 3 } })).not.toBe(saveStamp(config));
  });
});

describe("the chooser", () => {
  const older = fileOf({ ...fresh(), time: 10 }, "manual", 100);
  const newer = fileOf({ ...fresh(), time: 20 }, "auto", 200);
  const both: SaveSlots = { manual: { status: "ok", save: older }, auto: { status: "ok", save: newer } };

  it("offers the save, the autosave, then a new game, starting on the newer save", () => {
    const options = menuOptions(both);
    expect(options.map((o) => o.kind)).toEqual(["load", "load", "new"]);
    expect(defaultChoice(options)).toBe(1);
    expect(defaultChoice(menuOptions(NO_SAVES))).toBe(0);
  });

  it("skips a refused save when moving", () => {
    const options = menuOptions({ manual: { status: "refused", reason: "version" }, auto: { status: "ok", save: newer } });
    expect(stepMenu(1, ["up"], options).choice).toBe(1);
    expect(stepMenu(1, ["down"], options).choice).toBe(2);
  });

  it("Esc always starts a new game", () => {
    expect(stepMenu(undefined, ["cancel"], menuOptions(both)).picked).toEqual({ kind: "new" });
  });
});

describe("after death", () => {
  const dead: AppState = { screen: "destroyed", cause: "shields", elapsed: config.death.restartAfterSeconds, seed: 1, from: null };
  const saved = fileOf({ ...fresh(), time: 42, missiles: 1 }, "manual", 5);
  const saves: SaveSlots = { manual: { status: "ok", save: saved }, auto: null };

  it("the last save loads", () => {
    const out = updateApp(dead, press("activate"), DT, config, () => 1, saves);
    if (out.screen !== "dashboard") throw new Error("not loaded");
    expect({ ...out.dashboard, saveNotice: null }).toEqual(saved.dashboard);
    expect(out.dashboard.saveNotice?.text).toBe("SAVE LOADED");
  });

  it("with no save, a new game starts", () => {
    expect(updateApp(dead, press("activate"), DT, config, () => 1, NO_SAVES)).toEqual(createAppState(config));
  });

  it("a new game can be chosen over the save", () => {
    const moved = updateApp(dead, press("down"), DT, config, () => 1, saves);
    expect(updateApp(moved, press("activate"), DT, config, () => 1, saves)).toEqual(createAppState(config));
  });

  it("nothing is taken before the wreck has shown", () => {
    const early: AppState = { ...dead, elapsed: 0 };
    expect(updateApp(early, press("activate"), DT, config, () => 1, saves).screen).toBe("destroyed");
  });

  it("winning leaves the saves alone and starts a new game", () => {
    const won: AppState = { screen: "won", elapsed: config.victory.restartAfterSeconds, summary: { seconds: 1, machinesDestroyed: 0, missilesFired: 0 } };
    expect(updateApp(won, press("activate"), DT, config, () => 1, saves)).toEqual(createAppState(config));
  });
});

describe("opening the page", () => {
  const saved = fileOf({ ...fresh(), time: 7 }, "auto", 5);
  const saves: SaveSlots = { manual: null, auto: { status: "ok", save: saved } };

  it("continues the save, or starts afresh", () => {
    const title: AppState = { screen: "title" };
    const loaded = updateApp(title, press("activate"), DT, config, () => 1, saves);
    expect(loaded.screen === "dashboard" && loaded.dashboard.time).toBe(7);
    expect(updateApp(title, press("cancel"), DT, config, () => 1, saves)).toEqual(createAppState(config));
  });

  it("sounds only when the player moves the choice, and confirms a load", () => {
    const title: AppState = { screen: "title" };
    const still = updateApp(title, idle, DT, config, () => 1, saves);
    expect(eventsBetween(title, still, config)).toEqual([]);
    const moved = updateApp(title, press("down"), DT, config, () => 1, saves);
    expect(eventsBetween(title, moved, config)).toEqual(["select"]);
    const loaded = updateApp(title, press("activate"), DT, config, () => 1, saves);
    expect(eventsBetween(title, loaded, config)).toEqual(["confirm"]);
  });
});
