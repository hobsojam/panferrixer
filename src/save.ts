import type { Config } from "./config";
import { createDashboardState, type Action, type DashboardState } from "./dashboard";

/**
 * Saving (#136; design-notes 3, item 19). Pure: what a save holds, how it is written and read
 * back, and the chooser that offers saves on death and on opening the page. The browser's
 * storage is touched only in main.ts.
 *
 * - **Two slots (decided, author):** a manual save (the S key, refused while threatened) and an
 *   autosave (after a part is collected, once the robot is not threatened). Each keeps its latest.
 * - **What is saved:** the dashboard state only. The world is generated from the config's seed,
 *   so it is not stored. Saves are made on the dashboard only, never in a flight or an attack.
 *   The dashboard's own chance rolls are seeded from its clock, so a loaded game plays on
 *   exactly as the original would have.
 * - **Version:** each save is stamped with the save format, the config and the shape of the
 *   dashboard state. A save whose stamp differs is refused with a message, never loaded. There
 *   is no migration.
 */

export type SaveKind = "manual" | "auto";

/** The save format: raise it when the meaning of saved state changes but not its shape. */
export const SAVE_FORMAT = 1;

export const SAVE_KEYS: Record<SaveKind, string> = { manual: "panferrixer.save.manual", auto: "panferrixer.save.auto" };

export interface SaveFile {
  stamp: string;
  kind: SaveKind;
  savedAt: number; // wall-clock milliseconds, to tell which slot is newer
  dashboard: DashboardState;
}

/** A slot as read from storage: a save that can be loaded, one that is refused, or nothing. */
export type Slot = { status: "ok"; save: SaveFile } | { status: "refused"; reason: "version" | "corrupt" } | null;

export interface SaveSlots {
  manual: Slot;
  auto: Slot;
}

export const NO_SAVES: SaveSlots = { manual: null, auto: null };

const stamps = new WeakMap<Config, string>();

/** The stamp a save from this build and config carries. */
export function saveStamp(cfg: Config): string {
  let stamp = stamps.get(cfg);
  if (stamp === undefined) {
    stamp = `${SAVE_FORMAT}:${hash(JSON.stringify(cfg))}:${hash(shapeOf(createDashboardState(cfg)))}`;
    stamps.set(cfg, stamp);
  }
  return stamp;
}

export function encodeSave(dashboard: DashboardState, kind: SaveKind, savedAt: number, cfg: Config): string {
  const file: SaveFile = { stamp: saveStamp(cfg), kind, savedAt, dashboard };
  return JSON.stringify(file);
}

export function decodeSave(text: string | null, cfg: Config): Slot {
  if (text === null) return null;
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return { status: "refused", reason: "corrupt" };
  }
  if (!isObject(file) || typeof file.stamp !== "string") return { status: "refused", reason: "corrupt" };
  if (file.stamp !== saveStamp(cfg)) return { status: "refused", reason: "version" };
  if ((file.kind !== "manual" && file.kind !== "auto") || typeof file.savedAt !== "number" || !isObject(file.dashboard)) {
    return { status: "refused", reason: "corrupt" };
  }
  return { status: "ok", save: file as unknown as SaveFile };
}

/** One line of the chooser. */
export type MenuOption = { kind: "load"; save: SaveFile } | { kind: "refused"; slot: SaveKind; reason: "version" | "corrupt" } | { kind: "new" };

/** The chooser's lines: the manual save, the autosave, then a new game. Empty slots are left out. */
export function menuOptions(saves: SaveSlots): MenuOption[] {
  const options: MenuOption[] = [];
  for (const slot of ["manual", "auto"] as const) {
    const s = saves[slot];
    if (s?.status === "ok") options.push({ kind: "load", save: s.save });
    else if (s?.status === "refused") options.push({ kind: "refused", slot, reason: s.reason });
  }
  options.push({ kind: "new" });
  return options;
}

/** Whether there is anything to offer beyond a new game. */
export function hasSaves(saves: SaveSlots): boolean {
  return saves.manual !== null || saves.auto !== null;
}

/** The line chosen at first: the newer of the saves that can be loaded, else a new game. */
export function defaultChoice(options: readonly MenuOption[]): number {
  let best = options.length - 1;
  options.forEach((o, i) => {
    const b = options[best];
    if (o.kind === "load" && (b.kind !== "load" || o.save.savedAt > b.save.savedAt)) best = i;
  });
  return best;
}

/**
 * One step of the chooser. Up and down move between the lines that can be chosen (a refused save
 * cannot); Space takes the chosen line; Esc starts a new game.
 */
export function stepMenu(
  choice: number | undefined,
  actions: readonly Action[],
  options: readonly MenuOption[]
): { choice: number | undefined; picked: MenuOption | null } {
  // Unset until the player moves: the default line, which is not a choice they made.
  let at = choice ?? defaultChoice(options);
  let moved = false;
  for (const action of actions) {
    if (action === "cancel") return { choice: at, picked: { kind: "new" } };
    if (action === "activate") return { choice: at, picked: options[at] };
    if (action === "up" || action === "down") {
      const step = action === "up" ? -1 : 1;
      for (let i = at + step; i >= 0 && i < options.length; i += step) {
        if (options[i].kind !== "refused") {
          at = i;
          moved = true;
          break;
        }
      }
    }
  }
  return { choice: moved || choice !== undefined ? at : undefined, picked: null };
}

/** The shape of a value: its keys and the types of their values, for the stamp. */
function shapeOf(value: unknown): string {
  if (Array.isArray(value)) return "[]";
  if (isObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${k}:${shapeOf(value[k])}`)
      .join(",")}}`;
  }
  return value === null ? "null" : typeof value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** FNV-1a, 32 bits, as hex: short and stable, not for security. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
