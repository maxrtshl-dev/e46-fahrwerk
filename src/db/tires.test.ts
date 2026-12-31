import { describe, expect, it } from "vitest";
import { allNorms, modelsFor, norm, rimFit, sizeKey, sizesForRim, speedoShift, stretchLabel } from "./tires";

describe("Reifendatenbank", () => {
  it("liest Größen in jeder Schreibweise", () => {
    expect(sizeKey("225/45 ZR 17")).toBe("225/45R17");
    expect(norm("245/40 R17")?.circumference).toBe(1915);
    expect(allNorms().length).toBeGreaterThan(400);
  });
  it("prüft die Felgenbreite gegen die Norm", () => {
    expect(rimFit("225/45R17", 7.5)).toBe("ok");
    expect(rimFit("225/45R17", 9.5)).toBe("zu breit");
    expect(rimFit("255/35R18", 7.5)).toBe("zu schmal");
    expect(rimFit("999/99R17", 8)).toBe("unbekannt");
  });
  it("schlägt passende Größen nach Umfang sortiert vor", () => {
    const o = sizesForRim(18, 8, norm("225/45R17")!.circumference);
    expect(o[0]!.norm.size).toBe("225/40R18");
    expect(o.every((x) => x.norm.rims.some((r) => r[0] === 8))).toBe(true);
  });
  it("führt gemessene Modelle vor Programmmodellen", () => {
    const m = modelsFor("225/45R17");
    expect(m[0]!.measured).toBe(true);
    expect(m.some((x) => !x.measured && x.brand === "Continental")).toBe(true);
  });
  it("kleinerer Umfang → Tacho zeigt mehr", () => {
    expect(speedoShift(1934, 1915)).toBeCloseTo(0.99, 1);
  });
  it("ordnet Stretch ein", () => {
    expect(stretchLabel(225, 7.5)).toBe("bündig");
    expect(stretchLabel(235, 9)).toBe("gezogen");
    expect(stretchLabel(215, 9)).toBe("stark gezogen");
    expect(stretchLabel(245, 7)).toBe("ballig");
  });
});
