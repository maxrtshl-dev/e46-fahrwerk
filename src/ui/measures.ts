// Maße, die im Schnitt am Reifen stehen. Alle Punkte im System der Radhaus-Rechnung:
// x nach vorn, y nach außen ab Radanlagefläche, z nach oben ab Radmitte.
import { fromPlane, type Vec3 } from "../core/arch";
import { ampel } from "../core/fitment";
import type { Ampel } from "../core/legal";
import type { ArchView } from "../app/arch";
import { tireSection } from "../shape/sectionShapes";
import { tireShape, type TireSpec } from "../shape/tireShape";
import { de } from "./kit/controls";

export interface Measure {
  id: string;
  /** abstand: farbige Strecke, mass: Maßlinie, hilfe: feine Linie, vorher: Umriss des Rads von heute. */
  kind: "abstand" | "mass" | "hilfe" | "vorher";
  points: Vec3[];
  text?: string;
  sub?: string;
  level?: Ampel;
  /** Beschriftung ab Mitte der Strecke, Bildpunkte: x vom Wagen weg, y nach oben. */
  at?: [number, number];
  /** Beschriftung ab dem Ende der Strecke statt ab der Mitte. */
  end?: boolean;
}

/** Rad von heute, gezeigt an derselben Stelle am Kotflügel. */
export interface Before {
  tire: TireSpec;
  /** Felgenmitte ab Radanlagefläche. */
  mid: number;
  camberDeg: number;
  height: number;
  edge: number;
}

/** Bis auf so viele mm gleich: dann lohnt der Vergleich nicht. */
const SAME = 0.6;

export function cutMeasures(v: ArchView, o: { deg: number; mid: number; roadCamber: number; camber: boolean; before: Before | null; tire: TireSpec }): Measure[] {
  const { deg } = o;
  const { gap, side, over, edge, widest, crown } = v.at;
  const g = v.pose.camberDeg;
  const about = v.tolerance > 0 ? "≈ " : "";
  const P = (a: number, r: number) => fromPlane(deg, g, [a, r]);
  const out: Measure[] = [];

  if (o.before) {
    const b = o.before;
    const [dy, dz] = [v.pose.edge - b.edge, v.pose.height - b.height];
    const t = tireSection(tireShape(b.tire), 0).outer;
    const top = t.map((p): Vec3 => {
      const q = fromPlane(deg, b.camberDeg, [p[0] + b.mid, p[1]]);
      return [q[0], q[1] + dy, q[2] + dz];
    });
    const same = JSON.stringify(b.tire) === JSON.stringify(o.tire) && Math.abs(b.mid - o.mid + dy) < SAME && Math.abs(dz) < SAME && Math.abs(b.camberDeg - g) < 0.15;
    if (!same) out.push({ id: "vorher", kind: "vorher", points: top });
  }

  const tight = Math.abs(v.tight.deg - deg) < 1.5;
  // an der engsten Stelle genau die Zahl aus der Prüfung
  const air = tight ? v.tight.gap : gap.gap;
  out.push({
    id: "abstand",
    kind: "abstand",
    points: [gap.tire, gap.body],
    text: air < 0 ? "streift" : `${about}${de(air)} mm`,
    sub: air < 0 ? `${about}${de(-air)} mm zu wenig` : tight ? "engste Stelle" : "zum Kotflügel",
    level: ampel(air),
    at: [64, 52],
  });

  // seitlich: breiteste Stelle des Reifens bis zur Flucht der Radlaufkante
  out.push({ id: "flucht", kind: "hilfe", points: [P(edge[0], edge[1] - 4), P(edge[0], widest[1] - 9)] });
  out.push({
    id: "seite",
    kind: "mass",
    points: [P(widest[0], widest[1]), P(edge[0], widest[1])],
    text: Math.abs(side) < 0.5 ? "bündig" : `${about}${de(Math.abs(side))} mm`,
    sub: side < -0.5 ? "steht über" : Math.abs(side) < 0.5 ? "mit der Außenkante" : "bis Außenkante",
    at: [58, -26],
  });

  if (o.camber) {
    const [r0, r1] = [176, crown + 34];
    const base = P(o.mid, r0);
    const w = (deg * Math.PI) / 180;
    const plumb: Vec3 = [base[0] + Math.cos(w) * (r1 - r0), base[1], base[2] + Math.sin(w) * (r1 - r0)];
    out.push({ id: "lot", kind: "hilfe", points: [base, plumb] });
    out.push({ id: "sturz", kind: "mass", points: [base, P(o.mid, r1)], text: `${de(o.roadCamber, 1)}°`, sub: "Sturz", at: [0, 30], end: true });
  } else {
    // nach oben: Lauffläche bis zur Höhe der Radlaufkante, gezeigt über der inneren Reifenhälfte
    const a = widest[0] - 62;
    out.push({ id: "hoehe", kind: "hilfe", points: [P(edge[0] - v.pose.flange, edge[1]), P(a - 9, edge[1])] });
    out.push({ id: "oben", kind: "mass", points: [P(a, crown), P(a, edge[1])], text: Math.abs(over) < 0.5 ? "gleichauf" : `${about}${de(Math.abs(over))} mm`, sub: over < -0.5 ? "hinter der Kante" : Math.abs(over) < 0.5 ? "mit der Kante" : "bis Kantenhöhe", at: [-44, 44] });
  }
  return out;
}
