import { describe, expect, it } from "vitest";
import { updateApp, type AppState } from "../src/app";
import { config } from "../src/config";
import { createDashboardState, stillTrue, worldFor, type DashboardState } from "../src/dashboard";
import { EMPTY_LOG, record, type EventLog, type GameEventBody } from "../src/events";
import { createInitialState } from "../src/flight";
import { QUIET_DECODER, catchUp, lineSeconds, lineView, signalText, type DecoderState, type Signal } from "../src/signals";
import { eventsBetween } from "../src/sound";
import { DECODER_PART } from "../src/upgrades";

// The decoder's line and holding (#126, second step): typed out, held, faded; held during
// flights and attacks; frozen while time is stopped.
const cfg = config.decoder;
const world = worldFor(config);
const DT = 1 / 60;
const here = config.dashboard.startNode;
const hunter = world.targets.findIndex((t) => t.kind === "hunter" && t.network === here);
const dome = world.targets.findIndex((t) => t.kind === "dome" && t.network === here);

function signal(over: Partial<Signal> = {}): Signal {
  return { topic: "contact", priority: "local", network: here, unit: "HUNTER 1", count: 1, time: 0, senders: [hunter], ...over };
}

function showing(s: Signal, since = 0): DecoderState {
  return { ...QUIET_DECODER, showing: { signal: s, since } };
}

function logOf(...events: [number, GameEventBody, number][]): EventLog {
  return events.reduce((log, [time, event, network]) => record(log, { ...event, time, network, at: { x: 0, y: 0 } }), EMPTY_LOG);
}

describe("the line", () => {
  const s = signal();
  const text = signalText(s);
  const typing = text.length / cfg.charsPerSecond;

  it("types out, a character at a time", () => {
    expect(lineView(showing(s), 0, cfg)?.text).toBe("");
    expect(lineView(showing(s), 5 / cfg.charsPerSecond + 1e-6, cfg)?.text).toBe(text.slice(0, 5));
    expect(lineView(showing(s), typing, cfg)?.text).toBe(text);
  });

  it("holds at full brightness, then fades, then is gone", () => {
    expect(lineView(showing(s), typing + cfg.holdSeconds - 0.01, cfg)?.alpha).toBe(1);
    const fading = lineView(showing(s), typing + cfg.holdSeconds + cfg.fadeSeconds / 2, cfg)!;
    expect(fading.alpha).toBeCloseTo(0.5, 5);
    expect(lineView(showing(s), lineSeconds(s, cfg), cfg)).toBeNull();
  });

  it("is frozen while time is stopped in a chooser", () => {
    const state: AppState = {
      screen: "dashboard",
      dashboard: { ...createDashboardState(config), parts: [DECODER_PART], mode: "targeting", purpose: "missile", time: 1, decoder: showing(s, 0.5) },
    };
    let next: AppState = state;
    for (let i = 0; i < 120; i++) next = updateApp(next, { actions: [], steering: 0 }, DT, config, () => 1);
    if (next.screen !== "dashboard") throw new Error("left the dashboard");
    expect(next.dashboard.time).toBe(1);
    expect(lineView(next.dashboard.decoder, next.dashboard.time, cfg)).toEqual(lineView(state.dashboard.decoder, 1, cfg));
  });
});

describe("what is still true", () => {
  const base = createDashboardState(config);
  const is = (over: Partial<Signal>, s: Partial<DashboardState> = {}) => stillTrue(signal(over), { ...base, ...s });

  it("contact and assistance while the unit is alive and alerted", () => {
    expect(is({ topic: "contact" }, { alerted: [hunter] })).toBe(true);
    expect(is({ topic: "contact" })).toBe(false);
    expect(is({ topic: "assistance" }, { alerted: [hunter], ruins: [hunter] })).toBe(false);
  });

  it("not responding and overdue while the unit is still destroyed", () => {
    expect(is({ topic: "silent" }, { ruins: [hunter] })).toBe(true);
    expect(is({ topic: "silent" })).toBe(false);
    expect(is({ topic: "overdue" }, { ruins: [hunter] })).toBe(true);
  });

  it("incoming never: the missile has landed", () => {
    expect(is({ topic: "incoming" }, { alerted: [hunter] })).toBe(false);
  });

  it("under construction while the network is still building", () => {
    expect(is({ topic: "construction", senders: [] }, { builds: { [here]: { target: hunter, dome, progress: 0 } } })).toBe(true);
    expect(is({ topic: "construction", senders: [] })).toBe(false);
  });

  it("deployed and assessment while the boss is out and alive", () => {
    expect(is({ topic: "deployed" }, { bossesOut: [hunter] })).toBe(true);
    expect(is({ topic: "assessment" }, { bossesOut: [hunter], ruins: [hunter] })).toBe(false);
  });

  it("intruder logged while the comms centre still has the robot", () => {
    expect(is({ topic: "intruder", senders: [] }, { commsWatch: { [here]: 0 } })).toBe(true);
    expect(is({ topic: "intruder", senders: [] })).toBe(false);
  });
});

describe("catching up after a flight or an attack", () => {
  const always = () => true;

  it("shows the most important signal, and drops the rest", () => {
    const log = logOf(
      [1, { kind: "enemyAlerted", enemy: hunter }, here],
      [2, { kind: "robotReported" }, here],
      [3, { kind: "buildStarted", enemy: hunter, dome }, here]
    );
    const d = catchUp(QUIET_DECODER, log, 10, here, true, world, cfg, always);
    expect(d.showing?.signal.topic).toBe("intruder");
    expect(d.showing?.since).toBe(10);
    expect(d.queue).toEqual([]);
    expect(d.read).toBe(log.next);
  });

  it("skips what is no longer true", () => {
    const log = logOf([1, { kind: "robotReported" }, here], [2, { kind: "enemyAlerted", enemy: hunter }, here]);
    const d = catchUp(QUIET_DECODER, log, 10, here, true, world, cfg, (s) => s.topic !== "intruder");
    expect(d.showing?.signal.topic).toBe("contact");
  });

  it("weighs what was waiting before, and the line that was showing", () => {
    const waiting: DecoderState = { ...QUIET_DECODER, queue: [signal({ topic: "silent", time: 0 })], showing: { signal: signal({ topic: "construction", priority: "background" }), since: 0 } };
    expect(catchUp(waiting, EMPTY_LOG, 10, here, true, world, cfg, always).showing?.signal.topic).toBe("silent");
  });

  it("of one rank, the latest wins", () => {
    const log = logOf([1, { kind: "enemyAlerted", enemy: hunter }, here], [2, { kind: "enemyDestroyed", enemy: hunter }, here]);
    expect(catchUp(QUIET_DECODER, log, 10, here, true, world, cfg, always).showing?.signal.topic).toBe("silent");
  });

  it("shows nothing when nothing is true, or without the decoder", () => {
    const log = logOf([1, { kind: "robotReported" }, here]);
    expect(catchUp(QUIET_DECODER, log, 10, here, true, world, cfg, () => false).showing).toBeNull();
    expect(catchUp(QUIET_DECODER, log, 10, here, false, world, cfg, always).showing).toBeNull();
  });
});

describe("in the app", () => {
  /** A finished flight at the hunter, with the given events in the log while it flew. */
  function afterFlight(over: Partial<DashboardState>): Extract<AppState, { screen: "flight" }> {
    const dashboard = { ...createDashboardState(config), parts: [DECODER_PART], ...over };
    const flight = { ...createInitialState(1, config), phase: "miss" as const };
    return { screen: "flight", dashboard, flight, target: world.targets[hunter], targetIndex: hunter, shielded: false };
  }

  it("holds signals during a flight, then shows one still true on return, with a blip", () => {
    const events = logOf([0, { kind: "underFire", enemy: hunter }, here], [0.5, { kind: "enemyAlerted", enemy: hunter }, here]);
    const flying = afterFlight({ events, alerted: [hunter], time: 1 });
    // In flight, nothing is read.
    const still = updateApp({ ...flying, flight: { ...flying.flight, phase: "flight" } }, { actions: [], steering: 0 }, DT, config, () => 1);
    if (still.screen !== "flight") throw new Error("the flight ended");
    expect(still.dashboard.decoder).toEqual(QUIET_DECODER);
    // Back on the dashboard: INCOMING is no longer true, CONTACT is.
    const back = updateApp(flying, { actions: ["activate"], steering: 0 }, DT, config, () => 1);
    if (back.screen !== "dashboard") throw new Error("not back on the dashboard");
    expect(back.dashboard.decoder.showing?.signal.topic).toBe("contact");
    expect(back.dashboard.decoder.queue).toEqual([]);
    expect(eventsBetween(flying, back, config)).toContain("signal");
  });

  it("blips as a new line starts on the dashboard", () => {
    const prev: AppState = { screen: "dashboard", dashboard: { ...createDashboardState(config), parts: [DECODER_PART] } };
    const next: AppState = { screen: "dashboard", dashboard: { ...prev.dashboard, decoder: showing(signal(), 0) } };
    expect(eventsBetween(prev, next, config)).toContain("signal");
    expect(eventsBetween(next, next, config)).not.toContain("signal");
  });
});
