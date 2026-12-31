import { describe, expect, it } from "vitest";
import { archAt, archGap, contactTravel, coverage, fromPlane, planeAngle, type ArchField, type ArchPose, type Profile } from "./arch";

/** Kreisrunder Radlauf, senkrechte Haut: Halbmesser 330, Außenhaut bei y = 900. */
const round = (skin = (_rho: number) => 900): ArchField => {
  const winkel = Array.from({ length: 25 }, (_, i) => 30 + i * 5);
  const rho = [0, 5, 10, 20, 40, 60, 80, 100];
  return { mitte: [0, 300], winkel, radius: winkel.map(() => 330), rho, aussen: winkel.map(() => rho.map(skin)) };
};
/** Kastenreifen: innen −100, außen +60, Halbmesser 220 … 310. */
const box: Profile = [
  [60, 220],
  [60, 310],
  [-100, 310],
  [-100, 220],
];
const pose = (p: Partial<ArchPose> = {}): ArchPose => ({ height: 330, edge: 80, camberDeg: 0, flange: 0, ...p });

describe("archGap", () => {
  it("konzentrisch ohne Bördelkante: Ecke Reifen → Kante", () => {
    const g = archGap(round(), box, pose());
    // seitlich 20, radial 20
    expect(g.gap).toBeCloseTo(Math.hypot(20, 20), 6);
    expect(g.part).toBe("kante");
  });

  it("Bördelkante über dem Reifen: nur noch der radiale Abstand zählt", () => {
    const g = archGap(round(), box, pose({ flange: 30 }));
    expect(g.gap).toBeCloseTo(20, 5);
    expect(g.part === "boerdel" || g.part === "kante").toBe(true);
  });

  it("tiefer: engste Stelle oben, Abstand sinkt um die Tieferlegung", () => {
    const g = archGap(round(), box, pose({ flange: 30, height: 318 }));
    expect(g.gap).toBeCloseTo(8, 5);
    expect(g.angle).toBe(90);
    expect(g.body[2]).toBeCloseTo(318, 5);
    expect(g.tire[2]).toBeCloseTo(310, 5);
  });

  it("Überschneidung ist negativ und so tief wie das Blech im Reifen steckt", () => {
    const g = archGap(round(), box, pose({ flange: 30, height: 305 }));
    expect(g.gap).toBeCloseTo(-5, 1);
    expect(g.angle).toBe(90);
  });

  it("negativer Sturz holt die Schulter oben von der Haut weg", () => {
    const f = round();
    const at = (camberDeg: number, from: number, to: number) => archGap(f, box, pose({ height: 300, edge: 66, camberDeg }), from, to).gap;
    // oben: 310 · sin 3° ≈ 16 mm; seitlich am Radlauf wirkt der Sturz schwächer
    expect(at(-3, 90, 90) - at(0, 90, 90)).toBeCloseTo(310 * Math.sin((3 * Math.PI) / 180), 0);
    expect(at(-3, 30, 30) - at(0, 30, 30)).toBeLessThan(9);
  });

  it("Punkte an Blech und Reifen liegen genau den Abstand auseinander", () => {
    const g = archGap(round((r) => 900 - r * 0.6), box, pose({ height: 322, edge: 75, camberDeg: -1.5, flange: 10 }));
    expect(Math.hypot(...g.body.map((v, i) => v - g.tire[i]!))).toBeCloseTo(g.gap, 1);
  });
});

describe("archAt", () => {
  it("Maße in einer Ebene: seitlich, nach oben, kürzester Weg", () => {
    const c = archAt(round(), box, pose(), 90);
    expect(c.side).toBeCloseTo(20, 6);
    expect(c.over).toBeCloseTo(20, 6);
    expect(c.gap.gap).toBeCloseTo(Math.hypot(20, 20), 5);
  });

  it("trifft die engste Stelle rundum genau so eng wie archGap", () => {
    const p = pose({ height: 322, edge: 70, camberDeg: -1.5, flange: 12 });
    const f = round((r) => 900 - r * 0.6);
    const g = archGap(f, box, p);
    const deg = planeAngle(g.body, p.camberDeg);
    expect(archAt(f, box, p, deg).gap.gap).toBeCloseTo(g.gap, 2);
    for (let a = 45; a <= 135; a += 7) expect(archAt(f, box, p, a).gap.gap).toBeGreaterThan(g.gap - 0.05);
  });

  it("zwischen den Stützstellen läuft das Ergebnis stetig", () => {
    const at = (a: number) => archAt(round(), box, pose({ height: 310, flange: 12 }), a).gap.gap;
    for (let a = 60; a < 120; a += 0.5) expect(Math.abs(at(a + 0.5) - at(a))).toBeLessThan(0.6);
  });

  it("Ebene und Raum passen zusammen", () => {
    const p = fromPlane(63, -2.2, [41, 317]);
    expect(planeAngle(p, -2.2)).toBeCloseTo(63, 9);
    expect(Math.hypot(...p)).toBeCloseTo(Math.hypot(41, 317), 9);
  });
});

describe("contactTravel", () => {
  it("Reifen unter der Bördelkante: Kontakt, wenn die Luft oben aufgebraucht ist", () => {
    const c = contactTravel(round(), box, (t) => pose({ flange: 30, height: 335 - t }));
    expect(c.travel).toBeCloseTo(25, 0);
    expect(c.at.angle).toBe(90);
  });

  it("Reifen innerhalb der Bördelkante taucht frei ein", () => {
    const c = contactTravel(round(), box, (t) => pose({ flange: 10, height: 335 - t }));
    expect(c.travel).toBeNull();
    expect(c.at.gap).toBeGreaterThan(5);
  });

  it("schon im Stand im Blech: null Weg", () => {
    expect(contactTravel(round(), box, (t) => pose({ flange: 30, height: 300 - t })).travel).toBe(0);
  });
});

describe("coverage", () => {
  it("Kante 80, Reifen außen 60: 20 mm Abdeckung", () => {
    expect(coverage(round(), [60, 260], pose()).margin).toBeCloseTo(20, 6);
  });
  it("Rad 25 mm weiter außen steht über", () => {
    expect(coverage(round(), [85, 260], pose()).margin).toBeCloseTo(-5, 6);
  });
  it("zählt nur 30° vor bis 50° hinter der Radmitte", () => {
    const f = round();
    f.aussen = f.aussen.map((y, i) => (f.winkel[i]! < 60 || f.winkel[i]! > 140 ? y.map(() => 800) : y));
    expect(coverage(f, [60, 260], pose()).margin).toBeCloseTo(20, 6);
    f.aussen = f.aussen.map((y, i) => (f.winkel[i] === 140 ? y.map(() => 885) : y));
    expect(coverage(f, [60, 260], pose())).toMatchObject({ angle: 140 });
  });
});
