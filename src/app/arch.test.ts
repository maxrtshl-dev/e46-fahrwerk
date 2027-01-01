import { describe, expect, it } from "vitest";
import { archCheck, tireProfile } from "./arch";
import { computeAll } from "./compute";
import { baseData, initialSetup, type Setup } from "./store";

const check = (axle: "front" | "rear", p: Partial<Setup> = {}, d = baseData) => {
  const s = { ...initialSetup, ...p };
  return archCheck(d, s, computeAll(d, s), axle);
};
const wheel = (axle: "front" | "rear", p: Partial<Setup["wheels"]["front"]>): Partial<Setup> => ({
  wheels: { ...initialSetup.wheels, [axle]: { ...initialSetup.wheels[axle], ...p } },
});
const free = (v: number | null) => v ?? Infinity;

describe("archCheck", () => {
  for (const axle of ["front", "rear"] as const) {
    const height = axle === "front" ? "heightFront" : "heightRear";
    const stock = axle === "front" ? baseData.vehicle.stockHeightFront.value! : baseData.vehicle.stockHeightRear.value!;

    it(`${axle}: Ist-Zustand passt im Stand, streift aber vor dem Ende des Federwegs`, () => {
      const r = check(axle)!;
      expect(r.gap.gap).toBeGreaterThan(0);
      expect(r.gap.gap).toBeLessThan(20);
      expect(free(r.contact.travel)).toBeGreaterThan(r.gap.gap);
    });

    it(`${axle}: Kombination ab Werk auf Serienhöhe deckt genau so weit wie die Serie`, () => {
      expect(check(axle, { [height]: stock })!.beyondStock).toBeCloseTo(0, 0);
    });

    it(`${axle}: Spurplatte schiebt den Reifen um ihre Dicke nach außen`, () => {
      const by = check(axle, wheel(axle, { spacer: 10 }))!.beyondStock - check(axle)!.beyondStock;
      expect(by).toBeCloseTo(10, 0);
    });

    it(`${axle}: tiefer heißt weniger Luft und früherer Kontakt`, () => {
      // Mit Platten: Ohne sie taucht das Hinterrad neben der Kante ein und streift auch bei vollem Federweg nicht
      const wide = wheel(axle, { spacer: 20 });
      const [a, b] = [check(axle, { ...wide, [height]: stock })!, check(axle, { ...wide, [height]: stock - 30 })!];
      expect(b.gap.gap).toBeLessThan(a.gap.gap);
      expect(free(a.contact.travel)).toBeLessThan(Infinity);
      expect(free(b.contact.travel)).toBeLessThan(free(a.contact.travel));
    });

    it(`${axle}: Kante weiter außen ist nie schlechter`, () => {
      const r = check(axle)!;
      expect(free(r.contactRange[0])).toBeLessThanOrEqual(free(r.contact.travel));
      expect(free(r.contactRange[1])).toBeGreaterThanOrEqual(free(r.contact.travel));
    });

    it(`${axle}: angelegte Bördelkante schafft Platz`, () => {
      const key = axle === "front" ? "flangeFront" : "flangeRear";
      const d = { ...baseData, fitment: { ...baseData.fitment, [key]: { ...baseData.fitment[key], value: 3, confidence: "gemessen" as const } } };
      const [a, b] = [check(axle)!, check(axle, {}, d)!];
      expect(b.gap.gap).toBeGreaterThan(a.gap.gap);
      expect(a.flangeGuess).toBe(true);
      expect(b.flangeGuess).toBe(false);
    });

    it(`${axle}: ohne Höhe keine Aussage`, () => {
      expect(check(axle, { [height]: null })).toBeNull();
    });
  }
});

describe("tireProfile", () => {
  const p = tireProfile({ widthMm: 225, aspect: 45, rimInch: 17, rimJ: 7.5, measuringJ: 7.5 });
  it("ist spiegelbildlich und so breit und hoch wie der Reifen", () => {
    expect(Math.max(...p.map((q) => q[1]))).toBeCloseTo(17 * 12.7 + 225 * 0.45, 0);
    const w = Math.max(...p.map((q) => q[0]));
    expect(Math.min(...p.map((q) => q[0]))).toBeCloseTo(-w, 6);
    expect(2 * w).toBeGreaterThan(220);
    expect(2 * w).toBeLessThan(236);
  });
  it("kommt mit wenigen Punkten aus", () => expect(p.length).toBeLessThan(80));
});
