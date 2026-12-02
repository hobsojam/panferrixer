import type { Config } from "./config";
import { eventsSince, type EventLog, type GameEvent } from "./events";
import { lookOf, type Look } from "./hardened";
import type { Target } from "./local-map";

/**
 * The signal decoder (#126): the robot reads the machines' own messages. Every signal comes from
 * a real game event (#127), never invented. The filter is a pure function of the events, the
 * time and where the robot is, so it can be tested without drawing anything.
 *
 * - **Range:** the decoder hears the robot's network and its neighbours. Urgent signals are heard
 *   from anywhere. A signal names, and is heard by, the enemy's home network, even when it has
 *   roamed (decided, author).
 * - **Urgent** (a boss out, the assessor arriving, the robot reported): shown at once, replacing
 *   the current line.
 * - **Local** (an enemy nearby alerted, calling help, under fire or gone silent): queued, and
 *   dropped if not shown within `localExpirySeconds` of happening.
 * - **Background** (builds, overdue deliveries): shown only when nothing else waits.
 * - A burst of one kind from one network merges into one line (`NET 2: 3 UNITS RESPONDING`), and
 *   the same enemy does not send the same message again within `repeatSeconds`.
 * - **Shown** as one line, typed out, held, then faded (`lineSeconds`, `lineView`).
 * - **Held** during flights and attacks: events wait in the log, and on return `catchUp` shows at
 *   most the most important one that is still true.
 */

export type Priority = "urgent" | "local" | "background";

export type Topic = "intruder" | "assistance" | "construction" | "incoming" | "silent" | "overdue" | "contact" | "deployed" | "assessment";

export interface Signal {
  topic: Topic;
  priority: Priority;
  network: number; // the network it concerns: the enemy's home network
  unit: string | null; // the one unit it names, such as HUNTER 1; null once merged or when it names none
  count: number; // how many events it stands for, once merged
  time: number; // when the first of them happened
  senders: number[]; // the enemies it comes from, for the map's pulse and the "still true" check
}

export interface DecoderState {
  read: number; // the number of the next event to read from the log
  queue: Signal[]; // local and background signals waiting, oldest first
  showing: { signal: Signal; since: number } | null; // the line on the dashboard
  sent: Record<string, number>; // per enemy and topic: when it last sent, for the repeat cooldown
}

export const QUIET_DECODER: DecoderState = { read: 0, queue: [], showing: null, sent: {} };

/** What the decoder needs to know about the world. */
export interface SignalWorld {
  targets: readonly Target[];
  neighbours: readonly (readonly number[])[];
}

const UNIT_WORDS: Partial<Record<Look, string>> = {
  hunter: "HUNTER",
  defender: "DEFENDER",
  patroller: "PATROL",
  hauler: "HAULER",
  listener: "LISTENER",
  assessor: "ASSESSOR",
  blinder: "BLINDER",
  warden: "WARDEN",
  bastion: "BASTION",
};

/**
 * How a signal names an enemy: its kind and its number among its kind in its home network,
 * counting from 1 (decided, author). A hardened enemy goes by its own name and is numbered among
 * its own (#115). A boss is one of a kind, so it has no number.
 */
export function unitName(index: number, world: SignalWorld): string {
  const t = world.targets[index];
  const look = lookOf(t);
  const word = UNIT_WORDS[look] ?? "UNIT";
  if (t.kind === "listener" || t.kind === "assessor") return word;
  const number = world.targets.filter((o, i) => i <= index && lookOf(o) === look && o.network === t.network).length;
  return `${word} ${number}`;
}

/** The signal an event sends, or null when it sends none. Wording is provisional (#126). */
export function signalFor(event: GameEvent, world: SignalWorld): (Signal & { enemy: number | null }) | null {
  const enemy = "enemy" in event ? event.enemy : null;
  const base = { network: event.network, count: 1, time: event.time, senders: enemy === null ? [] : [enemy] };
  const unit = enemy === null ? null : unitName(enemy, world);
  switch (event.kind) {
    case "robotReported":
      return { ...base, topic: "intruder", priority: "urgent", unit: null, enemy };
    case "bossOut":
      return { ...base, topic: "deployed", priority: "urgent", unit, enemy };
    case "townReached":
      return { ...base, topic: "assessment", priority: "urgent", unit: null, enemy };
    case "enemyAlerted":
      return { ...base, topic: "contact", priority: "local", unit, enemy };
    case "helpCalled":
      return { ...base, topic: "assistance", priority: "local", unit, enemy };
    case "underFire":
      return { ...base, topic: "incoming", priority: "local", unit, enemy };
    case "enemyDestroyed":
      // A hauler is missed by the network waiting for its load, not reported lost.
      if (world.targets[event.enemy].kind === "hauler") return { ...base, topic: "overdue", priority: "background", unit: null, enemy };
      return { ...base, topic: "silent", priority: "local", unit, enemy };
    case "buildStarted":
      return { ...base, topic: "construction", priority: "background", unit: null, enemy };
  }
}

/** The line a signal shows. Networks are numbered from 1. */
export function signalText(signal: Signal): string {
  const net = `NET ${signal.network + 1}`;
  const many = signal.count > 1;
  const who = signal.unit ?? "UNIT";
  switch (signal.topic) {
    case "intruder":
      return `${net}: INTRUDER LOGGED`;
    case "assistance":
      return `${net}: ASSISTANCE REQUIRED`;
    case "construction":
      return many ? `${net}: ${signal.count} UNITS UNDER CONSTRUCTION` : `${net}: UNIT UNDER CONSTRUCTION`;
    case "incoming":
      return many ? `${net}: ${signal.count} UNITS INCOMING` : `${net}: ${who} INCOMING`;
    case "silent":
      return many ? `${net}: ${signal.count} UNITS NOT RESPONDING` : `${net}: ${who} NOT RESPONDING`;
    case "overdue":
      return many ? `${net}: ${signal.count} DELIVERIES OVERDUE` : `${net}: DELIVERY OVERDUE`;
    case "contact":
      return many ? `${net}: ${signal.count} UNITS RESPONDING` : `${net}: ${who} CONTACT`;
    case "deployed":
      return `ALL NETWORKS: ${who} DEPLOYED`;
    case "assessment":
      return `${net}: ASSESSMENT IN PROGRESS`;
  }
}

/** Whether the decoder hears a network from where the robot is: its own, or a neighbour. */
export function inRange(network: number, here: number, world: SignalWorld): boolean {
  return network === here || (world.neighbours[here] ?? []).includes(network);
}

/**
 * One step of the decoder. `here` is the network the robot is in; `held` is whether it has the
 * decoder. Without it every event is read and dropped, so nothing old floods in when it is found.
 */
export function stepDecoder(d: DecoderState, log: EventLog, now: number, here: number, held: boolean, world: SignalWorld, cfg: Config["decoder"]): DecoderState {
  const events = eventsSince(log, d.read);
  if (!held) return events.length === 0 && d.read === log.next ? d : { ...QUIET_DECODER, read: log.next };

  const heard = hearAll(events, here, d.sent, world, cfg);
  let queue = d.queue;
  let showing = d.showing;
  for (const line of heard.signals) {
    if (line.priority === "urgent") {
      showing = { signal: line, since: now };
      continue;
    }
    const same = queue.findIndex((q) => q.topic === line.topic && q.network === line.network);
    queue =
      same >= 0
        ? queue.map((q, i) =>
            i === same ? { ...q, count: q.count + 1, unit: q.unit === line.unit ? q.unit : null, senders: [...q.senders, ...line.senders] } : q
          )
        : [...queue, line];
  }

  // Waiting signals go stale: a local one soon, a background one later.
  queue = queue.filter((q) => now - q.time < (q.priority === "local" ? cfg.localExpirySeconds : cfg.backgroundExpirySeconds));
  if (showing !== null && now - showing.since >= lineSeconds(showing.signal, cfg)) showing = null;
  if (showing === null) {
    const next = queue.find((q) => q.priority === "local") ?? queue[0];
    if (next) {
      showing = { signal: next, since: now };
      queue = queue.filter((q) => q !== next);
    }
  }
  return { read: log.next, queue, showing, sent: heard.sent };
}

/** The signals a run of events sends, within range and outside the repeat cooldown, in order. */
function hearAll(
  events: readonly GameEvent[],
  here: number,
  sent: Record<string, number>,
  world: SignalWorld,
  cfg: Config["decoder"]
): { signals: Signal[]; sent: Record<string, number> } {
  const signals: Signal[] = [];
  let out = sent;
  for (const event of events) {
    const signal = signalFor(event, world);
    if (signal === null) continue;
    if (signal.priority !== "urgent" && !inRange(signal.network, here, world)) continue;
    const { enemy, ...line } = signal;
    if (enemy !== null) {
      const key = `${enemy}:${line.topic}`;
      if (out[key] !== undefined && event.time - out[key] < cfg.repeatSeconds) continue;
      out = { ...out, [key]: event.time };
    }
    signals.push(line);
  }
  return { signals, sent: out };
}

const RANK: Record<Priority, number> = { urgent: 0, local: 1, background: 2 };

/**
 * Back on the dashboard after a flight or an attack (#126). Signals were held while it lasted:
 * now at most one is shown, the most important that is still true (`stillTrue`), the latest of
 * its rank. Everything else that waited is dropped, so the player is not met by a backlog.
 */
export function catchUp(
  d: DecoderState,
  log: EventLog,
  now: number,
  here: number,
  held: boolean,
  world: SignalWorld,
  cfg: Config["decoder"],
  stillTrue: (signal: Signal) => boolean
): DecoderState {
  if (!held) return { ...QUIET_DECODER, read: log.next };
  const heard = hearAll(eventsSince(log, d.read), here, d.sent, world, cfg);
  const candidates = [...(d.showing ? [d.showing.signal] : []), ...d.queue, ...heard.signals].filter(stillTrue);
  let best: Signal | null = null;
  for (const c of candidates) {
    if (best === null || RANK[c.priority] < RANK[best.priority] || (RANK[c.priority] === RANK[best.priority] && c.time >= best.time)) best = c;
  }
  return { read: log.next, queue: [], showing: best === null ? null : { signal: best, since: now }, sent: heard.sent };
}

/** How long a line stays: typed out, held, then faded. */
export function lineSeconds(signal: Signal, cfg: Config["decoder"]): number {
  return signalText(signal).length / cfg.charsPerSecond + cfg.holdSeconds + cfg.fadeSeconds;
}

/** What the line shows now: the part typed so far and how bright it is, or null when nothing shows. */
export function lineView(d: DecoderState, now: number, cfg: Config["decoder"]): { text: string; alpha: number; signal: Signal } | null {
  if (d.showing === null) return null;
  const age = now - d.showing.since;
  const total = lineSeconds(d.showing.signal, cfg);
  if (age >= total) return null;
  const full = signalText(d.showing.signal);
  const typed = Math.min(full.length, Math.floor(age * cfg.charsPerSecond));
  const alpha = Math.max(0, Math.min(1, (total - age) / cfg.fadeSeconds));
  return { text: full.slice(0, typed), alpha, signal: d.showing.signal };
}
