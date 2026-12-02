import type { Target, TargetKind } from "./local-map";

/**
 * Hardened enemies' own names and looks (#115). A hardened hunter or defender is still a hunter
 * or defender in every rule (its kind, what it does, what it holds); only how it is shown and named
 * changes, from its defences. Named, like every machine, by what the investigator sees it do
 * (design-notes 4.13, decided, author):
 *
 * - **Blinder:** a hunter that jams, blinding the missile on its way in.
 * - **Warden:** a defender with point defence, guarding against missiles.
 * - **Bastion:** a far defender with both, a walking fortress.
 */
export type Variant = "blinder" | "warden" | "bastion";

/** What a target is drawn and named as: its kind, or a hardened variant of it. */
export type Look = TargetKind | Variant;

export function lookOf(t: Pick<Target, "kind" | "defences">): Look {
  const d = t.defences;
  if (!d) return t.kind;
  if (t.kind === "hunter" && (d.jammer || d.pointDefence)) return "blinder";
  if (t.kind === "defender" && d.jammer) return "bastion";
  if (t.kind === "defender" && d.pointDefence) return "warden";
  return t.kind;
}

/** A target's name in the readouts. */
export const LABELS: Record<Look, string> = {
  power: "POWER",
  hunter: "HUNTER",
  defender: "DEFENDER",
  patroller: "PATROLLER",
  hauler: "HAULER",
  listener: "LISTENER",
  assessor: "ASSESSOR",
  mine: "MINE",
  commsCentre: "COMMS CENTRE",
  dome: "DOME",
  blinder: "BLINDER",
  warden: "WARDEN",
  bastion: "BASTION",
};
