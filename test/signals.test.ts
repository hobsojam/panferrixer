import { describe, expect, it } from "vitest";
import { updateApp, type AppState } from "../src/app";
import { config } from "../src/config";
import { createDashboardState, worldFor } from "../src/dashboard";
import { EMPTY_LOG, record, type EventLog, type GameEventBody } from "../src/events";
import { generateWorld, type Target } from "../src/local-map";
import { QUIET_DECODER, lineSeconds, signalText, stepDecoder, unitName, type DecoderState, type SignalWorld } from "../src/signals";
import { DECODER_PART, partDescription } from "../src/upgrades";
import { MANY_WORLDS_TIMEOUT_MS } from "./helpers";

// The signal decoder (#126): a 7th part that reads the machines' messages, every one from a real
// game event (#127).
const cfg = config.decoder;
const enemy = (kind: Target["kind"], network: number): Target => ({ col: 0, row: 0, kind, supplies: [], network });

// Networks 0 and 1 are neighbours; 2 is out of range of 0.
const world: SignalWorld = {
  targets: [enemy("hunter", 0), enemy("patroller", 0), enemy("patroller", 0), enemy("hauler", 1), enemy("hunter", 2), enemy("assessor", 2), enemy("listener", 2), enemy("defender", 1), { ...enemy("hunter", 0), defences: { jammer: true } }, { ...enemy("hunter", 0), defences: { jammer: true } }, { ...enemy("defender", 1), defences: { pointDefence: true, jammer: true } }],
  neighbours: [[1], [0, 2], [1]],
};
const HUNTER = 0;
const PATROL_1 = 1;
const PATROL_2 = 2;
const HAULER = 3;
const FAR_HUNTER = 4;
const ASSESSOR = 5;
const LISTENER = 6;
const DEFENDER = 7;
const BLINDER_1 = 8;
const BLINDER_2 = 9;
const BASTION = 10;

/** Events recorded in order; each is `[time, event, network]`. */
function logOf(...events: [number, GameEventBody, number][]): EventLog {
  return events.reduce((log, [time, event, network]) => record(log, { ...event, time, network, at: { x: 0, y: 0 } }), EMPTY_LOG);
}

/** Runs the decoder at `now` from where the robot is (network 0 by default), with the decoder held. */
function hear(log: EventLog, now: number, d: DecoderState = QUIET_DECODER, here = 0, held = true): DecoderState {
  return stepDecoder(d, log, now, here, held, world, cfg);
}

const line = (d: DecoderState) => (d.showing ? signalText(d.showing.signal) : null);

describe("naming", () => {
  it("names an enemy by its kind and its number among its kind in its home network", () => {
    expect(unitName(HUNTER, world)).toBe("HUNTER 1");
    expect(unitName(PATROL_1, world)).toBe("PATROL 1");
    expect(unitName(PATROL_2, world)).toBe("PATROL 2");
    expect(unitName(FAR_HUNTER, world)).toBe("HUNTER 1");
    expect(unitName(DEFENDER, world)).toBe("DEFENDER 1");
  });

  it("names a hardened enemy by its own name, numbered among its own (#115)", () => {
    expect(unitName(BLINDER_1, world)).toBe("BLINDER 1");
    expect(unitName(BLINDER_2, world)).toBe("BLINDER 2");
    expect(unitName(BASTION, world)).toBe("BASTION 1");
    // The plain hunter in the same network is still HUNTER 1: blinders do not count among hunters.
    expect(unitName(HUNTER, world)).toBe("HUNTER 1");
  });

  it("names a boss with no number", () => {
    expect(unitName(ASSESSOR, world)).toBe("ASSESSOR");
    expect(unitName(LISTENER, world)).toBe("LISTENER");
  });
});

describe("each signal comes from its event", () => {
  const cases: [GameEventBody, number, string][] = [
    [{ kind: "robotReported" }, 0, "NET 1: INTRUDER LOGGED"],
    [{ kind: "helpCalled", enemy: PATROL_1, helper: HUNTER }, 0, "NET 1: ASSISTANCE REQUIRED"],
    [{ kind: "buildStarted", enemy: HUNTER, dome: 0 }, 0, "NET 1: UNIT UNDER CONSTRUCTION"],
    [{ kind: "underFire", enemy: PATROL_2 }, 0, "NET 1: PATROL 2 INCOMING"],
    [{ kind: "enemyDestroyed", enemy: HUNTER }, 0, "NET 1: HUNTER 1 NOT RESPONDING"],
    [{ kind: "enemyDestroyed", enemy: HAULER }, 1, "NET 2: DELIVERY OVERDUE"],
    [{ kind: "enemyAlerted", enemy: HUNTER }, 0, "NET 1: HUNTER 1 CONTACT"],
    [{ kind: "bossOut", enemy: ASSESSOR }, 2, "ALL NETWORKS: ASSESSOR DEPLOYED"],
    [{ kind: "bossOut", enemy: LISTENER }, 2, "ALL NETWORKS: LISTENER DEPLOYED"],
    [{ kind: "townReached", enemy: ASSESSOR }, 2, "NET 3: ASSESSMENT IN PROGRESS"],
  ];
  for (const [event, network, text] of cases) {
    it(`${event.kind} sends ${text}`, () => {
      expect(line(hear(logOf([1, event, network]), 1))).toBe(text);
    });
  }
});

describe("gating", () => {
  it("shows nothing before the decoder is collected", () => {
    const log = logOf([1, { kind: "robotReported" }, 0], [1, { kind: "enemyAlerted", enemy: HUNTER }, 0]);
    const d = hear(log, 1, QUIET_DECODER, 0, false);
    expect(d.showing).toBeNull();
    expect(d.queue).toEqual([]);
  });

  it("does not replay what happened before it was collected", () => {
    const log = logOf([1, { kind: "robotReported" }, 0]);
    const before = hear(log, 1, QUIET_DECODER, 0, false);
    expect(hear(log, 2, before).showing).toBeNull();
  });

  it("the decoder is the last part, and says so when it is collected", () => {
    expect(DECODER_PART).toBe(config.localMap.partCount - 1);
    expect(partDescription(DECODER_PART, config)).toBe("SIGNAL DECODER");
  });
});

describe("range", () => {
  it("hears the robot's network and its neighbours, not further", () => {
    expect(line(hear(logOf([1, { kind: "enemyAlerted", enemy: HUNTER }, 0]), 1))).not.toBeNull();
    expect(line(hear(logOf([1, { kind: "enemyAlerted", enemy: DEFENDER }, 1]), 1))).not.toBeNull();
    expect(line(hear(logOf([1, { kind: "enemyAlerted", enemy: FAR_HUNTER }, 2]), 1))).toBeNull();
  });

  it("hears urgent signals from anywhere", () => {
    expect(line(hear(logOf([1, { kind: "townReached", enemy: ASSESSOR }, 2]), 1))).toBe("NET 3: ASSESSMENT IN PROGRESS");
    expect(line(hear(logOf([1, { kind: "robotReported" }, 2]), 1))).toBe("NET 3: INTRUDER LOGGED");
  });

  it("judges range by the enemy's home network, wherever it is", () => {
    // The far hunter's home is network 2: from network 1, a neighbour, it is heard.
    expect(line(hear(logOf([1, { kind: "enemyAlerted", enemy: FAR_HUNTER }, 2]), 1, QUIET_DECODER, 1))).toBe("NET 3: HUNTER 1 CONTACT");
  });
});

describe("priority and expiry", () => {
  it("an urgent signal replaces the current line at once", () => {
    const local = hear(logOf([1, { kind: "enemyAlerted", enemy: HUNTER }, 0]), 1);
    const log = record(EMPTY_LOG, { kind: "enemyAlerted", enemy: HUNTER, time: 1, network: 0, at: { x: 0, y: 0 } });
    const urgent = record(log, { kind: "robotReported", time: 2, network: 0, at: { x: 0, y: 0 } });
    expect(line(hear(urgent, 2, local))).toBe("NET 1: INTRUDER LOGGED");
  });

  it("each line holds, then the next waiting one follows", () => {
    const log = logOf([1, { kind: "enemyAlerted", enemy: HUNTER }, 0], [1, { kind: "underFire", enemy: PATROL_1 }, 0]);
    const first = hear(log, 1);
    expect(line(first)).toBe("NET 1: HUNTER 1 CONTACT");
    // Typed out, held, then faded.
    const lasts = lineSeconds(first.showing!.signal, cfg);
    expect(lasts).toBeCloseTo("NET 1: HUNTER 1 CONTACT".length / cfg.charsPerSecond + cfg.holdSeconds + cfg.fadeSeconds, 9);
    expect(line(hear(log, 1 + lasts - 0.1, first))).toBe("NET 1: HUNTER 1 CONTACT");
    expect(line(hear(log, 1 + lasts, first))).toBe("NET 1: PATROL 1 INCOMING");
  });

  it("a background signal waits while a local one waits", () => {
    const log = logOf([1, { kind: "buildStarted", enemy: HUNTER, dome: 0 }, 0], [1, { kind: "enemyAlerted", enemy: PATROL_1 }, 0]);
    expect(line(hear(log, 1))).toBe("NET 1: PATROL 1 CONTACT");
  });

  it("a local signal not shown in time is dropped", () => {
    const log = logOf([1, { kind: "robotReported" }, 0], [1, { kind: "enemyAlerted", enemy: HUNTER }, 0]);
    // The urgent line holds; by the time it ends the local one is too old.
    let d = hear(log, 1);
    d = hear(log, 1 + cfg.localExpirySeconds, { ...d, showing: { ...d.showing!, since: 1 + cfg.localExpirySeconds - 1 } });
    expect(d.queue).toEqual([]);
    d = hear(log, 1 + cfg.localExpirySeconds + lineSeconds(d.showing!.signal, cfg), d);
    expect(d.showing).toBeNull();
  });

  it("a background signal waits longer than a local one", () => {
    const log = logOf([1, { kind: "robotReported" }, 0], [1, { kind: "buildStarted", enemy: HUNTER, dome: 0 }, 0]);
    let d = hear(log, 1);
    d = hear(log, 1 + cfg.localExpirySeconds + 1, { ...d, showing: { ...d.showing!, since: 1 + cfg.localExpirySeconds - 1 } });
    expect(d.queue).toHaveLength(1);
    expect(hear(log, 1 + cfg.backgroundExpirySeconds, d).queue).toEqual([]);
  });
});

describe("merging and repeats", () => {
  it("merges a burst of one kind from one network into one line", () => {
    const log = logOf(
      [1, { kind: "robotReported" }, 0],
      [1, { kind: "enemyAlerted", enemy: HUNTER }, 0],
      [1, { kind: "enemyAlerted", enemy: PATROL_1 }, 0],
      [1, { kind: "enemyAlerted", enemy: PATROL_2 }, 0]
    );
    const d = hear(log, 1);
    expect(d.queue).toHaveLength(1);
    expect(signalText(d.queue[0])).toBe("NET 1: 3 UNITS RESPONDING");
  });

  it("the same enemy does not send the same message again soon", () => {
    const twice = logOf([1, { kind: "enemyAlerted", enemy: HUNTER }, 0], [5, { kind: "enemyAlerted", enemy: HUNTER }, 0]);
    let d = hear(twice, 5);
    expect(d.queue).toEqual([]);
    const later = record(twice, { kind: "enemyAlerted", enemy: HUNTER, time: 1 + cfg.repeatSeconds, network: 0, at: { x: 0, y: 0 } });
    d = hear(later, 1 + cfg.repeatSeconds, { ...d, showing: null });
    expect(line(d)).toBe("NET 1: HUNTER 1 CONTACT");
  });

  it("the same enemy can still send a different message", () => {
    const log = logOf([1, { kind: "underFire", enemy: HUNTER }, 0], [2, { kind: "enemyDestroyed", enemy: HUNTER }, 0]);
    expect(hear(log, 2).queue.map(signalText)).toEqual(["NET 1: HUNTER 1 NOT RESPONDING"]);
  });
});

describe("comms centres", () => {
  it("enemy and boss signals need no comms centre", () => {
    // This world has none at all.
    expect(world.targets.some((t) => t.kind === "commsCentre")).toBe(false);
    const log = logOf([1, { kind: "bossOut", enemy: ASSESSOR }, 2]);
    expect(line(hear(log, 1))).toBe("ALL NETWORKS: ASSESSOR DEPLOYED");
    expect(line(hear(logOf([1, { kind: "enemyDestroyed", enemy: HUNTER }, 0]), 1))).toBe("NET 1: HUNTER 1 NOT RESPONDING");
  });
});

describe("placing the decoder", () => {
  function check(seed: number) {
    const { targets, bands } = generateWorld({ ...config.localMap, worldSeed: seed });
    const decoder = targets.filter((t) => t.part === DECODER_PART);
    expect(decoder, `seed ${seed}`).toHaveLength(1);
    expect(bands[decoder[0].network], `seed ${seed}: the decoder in a ${bands[decoder[0].network]} town`).toBe("near");
    expect(decoder[0].network, `seed ${seed}: the decoder in the start town`).not.toBe(config.localMap.startTown);
  }

  it("always lies in a near town other than the start town", () => {
    for (let seed = 1; seed <= 25; seed++) check(seed);
  }, MANY_WORLDS_TIMEOUT_MS);
});

describe("in the app", () => {
  const real = worldFor(config);
  const hunter = real.targets.findIndex((t) => t.kind === "hunter" && t.network === config.dashboard.startNode);

  function dashboardWith(parts: number[]): AppState {
    const base = createDashboardState(config);
    const events = record(EMPTY_LOG, { kind: "enemyAlerted", enemy: hunter, time: 0, network: real.targets[hunter].network, at: { x: 0, y: 0 } });
    return { screen: "dashboard", dashboard: { ...base, parts, events } };
  }

  it("the dashboard shows a signal once the decoder is held", () => {
    const step = (s: AppState) => updateApp(s, { actions: [], steering: 0 }, 1 / 60, config, () => 1);
    const without = step(dashboardWith([]));
    const fitted = step(dashboardWith([DECODER_PART]));
    if (without.screen !== "dashboard" || fitted.screen !== "dashboard") throw new Error("left the dashboard");
    expect(without.dashboard.decoder.showing).toBeNull();
    expect(fitted.dashboard.decoder.showing?.signal.topic).toBe("contact");
  });
});
