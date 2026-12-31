import { describe, expect, it } from "vitest";
import { computeAll } from "./compute";
import { applyOverrides } from "../core/data";
import { baseData, initialSetup, measuredVal, type Setup } from "./store";
import { circumference, findings, headline } from "./verdict";
import { stageState } from "./stageState";

const run = (p: Partial<Setup>) => {
  const s = { ...initialSetup, ...p };
  return findings(baseData, s, computeAll(baseData, s));
};
const get = (l: ReturnType<typeof run>, id: string) => l.find((f) => f.id === id)!;

describe("Ergebnis in Klartext", () => {
  it("startet mit dem Wagen, wie er dasteht: hinten unter dem Gutachten", () => {
    const l = run({});
    expect(get(l, "hoehe-rear").level).toBe("rot");
    expect(get(l, "hoehe-rear").title).toBe("Hinten 12 mm zu tief");
    expect(headline(l).level).toBe("rot");
  });
  it("Serie passt, offene Maße werden genannt statt verschwiegen", () => {
    const l = run({ heightFront: 371, heightRear: 337 });
    expect(get(l, "hoehe-front").level).toBe("gruen");
    expect(get(l, "federbein-front").value).toBe("messen");
    expect(headline(l).title).toMatch(/Maße sind offen/);
  });
  it("geschätzte Kotflügelkante: ungefähr genannt, nie fälschlich grün oder rot", () => {
    const vorn = get(run({}), "kotfluegel-front");
    expect(vorn.value).toMatch(/^≈ \d+ mm$/);
    expect(vorn.level).toBe("gelb");
    expect(vorn.detail).toContain("±5 mm");
    expect(vorn.cut?.axle).toBe("front");
    // Serienhöhe: auch im schlechtesten Fall frei
    expect(get(run({ heightFront: 371 }), "kotfluegel-front").level).toBe("gruen");
    // 30 mm tiefer mit 20-mm-Platte: auch im besten Fall streift es
    const w = initialSetup.wheels;
    const breit = get(run({ heightFront: 288, wheels: { ...w, front: { ...w.front, spacer: 20 } } }), "kotfluegel-front");
    expect(breit.level).toBe("rot");
    expect(breit.value).toBe("streift");
  });
  it("Federweg bis zum Kontakt: Bereich statt falscher Genauigkeit", () => {
    const f = get(run({}), "einfedern-front");
    expect(f.level).toBe("gelb");
    expect(f.title).toContain("streift es beim Einfedern");
    expect(f.detail).toMatch(/sind es \d+ bis \d+ mm/);
    // Puffer greift nachweislich, bevor der Reifen ankommt
    const d = applyOverrides(baseData, { "fitment.bumpTravelFront": measuredVal(baseData.fitment.bumpTravelFront, 5) });
    expect(findings(d, initialSetup, computeAll(d, initialSetup)).find((x) => x.id === "einfedern-front")!.level).toBe("gruen");
  });
  it("Radabdeckung: geschätzt gegen die Räder ab Werk, gemessen gegen die Kante", () => {
    const w = initialSetup.wheels;
    const breit = { wheels: { ...w, rear: { ...w.rear, spacer: 15 } } };
    expect(get(run({}), "abdeckung-rear").level).toBe("gruen");
    expect(get(run(breit), "abdeckung-rear").level).toBe("gelb");
    const d = applyOverrides(baseData, { "fitment.fenderLateralRear": measuredVal(baseData.fitment.fenderLateralRear, 85) });
    const s = { ...initialSetup, ...breit };
    const f = findings(d, s, computeAll(d, s)).find((x) => x.id === "abdeckung-rear")!;
    expect(f.level).toBe("rot");
    expect(f.value).toMatch(/^\d+ mm$/);
  });
  it("Felge zu breit für den Reifen", () => {
    const w = initialSetup.wheels;
    const l = run({ wheels: { ...w, front: { ...w.front, widthJ: 9.5 } } });
    expect(get(l, "reifen-front").level).toBe("rot");
    expect(get(l, "reifen-front").detail).toContain("7 bis 8,5J");
  });
  it("Tacho: 245/40 R17 gegen 205/55 R16", () => {
    const t = get(run({}), "tacho");
    expect(circumference(initialSetup, "rear")).toBe(1915);
    expect(t.level).toBe("gruen");
  });
  it("Bühne bekommt Höhe, Sturz und Reifen", () => {
    const st = stageState(baseData, initialSetup, computeAll(baseData, initialSetup))!;
    expect(st.heightRear).toBe(298);
    expect(st.front.camberDeg).toBeLessThan(0);
    expect(st.rear.tire.measuringJ).toBe(8.5);
  });
});
