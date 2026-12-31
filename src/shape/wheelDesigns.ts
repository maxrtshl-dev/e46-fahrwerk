// Felgendesigns als Konturen. Maße in mm für die jeweilige Bezugsgröße.
import type { Pt } from "./mesh";
import type { FaceSpec, Recess, RimSpec } from "./wheelShape";
import { flangeRadius } from "./rimNorm";
import { smoothstep } from "./curve";

export interface WheelDesign {
  id: string;
  /** Größe, für die die Konturen gelten. */
  inch: number;
  lip: RimSpec["lip"];
  /** Bezugsrad der Tiefenangaben: Abstand Hornebene → Radanlagefläche. */
  mountDepth: number;
  /** Tiefe des Nabendeckels hinter der Hornebene am Bezugsrad. */
  capDepth: number;
  /** Lage der Schraubensitze am Bezugsrad. */
  boltDepth: number;
  /** Winkel der ersten Schraube gegen die erste Speiche, Grad. */
  boltAngle: number;
  /** Ventil: Winkel gegen die erste Speiche, Grad; fehlt = nicht sichtbar. */
  valve?: number;
  /** Was passiert, wenn die Anlagefläche tiefer liegt: ganze Scheibe wandert, oder nur die Mitte (konkav). */
  dish: "disc" | "concave";
  face: FaceSpec;
}

const rot = (p: Pt, deg: number): Pt => {
  const a = (-deg * Math.PI) / 180;
  return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
};
/** Halbe Kontur an der Fensterachse (Winkel gegen die Speiche) spiegeln und schließen. */
const mirrorAt = (half: Pt[], deg: number): Pt[] => {
  const back = half.map((p) => {
    const q = rot(p, -deg);
    return rot([-q[0], q[1]], deg);
  });
  return [...half, ...back.reverse().slice(0, -1)];
};
const symmetric = (right: Pt[]): Pt[] => [...right, ...right.map(([x, y]) => [-x, y] as const).reverse()];
const circle = (cx: number, cy: number, r: number, n = 28): Pt[] =>
  Array.from({ length: n }, (_, i) => [cx + r * Math.cos((Math.PI * 2 * i) / n), cy + r * Math.sin((Math.PI * 2 * i) / n)] as const);
const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n: number): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  });

/** Schraubentasche: enge Bohrung bis zum Sitz, darum eine flache Mulde mit Auslauf nach außen. */
function boltPocket(angle: number, seat: number, face: (r: number) => number, o: { bore?: number; bowl?: number; run?: number; tip?: number } = {}): Recess[] {
  const { bore = 13.4, bowl = 16.8, run = 20, tip = 13.5 } = o;
  const along = (x: number, y: number) => rot([x, y], -angle)[1] - 60;
  const mould = (s: number) => 5 * (1 - smoothstep(-10, run + tip, s));
  return [
    {
      line: [...arc(0, 60, bowl, 170, 370, 24), ...arc(0, 60 + run, tip, 10, 170, 14)].map((p) => rot(p, angle)),
      wall: 5.5,
      depth: (x, y) => mould(along(x, y)),
    },
    {
      line: circle(0, 60, bore, 34).map((p) => rot(p, angle)),
      wall: 3.2,
      depth: (x, y, r) => Math.max(0, seat - face(r) - mould(along(x, y))),
    },
  ];
}

// ---------------------------------------------------------------- BMW Styling 68 M
// Konturen aus dem Produktfoto (Außenhorn 17" = 235,6 mm als Maßstab), über alle fünf Speichen
// gemittelt; Tiefen aus der Parallaxe in drei Fotos vom Auto. Genauigkeit rund ±2 mm.
const S68_WINDOW: Pt[] = [
  [67.4, 93.5], [63.9, 96.2], [60.6, 99.1], [57.3, 102], [54.2, 105.2], [51.3, 108.6], [48.7, 112.1], [46.2, 115.8], [43.9, 119.5],
  [41.9, 123.4], [40, 127.4], [38.3, 131.5], [37, 135.7], [35.9, 140], [35, 144.4], [34.4, 148.8], [34.2, 153.3], [34.3, 157.9],
  [34.8, 162.4], [35.5, 166.9], [36.4, 171.4], [37.6, 175.8], [39.4, 180.3], [41.7, 186.4], [43.9, 194], [45.7, 203.3], [47.1, 213.4], [48.6, 226],
];
const S68_PROFILE: Pt[] = [
  [30, 30.4], [40, 29.6], [60, 27.5], [70, 25.4], [80, 21.8], [90, 16.6], [100, 11.8], [110, 8.8], [120, 7.1], [135, 6.2], [150, 7.2],
  [165, 10.4], [180, 13.4], [192, 15], [200, 15.6], [206, 15.9], [210, 16.6], [214, 18.5],
];

function styling68(): WheelDesign {
  const face = (r: number) => {
    let i = 0;
    while (i < S68_PROFILE.length - 2 && r > S68_PROFILE[i + 1]![0]) i++;
    const [a, b] = [S68_PROFILE[i]!, S68_PROFILE[i + 1]!];
    return a[1] + ((b[1] - a[1]) * (r - a[0])) / (b[0] - a[0]);
  };
  const slot = symmetric([
    ...arc(0, 100.4, 5.7, -90, 0, 7).slice(1), [5.8, 112], [6, 120], [6.3, 130], [6.6, 142], [6.8, 154], [7, 168], [7, 179.4], [6.4, 181.8], [4.6, 183],
  ]);
  const hole = circle(0, 59.8, 3.9, 18);
  const channel: Recess = {
    line: symmetric([...arc(0, 60.4, 11.9, -90, 0, 9).slice(1), [12, 75], [11.9, 99], [11.6, 119], [11.3, 139], [11, 171], [10.9, 195], [10.9, 212]]),
    wall: 3.5,
    // Der Kanal beginnt flach am kleinen Loch und wird zum Schlitz hin tiefer.
    depth: (_x, y) => 7.5 + 13.5 * smoothstep(60, 104, y),
  };
  return {
    id: "styling68",
    inch: 17,
    lip: "step",
    mountDepth: 62.25,
    capDepth: 30.5,
    boltDepth: 45,
    boltAngle: 36,
    valve: 180,
    dish: "disc",
    face: {
      repeat: 5,
      openings: [{ line: mirrorAt(S68_WINDOW, 36) }, { line: slot, wall: { depth: 9, round: 1.2, steep: 6 } }, { line: hole, wall: { depth: 9, round: 0.7, steep: 9 } }],
      recesses: [channel, ...boltPocket(36, 41.5, face)],
      profile: S68_PROFILE,
      wall: { depth: 23, round: 3, steep: 4.6 },
      crown: { height: 1.3, reach: 20 },
      outer: 213,
      bore: 31,
    },
  };
}

export const DESIGNS: Record<string, WheelDesign> = { styling68: styling68() };

/**
 * Design auf eine andere Größe und Tiefe bringen. Die Nabe (Lochkreis) bleibt, die Speichen
 * strecken sich; die Lage der Scheibe folgt aus Breite und Einpresstiefe.
 */
export function fitDesign(d: WheelDesign, inch: number, mountDepth: number): { face: FaceSpec; cap: number; bolt: number } {
  const hub = 74;
  const R0 = flangeRadius(d.inch);
  const R1 = flangeRadius(inch);
  const k = (R1 - hub) / (R0 - hub);
  const map = (r: number) => (r <= hub ? r : hub + (r - hub) * k);
  const back = (r: number) => (r <= hub ? r : hub + (r - hub) / k);
  const pt = (p: Pt): Pt => {
    const r = Math.hypot(p[0], p[1]);
    const f = r > 0 ? map(r) / r : 1;
    return [p[0] * f, p[1] * f];
  };
  const shift = mountDepth - d.mountDepth;
  const share = (r: number) => (d.dish === "disc" ? 1 : 1 - smoothstep(hub, R1 - 22, r));
  const f = d.face;
  return {
    cap: d.capDepth + shift,
    bolt: d.boltDepth + shift,
    face: {
      ...f,
      openings: f.openings.map((o) => ({ ...o, line: o.line.map(pt) })),
      recesses: f.recesses?.map((q) => ({
        ...q,
        line: q.line.map(pt),
        depth: (x, y) => {
          const r = Math.hypot(x, y);
          const g = r > 0 ? back(r) / r : 1;
          return q.depth(x * g, y * g, r * g);
        },
      })),
      profile: f.profile.map(([r, z]) => [map(r), z + shift * share(map(r))] as const),
      outer: map(f.outer),
    },
  };
}
