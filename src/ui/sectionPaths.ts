// Schnittbild von Rad und Reifen als SVG-Pfade – aus denselben Formen wie das Bild im Foto.
// Koordinaten: x = seitlich ab Felgenmitte (+ außen), y = nach unten ab Radachse.
import { fitDesign, wheelDesign } from "../shape/wheelDesigns";
import { FLANGE_TOP, rimProfile } from "../shape/wheelShape";
import { section, type Station, type TireShape } from "../shape/tireShape";

type P = [number, number];
const n1 = (v: number) => v.toFixed(1);
const line = (p: P[]) => p.map((q, i) => `${i ? "L" : "M"}${n1(q[0])} ${n1(q[1])}`).join("");

export interface TirePaths {
  /** Gummi als geschlossene Fläche mit Innenraum. */
  rubber: string;
  /** Gürtellagen unter der Lauffläche. */
  belts: string;
  /** Außenkontur ohne Innenseite. */
  outline: string;
  /** Kernreiter innen und außen: Mittelpunkte. */
  beads: P[];
}

/** up = 1: oberer Schnitt, −1: Aufstand. */
export function tirePaths(shape: TireShape, deflection: number, up: 1 | -1): TirePaths {
  const st = section(shape, deflection);
  const y = (r: number) => -up * r;
  const outer = st.map((p): P => [p.a, y(p.r)]);
  // Innenseite: Flanke 8 mm, zur Schulter und Lauffläche 15 mm stark
  const flank = (side: Station[]) =>
    side.map((p, i): P => {
      const a = side[Math.max(0, i - 2)]!;
      const b = side[Math.min(side.length - 1, i + 2)]!;
      const l = Math.hypot(b.a - a.a, b.r - a.r) || 1;
      const t = Math.min(1, Math.max(0, (p.r - shape.flange) / (shape.outerRadius - shape.flange)));
      const w = 11 - 4 * Math.sin(Math.min(1, t * 1.6) * Math.PI) + 6.5 * Math.max(0, (t - 0.55) / 0.45);
      return [p.a - ((b.r - a.r) / l) * w, y(p.r + ((b.a - a.a) / l) * w)];
    });
  const out = st.filter((p) => p.part === "outer");
  const inn = st.filter((p) => p.part === "inner");
  const crown = Math.max(...st.map((p) => p.r)) - 15.5;
  const o = flank(out).filter((p) => Math.abs(p[1]) <= crown);
  const i = flank(inn).filter((p) => Math.abs(p[1]) <= crown);
  const mid = shape.treadHalf - 10;
  const inside: P[] = [...o, [mid, y(crown)], [-mid, y(crown)], ...i];
  const belt = (half: number, d: number) => line([-1, -0.5, 0, 0.5, 1].map((t): P => [t * half, y(crown + 15.5 - d - 1.6 * t * t)]));
  const f = shape.flange - 11;
  const rim = shape.wall[0]![0] - 13;
  return {
    rubber: `${line(outer)}${line([...inside].reverse()).replace("M", "L")}Z`,
    belts: belt(shape.treadHalf - 9, 10.5) + belt(shape.treadHalf - 4, 12.6),
    outline: line(outer),
    beads: [
      [rim, y(f)],
      [-rim, y(f)],
    ],
  };
}

export interface RimPaths {
  /** Felgenbett als Linie, 5–6 mm stark zu zeichnen. */
  bed: string;
  /** Scheibe von der Nabe bis zum Bett. */
  disc: string;
}

export function rimPaths(design: string, inch: number, J: number, et: number, up: 1 | -1): RimPaths {
  const d = wheelDesign(design);
  const horn = (J * 25.4) / 2 + FLANGE_TOP;
  const y = (r: number) => -up * r;
  const f = fitDesign(d, inch, horn - et);
  const bed = rimProfile({ inch, J, lip: d.lip, lipDepth: f.lipDepth }).map((p): P => [horn + p.z, y(p.r)]);
  const front = f.face.profile.filter((p) => p[0] <= f.face.outer).map((p): P => [horn - p[1], y(p[0])]);
  const n = front.length;
  const back = front.map(([x, yy], i): P => {
    const r = Math.abs(yy);
    // an der Nabe bis zur Anlagefläche, außen eine Speiche von rund 24 mm Tiefe
    const t = Math.min(1, Math.max(0, (r - 72) / 34));
    return [et * (1 - t) + (x - 24 + (6 * i) / n) * t, yy];
  });
  const [x0, x1] = [front[n - 1]![0], back[n - 1]![0]];
  const rim = f.face.outer + 14;
  return { bed: line(bed), disc: `${line(front)}L${n1(x0)} ${n1(y(rim))}L${n1(x1)} ${n1(y(rim))}${line(back.reverse()).replace("M", "L")}Z` };
}
