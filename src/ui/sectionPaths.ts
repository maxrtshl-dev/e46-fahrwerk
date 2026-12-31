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

/**
 * Reifenseite der Felge nach der J-Kontur: Horn 17,3 mm über der Wulstauflage, 5° Schulter,
 * Sicherheitshump. Punkte vom Hornscheitel zur Mitte, x ab Felgenmitte.
 */
function seatContour(R: number, half: number): P[] {
  const S = R - 17.3;
  return [
    [half + 7.6, R], [half + 4.6, R - 0.7], [half + 1.9, R - 3], [half + 0.4, R - 6.6], [half, R - 11], [half - 0.8, S + 3], [half - 2.9, S + 0.7], [half - 6, S - 0.1],
    [half - 20, S - 1.3], [half - 22.6, S - 0.5], [half - 25, S - 0.7], [half - 28, S - 2.6],
  ];
}

/** Ecken eines offenen Linienzugs zweimal abrunden (Chaikin); Enden bleiben. */
function rounded(p: P[]): P[] {
  let q = p;
  for (let k = 0; k < 2; k++) {
    const o: P[] = [q[0]!];
    for (let i = 0; i < q.length - 1; i++) {
      const [a, b] = [q[i]!, q[i + 1]!];
      // lange Strecken nur nahe der Ecke anschneiden
      const t = Math.min(0.25, 5 / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1));
      o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [b[0] - (b[0] - a[0]) * t, b[1] - (b[1] - a[1]) * t]);
    }
    o.push(q[q.length - 1]!);
    q = o;
  }
  return q;
}

/** up = 1: oberer Schnitt, −1: Aufstand. */
export function tirePaths(shape: TireShape, deflection: number, up: 1 | -1): TirePaths {
  const st = section(shape, deflection);
  const y = (r: number) => -up * r;
  const R = shape.flange;
  const half = (shape.spec.rimJ * 25.4) / 2;
  const S = R - 17.3;
  // Der Wulst füllt das Horn aus und endet mit der Zehe auf der Schulter
  const bead = seatContour(R, half).slice(1, 8).reverse();
  const toe: P[] = [[half - 17.5, S - 1.1], ...bead];
  const free = st.filter((p) => p.v > -1 || p.part === "tread");
  const sideOut = free.filter((p) => p.part === "outer");
  const sideIn = free.filter((p) => p.part === "inner");
  const outer: P[] = [...toe, ...free.map((p): P => [p.a, p.r]), ...toe.map((p): P => [-p[0], p[1]]).reverse()];
  // Innenseite: über dem Wulst 11 mm, Flanke 7 mm, zur Schulter wieder stärker
  const crown = Math.max(...st.map((p) => p.r)) - 15.5;
  const flank = (side: Station[]): P[] => {
    const q = side.map((p, i): P => {
      const a = side[Math.max(0, i - 2)]!;
      const b = side[Math.min(side.length - 1, i + 2)]!;
      const l = Math.hypot(b.a - a.a, b.r - a.r) || 1;
      const t = Math.min(1, Math.max(0, (p.r - R) / (shape.outerRadius - R)));
      const w = 7 + 5 * Math.max(0, 1 - t / 0.35) ** 1.5 + 7 * Math.max(0, (t - 0.55) / 0.45) ** 1.3;
      return [p.a - ((b.r - a.r) / l) * w, p.r + ((b.a - a.a) / l) * w];
    });
    return q.filter((p) => p[1] > R + 15 && p[1] < crown - 7);
  };
  const o = flank(sideOut);
  const n = flank(sideIn);
  const mid = shape.treadHalf - 13;
  const foot: P[] = [[half - 18, S + 2.2], [half - 15.6, S + 9], [half - 11.2, S + 17]];
  const inside = rounded([...foot, ...o, [mid, crown], [-mid, crown], ...n, ...foot.map((p): P => [-p[0], p[1]]).reverse()]);
  const belt = (h: number, d: number) => line([-1, -0.5, 0, 0.5, 1].map((t): P => [t * h, y(crown + 15.5 - d - 1.6 * t * t)]));
  const flip = (p: P[]) => p.map((q): P => [q[0], y(q[1])]);
  return {
    rubber: `${line(flip(outer))}${line(flip(inside).reverse()).replace("M", "L")}Z`,
    belts: belt(shape.treadHalf - 9, 10.5) + belt(shape.treadHalf - 4, 12.6),
    outline: line(flip(outer)),
    beads: [
      [half - 9, y(S + 6.2)],
      [-(half - 9), y(S + 6.2)],
    ],
  };
}

export interface RimPaths {
  /** Felgenbett als geschlossene Fläche. */
  bed: string;
  /** Scheibe von der Nabe bis zum Bett. */
  disc: string;
}

export function rimPaths(design: string, inch: number, J: number, et: number, up: 1 | -1): RimPaths {
  const d = wheelDesign(design);
  const half = (J * 25.4) / 2;
  const horn = half + FLANGE_TOP;
  const y = (r: number) => -up * r;
  const f = fitDesign(d, inch, horn - et);
  const visible = rimProfile({ inch, J, lip: d.lip, lipDepth: f.lipDepth }).map((p): P => [horn + p.z, p.r]);
  const R = visible[0]![1];
  const seat = seatContour(R, half);
  // Tiefbett auf der Reifenseite: überall mindestens eine Wandstärke über der sichtbaren Seite
  const wall = 5.5;
  const inner = half - 28;
  const well = visible.filter((p) => Math.abs(p[0]) < inner - 6).map((p): P => [p[0], Math.min(p[1] + wall, R - 21)]);
  const tireSide: P[] = [...seat, ...well, ...seat.map((p): P => [-p[0], p[1]]).reverse()];
  const under = (x: number) => {
    // Reifenseite an dieser Stelle, damit die Sichtseite nie darüber liegt
    for (let i = 0; i < tireSide.length - 1; i++) {
      const [a, b] = [tireSide[i]!, tireSide[i + 1]!];
      if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    }
    return R + 9;
  };
  const airSide = visible.map((p): P => [p[0], Math.abs(p[0]) < half + 1 ? Math.min(p[1], under(p[0]) - 4.5) : p[1]]);
  const front = f.face.profile.filter((p) => p[0] <= f.face.outer).map((p): P => [horn - p[1], y(p[0])]);
  const n = front.length;
  const back = front.map(([x, yy], i): P => {
    const r = Math.abs(yy);
    // an der Nabe bis zur Anlagefläche, außen eine Speiche von rund 24 mm Tiefe
    const t = Math.min(1, Math.max(0, (r - 72) / 34));
    return [et * (1 - t) + (x - 24 + (6 * i) / n) * t, yy];
  });
  // außen bis in die Bettwand hinein, aber nicht durch sie hindurch
  const rim = (x: number) => Math.max(f.face.outer - 6, under(x) - 3);
  const [x0, x1] = [front[n - 1]![0], back[n - 1]![0]];
  const flip = (p: P[]) => p.map((q): P => [q[0], y(q[1])]);
  return {
    bed: `${line(flip(tireSide))}${line(flip(airSide).reverse()).replace("M", "L")}Z`,
    disc: `${line(front)}L${n1(x0)} ${n1(y(Math.min(rim(x0), R - 4)))}L${n1(x1)} ${n1(y(Math.min(rim(x1), R - 20)))}${line(back.reverse()).replace("M", "L")}Z`,
  };
}
