import { describe, expect, it } from "vitest";
import { ART, accentSplit } from "../src/building-art";
import { config } from "../src/config";
import { LABELS, lookOf, type Variant } from "../src/hardened";
import { worldFor } from "../src/dashboard";
import type { Target } from "../src/local-map";

// Hardened enemies' own names and looks (#115): shown differently, the same in every rule.
const VARIANTS: Variant[] = ["blinder", "warden", "bastion"];
const t = (kind: Target["kind"], defences?: Target["defences"]) => ({ kind, defences });

describe("which variant", () => {
  it("a jamming hunter is a blinder", () => {
    expect(lookOf(t("hunter", { jammer: true }))).toBe("blinder");
  });

  it("a defender with point defence is a warden, and one that also jams a bastion", () => {
    expect(lookOf(t("defender", { pointDefence: true }))).toBe("warden");
    expect(lookOf(t("defender", { pointDefence: true, jammer: true }))).toBe("bastion");
  });

  it("standard machines and the bosses keep their own looks", () => {
    expect(lookOf(t("hunter"))).toBe("hunter");
    expect(lookOf(t("defender", {}))).toBe("defender");
    expect(lookOf(t("patroller"))).toBe("patroller");
    // The bosses carry defences too, but they are one of a kind and already have their own look.
    expect(lookOf(t("listener", { jammer: true }))).toBe("listener");
    expect(lookOf(t("assessor", { pointDefence: true }))).toBe("assessor");
  });

  it("every hardened hunter and defender in the world has a variant, and no other does", () => {
    for (const target of worldFor(config).targets) {
      const hardened = target.defences !== undefined && (target.kind === "hunter" || target.kind === "defender");
      expect(VARIANTS.includes(lookOf(target) as Variant), `${target.kind}`).toBe(hardened);
    }
  });
});

describe("names and looks", () => {
  it("each variant has its own name", () => {
    expect(VARIANTS.map((v) => LABELS[v])).toEqual(["BLINDER", "WARDEN", "BASTION"]);
  });

  it("each variant has its own silhouette on the map, not its base machine's", () => {
    const simple = (look: keyof typeof ART) => JSON.stringify(ART[look].simple);
    expect(simple("blinder")).not.toBe(simple("hunter"));
    expect(simple("warden")).not.toBe(simple("defender"));
    expect(simple("bastion")).not.toBe(simple("defender"));
    expect(simple("bastion")).not.toBe(simple("warden"));
  });

  it("its weapons are picked out in the flight, and every accent names a real stroke", () => {
    for (const v of VARIANTS) {
      const { body, accent } = accentSplit(ART[v]);
      expect(Object.keys(accent).length, v).toBeGreaterThan(0);
      expect(Object.keys(accent).length, v).toBe(ART[v].accent!.length);
      expect(Object.keys(body).length + Object.keys(accent).length, v).toBe(Object.keys(ART[v].full).length);
    }
  });

  it("a standard machine has no accent", () => {
    expect(accentSplit(ART.hunter).accent).toEqual({});
  });
});
