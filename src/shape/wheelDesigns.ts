// Felgendesigns als Konturen. Maße in mm für die jeweilige Bezugsgröße.
import type { Pt } from "./mesh";
import type { FaceSpec, Recess, RimSpec } from "./wheelShape";
import { flangeRadius } from "./rimNorm";
import { smoothstep } from "./curve";
import { around, bent, blend, cut, disc, mirrored, ring, spoke, windows, type Field } from "./wheelField";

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
  /** Radschrauben liegen unter einem Deckel. */
  covered?: boolean;
  /** Nabendeckel des Fahrzeugherstellers: nimmt das Bild aus dem Fotopaket, wenn es eins gibt. */
  badge?: boolean;
  /** Verschraubung Stern/Lippe bei mehrteiligen Rädern: Anzahl und Abstand zur Hornkante. */
  studs?: { count: number; inset: number };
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
// gemittelt; Tiefen aus der Parallaxe in vier Fotos vom Auto. Genauigkeit rund ±2 mm.
const S68_WINDOW: Pt[] = [
  [67.4, 93.5], [63.9, 96.2], [60.6, 99.1], [57.3, 102], [54.2, 105.2], [51.3, 108.6], [48.7, 112.1], [46.2, 115.8], [43.9, 119.5],
  [41.9, 123.4], [40, 127.4], [38.3, 131.5], [37, 135.7], [35.9, 140], [35, 144.4], [34.4, 148.8], [34.2, 153.3], [34.3, 157.9],
  [34.8, 162.4], [35.5, 166.9], [36.4, 171.4], [37.6, 175.8], [39.4, 180.3], [41.7, 186.4], [43.9, 194], [45.7, 203.3], [47.1, 213.4], [48.6, 226],
];
const S68_PROFILE: Pt[] = [
  [30, 30.4], [40, 29.6], [60, 27.5], [70, 25.4], [80, 21.8], [90, 16.6], [100, 11.8], [110, 8.8], [120, 7.1], [135, 6.2], [150, 7.2],
  // Zum Rand hin abfallend, dann mit kleiner Hohlkehle in die Wand hinter der Lippe
  [165, 10.2], [180, 13.3], [190, 16.1], [196.5, 18.3], [202, 20.7], [206, 22.5], [209, 23.9], [210.4, 24.4], [211.4, 24.3], [212, 23.8], [212.4, 23],
];
/** Boden der Nut zwischen den Doppelspeichen: eben, aus der Lage des kleinen Lochs in allen fünf Speichen. */
const S68_FLOOR = 46.5;

function styling68(): WheelDesign {
  const face = (r: number) => {
    let i = 0;
    while (i < S68_PROFILE.length - 2 && r > S68_PROFILE[i + 1]![0]) i++;
    const [a, b] = [S68_PROFILE[i]!, S68_PROFILE[i + 1]!];
    return a[1] + ((b[1] - a[1]) * (r - a[0])) / (b[0] - a[0]);
  };
  // Durchbruch zwischen den beiden Speichen: beginnt bei r = 95 und läuft offen bis ins Bett
  const slot = symmetric([[5.2, 95], [6.7, 95.5], [7.4, 97], [7.5, 100], [7.5, 226]]);
  const hole = circle(0, 59.8, 3.9, 18);
  const channel: Recess = {
    line: symmetric([...arc(0, 60.4, 11.9, -90, 0, 9).slice(1), [11.9, 75], [11.9, 104]]),
    wall: 4.4,
    groove: { round: 2.8, steep: 14 },
    depth: (_x, _y, r) => S68_FLOOR - face(r),
  };
  return {
    id: "styling68",
    inch: 17,
    badge: true,
    lip: "step",
    mountDepth: 62.25,
    capDepth: 30.5,
    boltDepth: 54,
    boltAngle: 36,
    valve: 180,
    dish: "disc",
    face: {
      repeat: 5,
      openings: [{ line: mirrorAt(S68_WINDOW, 36) }, { line: slot, wall: { depth: 25, round: 2.8, steep: 14 } }, { line: hole, wall: { depth: 9, round: 0.7, steep: 9 } }],
      recesses: [channel, ...boltPocket(36, 50.5, face)],
      profile: S68_PROFILE,
      wall: { depth: 23, round: 2.4, steep: 4.8 },
      crown: { height: 1.3, reach: 20 },
      outer: 212.4,
      bore: 31,
    },
  };
}

// ---------------------------------------------------------------- Designs aus Flächenfunktionen

interface Cast {
  id: string;
  inch: number;
  /** Bezugsrad für die Tiefen. */
  J: number;
  et: number;
  lip: RimSpec["lip"];
  dish: WheelDesign["dish"];
  repeat: 5 | 1;
  /** Wie viele gleiche Speichen – bestimmt mit `boltAngle` die Lage der Schrauben. */
  boltAngle: number;
  field: Field;
  profile: Pt[];
  wall?: FaceSpec["wall"];
  crown?: FaceSpec["crown"];
  relief?: FaceSpec["relief"];
  outer: number;
  /** Tiefe des Nabendeckels; fehlt = Höhe der Nabe. */
  cap?: number;
  covered?: boolean;
  badge?: boolean;
  studs?: WheelDesign["studs"];
  bowl?: { bore?: number; bowl?: number; run?: number; tip?: number };
}

function cast(c: Cast): WheelDesign {
  const mount = (c.J * 25.4) / 2 + 8 - c.et;
  const face = lineOf(c.profile);
  const seat = mount - 20.5;
  const pockets = c.covered ? [] : boltPocket(c.boltAngle, seat, face, { run: 1, tip: 15.5, ...c.bowl }).map((q) => (c.repeat === 1 ? { ...q, repeat: 5 } : q));
  return {
    id: c.id,
    inch: c.inch,
    lip: c.lip,
    mountDepth: mount,
    capDepth: c.cap ?? face(34) + 0.6,
    boltDepth: seat + 3.5,
    boltAngle: c.boltAngle,
    dish: c.dish,
    covered: c.covered,
    badge: c.badge,
    studs: c.studs,
    face: {
      repeat: c.repeat,
      openings: windows(c.field, c.repeat, c.outer).map((line) => ({ line })),
      recesses: pockets,
      profile: c.profile,
      wall: c.wall ?? { depth: 28, round: 2.6, steep: 9 },
      crown: c.crown,
      relief: c.relief,
      outer: c.outer,
      bore: 31,
    },
  };
}

const lineOf = (p: Pt[]) => (r: number) => {
  let i = 0;
  while (i < p.length - 2 && r > p[i + 1]![0]) i++;
  const [a, b] = [p[i]!, p[i + 1]!];
  return a[1] + ((b[1] - a[1]) * (r - a[0])) / (b[0] - a[0]);
};
const R18 = flangeRadius(18);

/** BMW M Sternspeiche 193: fünf Speichenpaare, die sich zum Horn hin leicht öffnen. */
const styling193 = () =>
  cast({
    id: "styling193", inch: 18, badge: true, J: 8, et: 34, lip: "flush", dish: "concave", repeat: 5, boltAngle: 36, outer: R18 - 13.2,
    field: blend(13, disc(79), ring(R18 - 21), around(mirrored(spoke(bent([[10, 30, 15], [14, 84, 12.6], [20.5, 140, 11.4], [29, 195, 11.4], [37.5, 242, 14]]))), 5, 13)),
    profile: [[30, 41], [72, 40], [88, 37.5], [110, 31], [140, 22.5], [170, 16], [200, 11.6], [220, 9.4], [236, 8.4]],
    wall: { depth: 30, round: 2.8, steep: 9 }, crown: { height: 1.3, reach: 11 },
  });

/** BMW M Doppelspeiche 135 (Performance-Paket): fünf schmale Paare, fast parallel. */
const styling135 = () =>
  cast({
    id: "styling135", inch: 18, badge: true, J: 8, et: 47, lip: "flush", dish: "concave", repeat: 5, boltAngle: 36, outer: R18 - 13.2,
    field: blend(11, disc(77), ring(R18 - 22), around(mirrored(spoke(bent([[15.5, 30, 13], [16.2, 90, 11.2], [18, 150, 10.4], [21.6, 205, 10.8], [26, 244, 14]]))), 5, 11)),
    profile: [[30, 29.5], [70, 28.5], [86, 26.5], [110, 21.5], [145, 15], [180, 11], [210, 9], [236, 8.2]],
    wall: { depth: 28, round: 2.4, steep: 9 }, crown: { height: 1, reach: 9.5 },
  });

/** BMW M Doppelspeiche 67 (M3): zehn schlanke Speichen in fünf Paaren. */
const styling67 = () =>
  cast({
    id: "styling67", inch: 18, badge: true, J: 8, et: 47, lip: "flush", dish: "concave", repeat: 5, boltAngle: 36, outer: R18 - 13.2,
    field: blend(10, disc(78), ring(R18 - 20.5), around(mirrored(spoke([[14, 40, 10.5], [21, 110, 9], [29.5, 180, 8.6], [37.5, 246, 11]])), 5, 10)),
    profile: [[30, 30], [72, 29], [86, 27.4], [110, 22], [145, 15.4], [180, 11], [210, 8.8], [236, 8]],
    wall: { depth: 28, round: 2.2, steep: 9 }, crown: { height: 1.2, reach: 8 },
  });

/** Kreuzspeiche, mehrteilig mit verschraubter Lippe. */
const kreuzspeiche = () => {
  const arm = spoke([[-23, 66, 5.4], [-1.5, 143, 4.6], [20.5, 216, 5.4]]);
  return cast({
    id: "kreuzspeiche", inch: 18, J: 8.5, et: 20, lip: "deep", dish: "disc", repeat: 5, boltAngle: 36, outer: R18 - 25,
    field: blend(5, disc(83), ring(R18 - 44), around(mirrored(arm), 15, 5)),
    profile: [[30, 58], [70, 57], [84, 55.6], [105, 52.5], [140, 48.6], [180, 46], [205, 45], [223.5, 45]],
    wall: { depth: 20, round: 1.6, steep: 9 }, crown: { height: 1.3, reach: 4.6 }, studs: { count: 35, inset: 34.5 },
  });
};

/** Zwanzig dünne Radialspeichen, Schrauben unter dem Deckel. */
const klassik20 = () =>
  cast({
    id: "klassik20", inch: 18, J: 8, et: 47, lip: "step", dish: "disc", repeat: 5, boltAngle: 36, outer: R18 - 22.4, covered: true,
    field: blend(6, disc(76), ring(R18 - 29), around(spoke([[0, 60, 7], [0, 130, 5.3], [0, 230, 6.6]]), 20, 6)),
    profile: [[30, 13], [58, 13.4], [72, 15.2], [84, 17], [110, 16], [150, 13.4], [190, 11.6], [226, 10.8]],
    wall: { depth: 22, round: 1.8, steep: 8 }, crown: { height: 1.5, reach: 5.5 }, cap: 12.2,
  });

/** Fünf breite Paare aus parallelen, flachen Speichen. */
const parallelspeiche = () =>
  cast({
    id: "parallelspeiche", inch: 18, J: 8, et: 20, lip: "step", dish: "disc", repeat: 5, boltAngle: 36, outer: R18 - 22.4,
    field: blend(9, disc(80), ring(R18 - 34), around(mirrored(spoke([[24.5, 40, 15.5], [25, 130, 14.2], [26, 240, 15]])), 5, 9)),
    profile: [[30, 36], [74, 35], [92, 30], [115, 23], [145, 16.8], [180, 13], [226, 11]],
    wall: { depth: 28, round: 2.2, steep: 9 }, crown: { height: 0.6, reach: 12 },
  });

/** Sechs kräftige Speichen, geschmiedete Bauart aus dem Motorsport. */
const sechsspeiche = () =>
  cast({
    id: "sechsspeiche", inch: 18, J: 8.5, et: 35, lip: "flush", dish: "concave", repeat: 1, boltAngle: 0, outer: R18 - 13.2,
    field: blend(26, disc(82), ring(R18 - 24), around(spoke(bent([[0, 40, 26], [0, 90, 22.5], [0, 140, 20], [0, 190, 20.5], [0, 245, 27]])), 6, 26)),
    profile: [[30, 43], [72, 42], [90, 39], [115, 32], [145, 23.5], [175, 16.5], [205, 11.5], [236, 8.8]],
    wall: { depth: 34, round: 3.6, steep: 8 }, crown: { height: 1.7, reach: 17 },
  });

/** Zehn schlanke Speichen, die am Horn ausstellen. */
const zehnspeiche = () =>
  cast({
    id: "zehnspeiche", inch: 18, J: 8.5, et: 40, lip: "flush", dish: "concave", repeat: 5, boltAngle: 18, outer: R18 - 13.2,
    field: blend(15, disc(80), ring(R18 - 19), around(spoke(bent([[0, 40, 12.5], [0, 95, 10.4], [0, 150, 8.6], [0, 200, 8.8], [0, 246, 13]])), 10, 15)),
    profile: [[30, 40], [72, 39], [88, 36], [115, 28.5], [150, 19], [185, 12.6], [215, 9.4], [236, 8.4]],
    wall: { depth: 31, round: 2.6, steep: 9 }, crown: { height: 1.3, reach: 9 },
  });

/** Zehn Y-Speichen, außen gegabelt. */
const ypsilon = () => {
  const stem: [number, number, number][] = [[0, 40, 10.5], [0, 100, 8.6], [0, 148, 7.8]];
  const arm = spoke(bent([[0, 142, 7.4], [6, 172, 6.6], [16, 206, 6.4], [26.5, 246, 8.4]]));
  return cast({
    id: "ypsilon", inch: 18, J: 8.5, et: 35, lip: "flush", dish: "concave", repeat: 5, boltAngle: 18, outer: R18 - 13.2,
    field: blend(11, disc(80), ring(R18 - 19), around(blend(6, spoke(stem), mirrored(arm)), 10, 11)),
    profile: [[30, 45], [72, 44], [88, 41], [115, 33], [150, 21.5], [185, 13.6], [215, 9.6], [236, 8.4]],
    wall: { depth: 30, round: 2.2, steep: 9 }, crown: { height: 1.2, reach: 7.5 },
  });
};

/** Sieben Doppelspeichen, leichte Rennsportform. */
const doppel7 = () =>
  cast({
    id: "doppel7", inch: 18, J: 8.5, et: 35, lip: "flush", dish: "concave", repeat: 1, boltAngle: 36, outer: R18 - 13.2,
    field: blend(13, disc(80), ring(R18 - 19), around(mirrored(spoke(bent([[4, 40, 13], [8.5, 95, 9.6], [16, 150, 7.9], [25, 200, 7.8], [34, 246, 10]]))), 7, 13)),
    profile: [[30, 45], [72, 44], [88, 41], [115, 32.5], [150, 21.5], [185, 13.6], [215, 9.6], [236, 8.4]],
    wall: { depth: 31, round: 2.4, steep: 9 }, crown: { height: 1.3, reach: 8.5 },
  });

/** Fünf breite Speichen im Tiefbett mit polierter Lippe. */
const tiefbett5 = () =>
  cast({
    id: "tiefbett5", inch: 17, J: 8.5, et: 13, lip: "deep", dish: "disc", repeat: 5, boltAngle: 36, outer: flangeRadius(17) - 25,
    field: cut(
      blend(24, disc(82), ring(flangeRadius(17) - 44), around(spoke(bent([[0, 40, 33], [0, 90, 28], [0, 135, 25], [0, 180, 27], [0, 226, 38]])), 5, 24)),
      around(blend(6, disc(4.5, 0, 104), spoke([[0, 104, 4.5], [0, 172, 7]])), 5, 1),
    ),
    profile: [[30, 63], [72, 62], [90, 59.6], [120, 55], [155, 51.6], [188, 50], [210.7, 50]],
    wall: { depth: 28, round: 3.6, steep: 8 }, crown: { height: 1.4, reach: 18 }, studs: { count: 30, inset: 34.5 },
  });

const MAKERS: Record<string, () => WheelDesign> = { styling68, styling193, styling135, styling67, kreuzspeiche, klassik20, parallelspeiche, sechsspeiche, zehnspeiche, ypsilon, doppel7, tiefbett5 };
const made = new Map<string, WheelDesign>();

export const designIds = () => [...new Set([...Object.keys(MAKERS), ...made.keys()])];
export const hasDesign = (id: string) => made.has(id) || id in MAKERS;
/** Eigenes Design (aus einem Produktfoto) bekannt machen. */
export const registerDesign = (d: WheelDesign) => void made.set(d.id, d);
/** Design holen; gebaut wird es erst, wenn es jemand braucht. */
export function wheelDesign(id: string): WheelDesign {
  const key = hasDesign(id) ? id : "styling68";
  let d = made.get(key);
  if (!d) {
    d = MAKERS[key]!();
    made.set(key, d);
  }
  return d;
}

/**
 * Design auf eine andere Größe und Tiefe bringen. Die Nabe (Lochkreis) bleibt, die Speichen
 * strecken sich; die Lage der Scheibe folgt aus Breite und Einpresstiefe.
 */
export function fitDesign(d: WheelDesign, inch: number, mountDepth: number): { face: FaceSpec; cap: number; bolt: number; lipDepth: number } {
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
  const edge = f.profile[f.profile.length - 1]!;
  return {
    lipDepth: edge[1] + shift * share(map(edge[0])),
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
      relief: f.relief && ((x, y, r) => f.relief!((x * back(r)) / r, (y * back(r)) / r, back(r))),
      profile: f.profile.map(([r, z]) => [map(r), z + shift * share(map(r))] as const),
      outer: map(f.outer),
    },
  };
}
