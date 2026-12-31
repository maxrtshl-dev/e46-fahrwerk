import { describe, expect, it } from "vitest";
import type { Mesh } from "./mesh";
import { area } from "./curve";
import { designIds, fitDesign, wheelDesign } from "./wheelDesigns";
import { edgeDrop, edgeReach, faceMesh, FLANGE_TOP, rimMeshes, tuckIn } from "./wheelShape";
import { flangeRadius } from "./rimNorm";
import { windingAgrees } from "./tireShape.test";

const bounds = (m: Mesh) => {
  let r = 0;
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < m.pos.length; i += 3) {
    r = Math.max(r, Math.hypot(m.pos[i]!, m.pos[i + 1]!));
    zMin = Math.min(zMin, m.pos[i + 2]!);
    zMax = Math.max(zMax, m.pos[i + 2]!);
  }
  return { r, zMin, zMax };
};
const areaXY = (m: Mesh) => {
  let a = 0;
  const p = (i: number, k: 0 | 1) => m.pos[i * 3 + k]!;
  for (let t = 0; t < m.idx.length; t += 3) {
    const [i, j, k] = [m.idx[t]!, m.idx[t + 1]!, m.idx[t + 2]!];
    a += ((p(j, 0) - p(i, 0)) * (p(k, 1) - p(i, 1)) - (p(j, 1) - p(i, 1)) * (p(k, 0) - p(i, 0))) / 2;
  }
  return a;
};

describe("Stern im Felgenbett", () => {
  it("kappt die Speichen am Bett, die Sichtfläche bleibt", () => {
    for (const id of ["styling68", "styling193"]) {
      const d = wheelDesign(id);
      const f = fitDesign(d, 17, 7.5 * 12.7 + FLANGE_TOP - 41);
      const m = faceMesh({ ...f.face, spacing: 8 });
      const t = tuckIn(m, { inch: 17, J: 7.5, lip: d.lip, lipDepth: f.lipDepth });
      let moved = 0;
      for (let k = 0; k < m.pos.length; k += 3) {
        const by = Math.hypot(m.pos[k]! - t.pos[k]!, m.pos[k + 1]! - t.pos[k + 1]!);
        if (by > 0.01) moved++;
        if (m.nor[k + 2]! > 0.35) expect(by).toBeLessThan(0.01);
      }
      expect(moved).toBeGreaterThan(0);
    }
  });
});

describe("Fensterkante", () => {
  const w = { depth: 23, round: 3, steep: 4.6 };
  it("fällt stetig von der Sichtfläche bis zur vollen Tiefe", () => {
    expect(edgeDrop(0, w)).toBeCloseTo(23, 5);
    expect(edgeDrop(edgeReach(w), w)).toBeCloseTo(0, 5);
    let last = 24;
    for (let d = 0; d < 9; d += 0.05) {
      const v = edgeDrop(d, w);
      expect(v).toBeLessThanOrEqual(last + 1e-9);
      expect(last - v).toBeLessThan(1.1);
      last = v;
    }
  });
});

describe("Styling 68", () => {
  const d = wheelDesign("styling68");
  const m = faceMesh(fitDesign(d, 17, d.mountDepth).face);

  it("hat fünf gleiche Sektoren mit Durchbrüchen", () => {
    // Fläche der Sichtseite ohne die fünf großen Fenster, Schlitze und Löcher
    const full = Math.PI * (213 ** 2 - 31 ** 2);
    const open = 1 - areaXY(m) / full;
    expect(open).toBeGreaterThan(0.4);
    expect(open).toBeLessThan(0.62);
    expect(windingAgrees(m)).toBeGreaterThan(0.97);
  });

  it("wölbt sich in der Speichenmitte nach vorn (aus den Fotos: 6 mm hinter der Hornkante)", () => {
    const z = (r0: number, r1: number) => {
      let best = -Infinity;
      for (let i = 0; i < m.pos.length; i += 3) {
        const r = Math.hypot(m.pos[i]!, m.pos[i + 1]!);
        if (r > r0 && r < r1) best = Math.max(best, m.pos[i + 2]!);
      }
      return best;
    };
    expect(z(130, 140)).toBeCloseTo(-6.2, 0);
    expect(z(36, 42)).toBeLessThan(-29);
    expect(z(185, 192)).toBeLessThan(-14);
  });

  it("wächst mit dem Zollmaß bis ans neue Bett, die Nabe bleibt", () => {
    const f18 = fitDesign(d, 18, d.mountDepth).face;
    expect(f18.outer - fitDesign(d, 17, d.mountDepth).face.outer).toBeCloseTo(flangeRadius(18) - flangeRadius(17), -1);
    expect(f18.bore).toBe(31);
  });

  it("endet am Speichenrand glatt: kein Punkt ragt darüber hinaus", () => {
    expect(bounds(m).r).toBeLessThan(fitDesign(d, 17, d.mountDepth).face.outer + 0.01);
  });

  it("rückt bei kleinerer Einpresstiefe als Ganzes nach innen", () => {
    const deep = fitDesign(d, 17, d.mountDepth + 15);
    expect(deep.cap).toBeCloseTo(d.capDepth + 15);
    expect(deep.face.profile[0]![1]).toBeCloseTo(d.face.profile[0]![1] + 15);
  });
});

describe("Felgenbett", () => {
  it("ist so breit wie die Maulweite plus beide Hörner", () => {
    for (const J of [7.5, 8.5, 9.5]) {
      const r = rimMeshes({ inch: 17, J, lip: "step" }, 48);
      const b = bounds(r.barrel);
      expect(-b.zMin).toBeCloseTo(J * 25.4 + 2 * FLANGE_TOP + 3, 0);
      expect(bounds(r.lip).r).toBeCloseTo(flangeRadius(17), 1);
      expect(windingAgrees(r.lip)).toBeGreaterThan(0.95);
    }
  });
});

describe("Alle Felgendesigns", () => {
  it.each(designIds())("%s: Fenster geschlossen, Nabe und Horn frei, Lochkreis fünffach", (id) => {
    const d = wheelDesign(id);
    // Fenster müssen einen guten Teil der Fläche ausmachen – fehlt eins, fällt es hier auf
    const open = d.face.openings.reduce((a, o) => a + Math.abs(area(o.line)), 0) * d.face.repeat;
    expect(open / (Math.PI * d.face.outer ** 2)).toBeGreaterThan(0.24);
    for (const o of d.face.openings)
      for (const [x, y] of o.line) {
        const r = Math.hypot(x, y);
        // Fenster dürfen über den Speichenrand laufen (dort wird geschnitten), aber nie aus der Felge
        expect(r).toBeLessThan(flangeRadius(d.inch));
        expect(r).toBeGreaterThan(50);
      }
    const holes = (d.face.recesses ?? []).filter((q) => (q.repeat ?? d.face.repeat) !== 5);
    expect(holes).toHaveLength(0);
    // auf andere Größe und Tiefe gebracht bleibt das Tiefenprofil endlich und stetig
    const f = fitDesign(d, 19, 80);
    for (const [r, z] of f.face.profile) expect(Number.isFinite(r + z)).toBe(true);
  });
});
