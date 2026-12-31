// Schnittflächen von Reifen und Felge als Punktlisten – aus denselben Formen wie die 3D-Netze.
// Koordinaten: [a, r] = seitlich ab Felgenmitte (+ außen), Halbmesser ab Radachse. Alles mm.
import { fitDesign, wheelDesign } from "./wheelDesigns";
import { FLANGE_TOP, rimProfile } from "./wheelShape";
import { section, type Station, type TireShape } from "./tireShape";

export type P = [number, number];

export interface TireSection {
  /** Außenkontur vom Wulst über die Lauffläche zum anderen Wulst. */
  outer: P[];
  /** Innenseite, gleiche Laufrichtung. */
  inside: P[];
  /** Gürtellagen unter der Lauffläche. */
  belts: P[][];
  /** Kernreiter: Mittelpunkte. */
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

const mirrored = (p: P[]): P[] => p.map((q): P => [-q[0], q[1]]).reverse();

export function tireSection(shape: TireShape, deflection: number): TireSection {
  const st = section(shape, deflection);
  const R = shape.flange;
  const half = (shape.spec.rimJ * 25.4) / 2;
  const S = R - 17.3;
  // Der Wulst füllt das Horn aus und endet mit der Zehe auf der Schulter
  const bead = seatContour(R, half).slice(1, 8).reverse();
  const toe: P[] = [[half - 17.5, S - 1.1], ...bead];
  const free = st.filter((p) => p.v > -1 || p.part === "tread");
  const outer: P[] = [...toe, ...free.map((p): P => [p.a, p.r]), ...mirrored(toe)];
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
  const o = flank(free.filter((p) => p.part === "outer"));
  const n = flank(free.filter((p) => p.part === "inner"));
  const mid = shape.treadHalf - 13;
  const foot: P[] = [[half - 18, S + 2.2], [half - 15.6, S + 9], [half - 11.2, S + 17]];
  const belt = (h: number, d: number) => [-1, -0.5, 0, 0.5, 1].map((t): P => [t * h, crown + 15.5 - d - 1.6 * t * t]);
  return {
    outer,
    inside: rounded([...foot, ...o, [mid, crown], [-mid, crown], ...n, ...mirrored(foot)]),
    belts: [belt(shape.treadHalf - 9, 10.5), belt(shape.treadHalf - 4, 12.6)],
    beads: [
      [half - 9, S + 6.2],
      [-(half - 9), S + 6.2],
    ],
  };
}

export interface RimSection {
  /** Felgenbett als geschlossene Fläche. */
  bed: P[];
  /** Scheibe von der Nabe bis zum Bett. */
  disc: P[];
  /** Reifenseite des Betts von Horn zu Horn, offen; dahinter liegt die Luftkammer. */
  chamber: P[];
}

export function rimSection(design: string, inch: number, J: number, et: number): RimSection {
  const d = wheelDesign(design);
  const half = (J * 25.4) / 2;
  const horn = half + FLANGE_TOP;
  const f = fitDesign(d, inch, horn - et);
  const visible = rimProfile({ inch, J, lip: d.lip, lipDepth: f.lipDepth }).map((p): P => [horn + p.z, p.r]);
  const R = visible[0]![1];
  const seat = seatContour(R, half);
  // Tiefbett auf der Reifenseite: überall eine Wandstärke von der sichtbaren Seite entfernt – gemessen
  // senkrecht zur Wand (rollende Kugel), sonst würde sie an steilen Stellen hauchdünn
  const wall = 5.5;
  const inner = half - 28;
  const well: P[] = [];
  for (let x = inner - 3; x >= -(inner - 3); x -= 3) {
    let r = 0;
    for (let i = 0; i < visible.length - 1; i++) {
      const [p, q] = [visible[i]!, visible[i + 1]!];
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 1.5));
      for (let k = 0; k <= n; k++) {
        const dx = p[0] + ((q[0] - p[0]) * k) / n - x;
        if (Math.abs(dx) < wall) r = Math.max(r, p[1] + ((q[1] - p[1]) * k) / n + Math.sqrt(wall * wall - dx * dx));
      }
    }
    if (r) well.push([x, Math.min(r, R - 21)]);
  }
  const tireSide: P[] = [...seat, ...well, ...mirrored(seat)];
  const under = (x: number) => {
    // Reifenseite an dieser Stelle, damit die Sichtseite nie darüber liegt
    for (let i = 0; i < tireSide.length - 1; i++) {
      const [a, b] = [tireSide[i]!, tireSide[i + 1]!];
      if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    }
    return R + 9;
  };
  const airSide = visible.map((p): P => [p[0], Math.abs(p[0]) < half + 1 ? Math.min(p[1], under(p[0]) - 4.5) : p[1]]);
  const front = f.face.profile.filter((p) => p[0] <= f.face.outer).map((p): P => [horn - p[1], p[0]]);
  const n = front.length;
  const back = front.map(([x, r], i): P => {
    // an der Nabe bis zur Anlagefläche, außen eine Speiche von rund 24 mm Tiefe
    const t = Math.min(1, Math.max(0, (r - 72) / 34));
    return [et * (1 - t) + (x - 24 + (6 * i) / n) * t, r];
  });
  // außen bis in die Bettwand hinein, aber nicht durch sie hindurch
  const inside = (p: P): P => [p[0], Math.min(p[1], under(p[0]) - 2.5)];
  const [x0, x1] = [front[n - 1]![0], back[n - 1]![0]];
  const foot = Array.from({ length: 9 }, (_, i): P => {
    const x = x0 + ((x1 - x0) * i) / 8;
    return [x, Math.max(f.face.outer - 30, under(x) - 2.5)];
  });
  return {
    bed: [...tireSide, ...airSide.reverse()],
    disc: [...front.map(inside), ...foot, ...back.map(inside).reverse()],
    chamber: tireSide,
  };
}
