import { describe, expect, it } from "vitest";
import { placeData, PLACES, sampleSky } from "./place";

describe("Orte", () => {
  it("Lichtproben ergeben zusammen die Beleuchtung des freien Bodens", () => {
    for (const p of Object.values(PLACES)) {
      const d = placeData(p);
      const e = [0, 0, 0];
      for (const s of sampleSky(d.cells, 240)) {
        expect(s.dir.length()).toBeCloseTo(1, 6);
        expect(s.dir.z).toBeGreaterThan(0);
        [s.rad.x, s.rad.y, s.rad.z].forEach((v, k) => (e[k]! += v * s.dir.z * s.omega));
      }
      e.forEach((v, k) => expect(Math.abs(v / d.open[k]! - 1)).toBeLessThan(0.03));
      d.map.dispose();
    }
  });

  it("der Himmel schließt sich rundum ohne Naht", () => {
    const { env } = PLACES.draussen;
    for (const z of [0.3, 0.6, 0.95]) {
      const q = Math.sqrt(1 - z * z);
      const [a, b] = [env(-q, 1e-6, z), env(-q, -1e-6, z)];
      a.forEach((v, k) => expect(v).toBeCloseTo(b[k]!, 3));
    }
  });
});
