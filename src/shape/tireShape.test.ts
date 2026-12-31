import { describe, expect, it } from "vitest";
import { nominalRadius, section, tireMeshes, tireShape, type TireSpec } from "./tireShape";
import type { Mesh } from "./mesh";

const t225: TireSpec = { widthMm: 225, aspect: 45, rimInch: 17, rimJ: 7.5, measuringJ: 7.5 };
const t225_18: TireSpec = { widthMm: 225, aspect: 40, rimInch: 18, rimJ: 8, measuringJ: 8 };

describe("Reifenquerschnitt aus dem Gleichgewicht", () => {
  it("trifft auf der Messfelge genau die Nennbreite", () => {
    expect(tireShape(t225).sectionWidth).toBeCloseTo(225, 0);
    expect(tireShape(t225_18).sectionWidth).toBeCloseTo(225, 0);
  });

  it("gibt die ETRTO-Regel wieder: rund 5 mm Breite je halbem Zoll Felge", () => {
    // Die Regel steckt nicht im Modell – sie muss aus der festen Fadenlänge herauskommen.
    for (const t of [t225, t225_18, { ...t225, widthMm: 245, aspect: 40, rimJ: 8.5, measuringJ: 8.5 }]) {
      const base = tireShape(t).sectionWidth;
      const wide = tireShape({ ...t, rimJ: t.rimJ + 0.5 }).sectionWidth;
      const narrow = tireShape({ ...t, rimJ: t.rimJ - 0.5 }).sectionWidth;
      expect(wide - base).toBeGreaterThan(3);
      expect(wide - base).toBeLessThan(7);
      expect(base - narrow).toBeGreaterThan(3);
      expect(base - narrow).toBeLessThan(7);
    }
  });

  it("zeigt Stretch auf breiter Felge und Bauch auf schmaler", () => {
    const stretched = tireShape({ ...t225_18, rimJ: 9.5 });
    const standard = tireShape(t225_18);
    expect(stretched.stretchDeg).toBeGreaterThan(standard.stretchDeg + 8);
    // stark gestreckt: breiteste Stelle rutscht zum Horn
    expect(stretched.widestRadius).toBeLessThan(standard.widestRadius - 10);
    expect(tireShape({ ...t225_18, rimJ: 7 }).widestRadius).toBeGreaterThan(standard.widestRadius - 1);
  });

  it("hält die Fadenlänge bei jeder Einfederung", () => {
    const s = tireShape(t225);
    for (const d of [0, 5, 13]) {
      const w = section(s, d).filter((p) => p.part === "outer");
      expect(w.length).toBeGreaterThan(60);
      const widest = Math.max(...w.map((p) => p.a));
      expect(widest).toBeGreaterThan(112);
    }
    const w0 = Math.max(...section(s, 0).map((p) => p.a));
    const w13 = Math.max(...section(s, 13).map((p) => p.a));
    expect(w13 - w0).toBeGreaterThan(2);
    expect(w13 - w0).toBeLessThan(9);
  });
});

const check = (m: Mesh) => {
  for (const v of m.pos) expect(Number.isFinite(v)).toBe(true);
  for (let i = 0; i < m.nor.length; i += 3) expect(Math.hypot(m.nor[i]!, m.nor[i + 1]!, m.nor[i + 2]!)).toBeCloseTo(1, 2);
  const n = m.pos.length / 3;
  for (const i of m.idx) expect(i).toBeLessThan(n);
};

/** Dreiecke müssen in Richtung ihrer Normalen zeigen – sonst fehlen Flächen oder das Licht ist verkehrt. */
export function windingAgrees(m: Mesh): number {
  let ok = 0;
  let all = 0;
  const p = (i: number) => [m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!] as const;
  for (let t = 0; t < m.idx.length; t += 3) {
    const [ia, ib, ic] = [m.idx[t]!, m.idx[t + 1]!, m.idx[t + 2]!];
    const [a, b, c] = [p(ia), p(ib), p(ic)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    if (Math.hypot(...g) < 1e-6) continue;
    all++;
    if (g[0] * m.nor[ia * 3]! + g[1] * m.nor[ia * 3 + 1]! + g[2] * m.nor[ia * 3 + 2]! > 0) ok++;
  }
  return ok / all;
}

describe("Reifennetz", () => {
  const s = tireShape(t225);
  const free = tireMeshes(s, { segments: 90 });
  const loaded = tireMeshes(s, { segments: 120, staticRadius: 304, camberDeg: -1.5 });

  it("ist lückenlos und richtig herum", () => {
    for (const m of [free.outer, free.tread, free.inner, loaded.outer, loaded.tread]) {
      check(m);
      expect(windingAgrees(m)).toBeGreaterThan(0.98);
    }
  });

  it("Außenseite zeigt nach außen, Lauffläche nach oben", () => {
    const mid = (m: Mesh, k: 0 | 1 | 2) => {
      let v = 0;
      for (let i = 0; i < m.nor.length; i += 3) v += m.nor[i + k]!;
      return v / (m.nor.length / 3);
    };
    expect(mid(free.outer, 2)).toBeGreaterThan(0.5);
    expect(mid(free.inner, 2)).toBeLessThan(-0.5);
  });

  it("steht auf der Fahrbahn auf, statt durch sie zu stoßen", () => {
    let lowest = 0;
    const p = loaded.tread.pos;
    for (let i = 0; i < p.length; i += 3) {
      const y = p[i + 1]! + p[i + 2]! * Math.tan((-1.5 * Math.PI) / 180) * -1;
      lowest = Math.min(lowest, y);
    }
    expect(lowest).toBeGreaterThan(-304.6);
    expect(lowest).toBeLessThan(-303);
    expect(nominalRadius(t225)).toBeCloseTo(317.15, 1);
  });
});
