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
    const serie = { heightFront: 371, heightRear: 337 };
    const vorn = get(run(serie), "aussen-front");
    expect(vorn.value).toMatch(/^≈ \d+ mm$/);
    expect(vorn.level).toBe("unbekannt");
    expect(vorn.detail).toContain("±7 mm");
    // 20-mm-Platte: auch im besten Fall steht der Reifen über
    const w = initialSetup.wheels;
    const breit = get(run({ ...serie, wheels: { ...w, front: { ...w.front, spacer: 30 } } }), "aussen-front");
    expect(breit.level).toBe("rot");
    expect(breit.title).toContain("über die Kante");
    // 25 mm mehr Einpresstiefe: auch im schlechtesten Fall frei
    const schmal = get(run({ ...serie, wheels: { ...w, front: { ...w.front, et: 55 } } }), "aussen-front");
    expect(schmal.level).toBe("gruen");
  });
  it("eigene Messung ersetzt die Schätzung ohne Unsicherheit", () => {
    const d = applyOverrides(baseData, { "fitment.fenderLateralFront": measuredVal(baseData.fitment.fenderLateralFront, 90) });
    const s = { ...initialSetup, heightFront: 371, heightRear: 337 };
    const f = findings(d, s, computeAll(d, s)).find((x) => x.id === "aussen-front")!;
    expect(f.value).toMatch(/^\d+ mm$/);
    expect(f.level).toBe("gruen");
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
