// Reifenquerschnitt aus dem Kräftegleichgewicht statt aus dem Zeichenbrett.
//
// Ein Radialreifen hat in der Flanke nur Fäden in Meridianrichtung. Unter Innendruck gilt
// für die Flankenlinie (Purdy): cos ψ = k·(r_w² − r²), ψ = Winkel zur Radachse, r_w = Radius
// der größten Breite. Die Fäden dehnen sich nicht: Die Bogenlänge der Flanke bleibt gleich,
// egal auf welcher Felge der Reifen sitzt. Aus Bogenlänge, Gürtelkante und Felgenhorn folgt
// die Form – Stretch, Bauch und Einfederung sind damit gerechnet, nicht gezeichnet.
//
// Lateral a: ab Felgenmitte, + = außen. Radial r: ab Radmitte. Alles mm.
import type { Mesh, Pt } from "./mesh";
import { flangeRadius } from "./rimNorm";

export interface TireSpec {
  widthMm: number;
  aspect: number;
  rimInch: number;
  /** Felge, auf der der Reifen sitzt (Maulweite in Zoll). */
  rimJ: number;
  /** Messfelge der Größe (Zoll). */
  measuringJ: number;
  /** Querschnittsbreite auf der Messfelge; ohne Angabe die Nennbreite. */
  sectionWidth?: number;
  /** Außenhalbmesser unbelastet; ohne Angabe aus der Größe. */
  outerRadius?: number;
}

/** Abstände der Ansatzpunkte – Reifenbau, für alle Größen gleich. */
const FOOT_OUT = 7.5; // Flanke verlässt das Horn so weit außerhalb der Maulweite
const FOOT_UP = 1.2; // … und so weit über der Hornkante
const SHOULDER_DOWN = 19; // Übergang Flanke → Schulter unter der Lauffläche
const SHOULDER_OUT = 5.5; // … und so weit außerhalb der Laufflächenkante

interface Curve {
  k: number;
  rw: number;
}

const N = 72;

/** a(r) und Bogenlänge der Flankenlinie ab dem Fußpunkt. */
function trace(a0: number, r0: number, r1: number, c: Curve): { a: number[]; r: number[]; len: number } {
  const h = (r1 - r0) / N;
  const a = [a0];
  const r = [r0];
  let len = 0;
  let x = a0;
  for (let i = 0; i < N; i++) {
    const m = r0 + h * (i + 0.5);
    const q = Math.max(-0.985, Math.min(0.985, c.k * (c.rw * c.rw - m * m)));
    const s = Math.sqrt(1 - q * q);
    x += (q / s) * h;
    len += h / s;
    a.push(x);
    r.push(m + h / 2);
  }
  return { a, r, len };
}

/** Zu festem k den Radius r_w suchen, bei dem die Linie die Gürtelkante trifft. */
function hitShoulder(a0: number, r0: number, a1: number, r1: number, k: number): Curve {
  let lo = r0 - 400;
  let hi = r1 + 400;
  for (let i = 0; i < 44; i++) {
    const rw = (lo + hi) / 2;
    if (trace(a0, r0, r1, { k, rw }).a[N]! < a1) lo = rw;
    else hi = rw;
  }
  return { k, rw: (lo + hi) / 2 };
}

/** k so, dass `measure` (monoton in k) den Zielwert trifft. */
function fit(a0: number, r0: number, a1: number, r1: number, measure: (t: ReturnType<typeof trace>) => number, target: number): Curve {
  let lo = 1e-9;
  let hi = 1.2e-4;
  for (let i = 0; i < 40; i++) {
    const k = (lo + hi) / 2;
    if (measure(trace(a0, r0, r1, hitShoulder(a0, r0, a1, r1, k))) < target) lo = k;
    else hi = k;
  }
  return hitShoulder(a0, r0, a1, r1, (lo + hi) / 2);
}

export interface TireShape {
  spec: TireSpec;
  outerRadius: number;
  flange: number;
  /** Halbe Laufflächenbreite. */
  treadHalf: number;
  /** Bogenlänge der Flanke zwischen Horn und Schulter. */
  cord: number;
  /** Größte Breite auf dieser Felge, beide Seiten. */
  sectionWidth: number;
  /** Radius der größten Breite. */
  widestRadius: number;
  /** Neigung der Flanke zwischen Horn und Schulter: + = Reifen zieht nach innen (Stretch), Grad. */
  stretchDeg: number;
  /** Flankenlinie außen, vom Horn zur Schulter. */
  wall: Pt[];
}

export const nominalRadius = (t: { widthMm: number; aspect: number; rimInch: number }) => (t.rimInch * 25.4) / 2 + (t.widthMm * t.aspect) / 100;

function anchors(t: TireSpec, J: number, deflection = 0) {
  const Ro = t.outerRadius ?? nominalRadius(t);
  const flange = flangeRadius(t.rimInch);
  const treadHalf = (t.widthMm * 0.89 + 3) / 2;
  return {
    Ro,
    flange,
    treadHalf,
    a0: (J * 25.4) / 2 + FOOT_OUT,
    r0: flange + FOOT_UP,
    a1: treadHalf + SHOULDER_OUT + deflection * 0.12,
    r1: Ro - SHOULDER_DOWN - deflection,
  };
}

const maxOf = (t: { a: number[] }) => Math.max(...t.a);

/** Bogenlänge der Flanke – Eigenschaft des Reifens, festgelegt auf der Messfelge. */
export function cordLength(t: TireSpec): number {
  const m = anchors(t, t.measuringJ);
  const half = (t.sectionWidth ?? t.widthMm) / 2;
  const c = fit(m.a0, m.r0, m.a1, m.r1, maxOf, half);
  return trace(m.a0, m.r0, m.r1, c).len;
}

export function wallCurve(t: TireSpec, cord: number, deflection: number): { a: number[]; r: number[] } {
  const m = anchors(t, t.rimJ, deflection);
  const straight = Math.hypot(m.a1 - m.a0, m.r1 - m.r0);
  const c = fit(m.a0, m.r0, m.a1, m.r1, (q) => q.len, Math.max(cord, straight * 1.0004));
  return trace(m.a0, m.r0, m.r1, c);
}

export function tireShape(spec: TireSpec): TireShape {
  const m = anchors(spec, spec.rimJ);
  const cord = cordLength(spec);
  const w = wallCurve(spec, cord, 0);
  let i = 0;
  w.a.forEach((v, k) => {
    if (v > w.a[i]!) i = k;
  });
  return {
    spec,
    outerRadius: m.Ro,
    flange: m.flange,
    treadHalf: m.treadHalf,
    cord,
    sectionWidth: 2 * w.a[i]!,
    widestRadius: w.r[i]!,
    stretchDeg: (Math.atan2(m.a0 - m.a1, m.r1 - m.r0) * 180) / Math.PI,
    wall: w.a.map((a, k) => [a, w.r[k]!] as const),
  };
}

// ------------------------------------------------------------------ Außenkontur

/** Felgenschutzleiste: Höhe über der Flankenlinie, abhängig von der Bogenlänge ab Horn. */
export function protector(s: number, aspect: number): number {
  const h = aspect <= 45 ? 4.2 : aspect <= 50 ? 2.6 : 0.8;
  const up = 1 / (1 + Math.exp(-(s - 2.2) / 0.6));
  const down = 1 / (1 + Math.exp((s - 10.6) / 1.5));
  return h * up * down;
}

export interface Station {
  a: number;
  r: number;
  /** Bogenlänge ab Horn (Flanke) bzw. laterale Lage (Lauffläche). */
  v: number;
  part: "outer" | "tread" | "inner";
  /** Harte Kante: Tangente nur zur jeweiligen Seite. */
  side?: -1 | 1;
}

const GROOVES: [number, number][] = [
  [-0.62, 8],
  [-0.2, 10.5],
  [0.21, 10.5],
  [0.6, 7],
];
const GROOVE_DEPTH = 7.4;

/** Laufflächenhöhe über die Breite: flache Krone, zur Schulter hin stärker fallend. */
function crownDrop(a: number, half: number): number {
  const t = Math.abs(a) / half;
  return 1.3 * t * t + 4.4 * Math.pow(t, 6);
}

/** Ganzer Querschnitt von der inneren zur äußeren Hornkante, bei gegebener Einfederung. */
export function section(shape: TireShape, deflection: number): Station[] {
  const { spec, treadHalf, outerRadius } = shape;
  // Im Aufstand legt sich zuerst die Krone flach; an der Gürtelkante kommt nur ein Teil an.
  const carried = deflection * 0.7;
  const flat = 1 - 0.6 * Math.min(1, deflection / 8);
  const drop = (a: number, half: number) => crownDrop(a, half) * flat;
  const w = wallCurve(spec, shape.cord, carried);
  const crown = outerRadius - carried;
  const half: Station[] = [];
  let s = 0;
  const wall: Station[] = [];
  for (let i = 0; i <= N; i++) {
    const a = w.a[i]!;
    const r = w.r[i]!;
    if (i) s += Math.hypot(a - w.a[i - 1]!, r - w.r[i - 1]!);
    const p = Math.max(0, i - 1);
    const q = Math.min(N, i + 1);
    const l = Math.hypot(w.a[q]! - w.a[p]!, w.r[q]! - w.r[p]!);
    const na = (w.r[q]! - w.r[p]!) / l;
    const nr = -(w.a[q]! - w.a[p]!) / l;
    const o = protector(s, spec.aspect);
    wall.push({ a: a + na * o, r: r + nr * o, v: s, part: "outer" });
  }
  // Einlauf unter die Hornkante, damit zwischen Reifen und Horn keine Lücke bleibt
  const f = wall[0]!;
  half.push({ a: f.a - 5.5, r: f.r - 4, v: -7, part: "outer" }, { a: f.a - 2.4, r: f.r - 1.2, v: -3, part: "outer" });
  // Schulter: kubischer Bogen von der Flanke zur Laufflächenkante
  const te: Pt = [treadHalf, crown - drop(treadHalf, treadHalf)];
  // Er beginnt dort, wo die Flanke noch nicht steiler nach innen läuft als die Sehne zur
  // Laufflächenkante – so bleibt die Schulter gewölbt, statt eine Taille zu bekommen.
  let last = N;
  while (last > N * 0.66) {
    const p = wall[last]!;
    const q = wall[last - 2]!;
    if ((p.a - q.a) / (p.r - q.r) >= (te[0] - p.a) / (te[1] - p.r) + 0.06) break;
    last--;
  }
  const e = wall[last]!;
  const e1 = wall[last - 2]!;
  const el = Math.hypot(e.a - e1.a, e.r - e1.r) || 1;
  const t1: Pt = [(e.a - e1.a) / el, (e.r - e1.r) / el];
  s = e.v;
  // immer gleich viele Punkte, damit sich Querschnitte mischen lassen
  for (let i = 0; i <= N; i++) {
    const f = (last * i) / N;
    const j = Math.min(last - 1, Math.floor(f));
    const [p, q] = [wall[j]!, wall[j + 1]!];
    const m = (x: number, y: number) => x + (y - x) * (f - j);
    half.push({ a: m(p.a, q.a), r: m(p.r, q.r), v: m(p.v, q.v), part: "outer" });
  }
  const slope = drop(treadHalf, treadHalf) - drop(treadHalf - 1, treadHalf);
  const tl = Math.hypot(1, slope);
  const L = Math.hypot(te[0] - e.a, te[1] - e.r);
  const c1: Pt = [e.a + t1[0] * L * 0.45, e.r + t1[1] * L * 0.45];
  const c2: Pt = [te[0] + (L * 0.4) / tl, te[1] - (slope * L * 0.4) / tl];
  for (let i = 1; i <= 14; i++) {
    const t = i / 14;
    const u = 1 - t;
    const b = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] as const;
    const a = b[0] * e.a + b[1] * c1[0] + b[2] * c2[0] + b[3] * te[0];
    const r = b[0] * e.r + b[1] * c1[1] + b[2] * c2[1] + b[3] * te[1];
    s += L / 14;
    half.push({ a, r, v: s, part: "outer" });
  }
  // Lauffläche mit echten Längsrillen, von außen nach innen
  const tread: Station[] = [];
  const at = (a: number, d = 0, side?: -1 | 1) => tread.push({ a, r: crown - drop(a, treadHalf) - d, v: a, part: "tread", side });
  const cuts = GROOVES.map(([c, b]) => ({ c: c * treadHalf, b })).sort((p, q) => q.c - p.c);
  let from = treadHalf;
  for (const g of cuts) {
    const o = g.c + g.b / 2;
    const i = g.c - g.b / 2;
    const n = Math.max(2, Math.round((from - o) / 6));
    for (let j = 0; j < n; j++) at(from + ((o - from) * j) / n);
    at(o, 0, -1);
    at(o, 0, 1);
    at(o - 1.1, GROOVE_DEPTH, -1);
    at(o - 1.1, GROOVE_DEPTH, 1);
    at(i + 1.1, GROOVE_DEPTH, -1);
    at(i + 1.1, GROOVE_DEPTH, 1);
    at(i, 0, -1);
    from = i;
  }
  at(from, 0, 1);
  const n = Math.max(3, Math.round((from + treadHalf) / 6));
  for (let j = 1; j <= n; j++) at(from + ((-treadHalf - from) * j) / n);
  const inner = half.map((p) => ({ ...p, a: -p.a, part: "inner" as const })).reverse();
  return [...half, ...tread, ...inner];
}

export interface TireMeshes {
  outer: Mesh;
  tread: Mesh;
  inner: Mesh;
}

export interface TireLoad {
  /** Abstand Radmitte → Fahrbahn; ohne Angabe unbelastet. */
  staticRadius?: number;
  /** Sturz zur Fahrbahn, Grad (− = oben nach innen). */
  camberDeg?: number;
  segments?: number;
}

/** Weiche obere Schranke 0: die Lauffläche hebt nicht mit einem Knick ab. */
const softPlus = (x: number, w: number) => (x > 12 * w ? x : w * Math.log1p(Math.exp(x / w)));

/**
 * Netz des Reifens im Radsystem (x rechts, y oben, z außen; Ursprung Felgenmitte).
 * Aufstand: Die Lauffläche liegt auf der Fahrbahn auf, die Flanke baucht darüber aus.
 */
export function tireMeshes(shape: TireShape, load: TireLoad = {}): TireMeshes {
  const seg = load.segments ?? 220;
  const h = load.staticRadius ?? 0;
  const Ro = shape.outerRadius;
  const maxD = h > 0 ? Math.max(0, Ro - h) + 3 : 0;
  const steps = maxD > 0 ? 7 : 1;
  const tables = Array.from({ length: steps }, (_, i) => section(shape, steps === 1 ? 0 : (maxD * i) / (steps - 1)));
  const base = tables[0]!;
  const n = base.length;
  const tilt = Math.tan(((load.camberDeg ?? 0) * Math.PI) / 180);
  // Teilung: unten enger, dort ändert sich die Form am schnellsten
  const angles: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * 2 - 1;
    angles.push(-Math.PI / 2 + Math.PI * (h > 0 ? 0.55 * t + 0.45 * t * t * t : t));
  }
  const X = new Float32Array((seg + 1) * n * 3);
  const A = new Float32Array(n);
  const R = new Float32Array(n);
  const tan = new Float32Array((seg + 1) * n * 2);
  for (let i = 0; i <= seg; i++) {
    const th = angles[i]!;
    const down = -Math.sin(th);
    const reach = h > 0 && down > 0.5 ? h / down : Infinity;
    const d = h > 0 && down > 0.5 ? Math.min(maxD, softPlus(Ro - reach, 1.6)) : 0;
    const f = steps > 1 ? (d / maxD) * (steps - 1) : 0;
    const k = Math.min(steps - 1, Math.floor(f));
    const k1 = Math.min(steps - 1, k + 1);
    for (let j = 0; j < n; j++) {
      const p = tables[k]![j]!;
      const q = tables[k1]![j]!;
      A[j] = p.a + (q.a - p.a) * (f - k);
      let r = p.r + (q.r - p.r) * (f - k);
      if (reach < Infinity) {
        // Fahrbahn im Radsystem: durch den Sturz gegen die Radachse geneigt
        const g = (h - A[j]! * tilt) / down;
        if (r > g - 2) r = g - softPlus(g - r, 0.5);
      }
      R[j] = r;
    }
    const c = Math.cos(th);
    const s = Math.sin(th);
    for (let j = 0; j < n; j++) {
      const o = (i * n + j) * 3;
      X[o] = R[j]! * c;
      X[o + 1] = R[j]! * s;
      X[o + 2] = A[j]!;
      const side = base[j]!.side;
      const p = side === 1 ? j : Math.max(0, j - 1);
      const q = side === -1 ? j : Math.min(n - 1, j + 1);
      tan[(i * n + j) * 2] = R[q]! - R[p]!;
      tan[(i * n + j) * 2 + 1] = A[q]! - A[p]!;
    }
  }
  const range = (part: Station["part"]) => {
    const a = base.findIndex((p) => p.part === part);
    let b = a;
    while (b + 1 < n && base[b + 1]!.part === part) b++;
    // Nachbarteil um einen Punkt überlappen, damit keine Fuge bleibt
    return part === "tread" ? [a - 1, b + 1] : [a, b];
  };
  const build = (part: Station["part"]): Mesh => {
    const [j0, j1] = range(part) as [number, number];
    const m = j1 - j0 + 1;
    const pos = new Float32Array((seg + 1) * m * 3);
    const nor = new Float32Array((seg + 1) * m * 3);
    const uv = new Float32Array((seg + 1) * m * 2);
    const idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const c = Math.cos(angles[i]!);
      const s = Math.sin(angles[i]!);
      const im = i === 0 ? seg - 1 : i - 1;
      const ip = i === seg ? 1 : i + 1;
      for (let j = j0; j <= j1; j++) {
        const o = (i * n + j) * 3;
        const w = i * m + (j - j0);
        const dr = tan[(i * n + j) * 2]!;
        const da = tan[(i * n + j) * 2 + 1]!;
        // t1 um den Reifen, t2 entlang des Querschnitts (außen → innen); n = t2 × t1
        const ux = X[(ip * n + j) * 3]! - X[(im * n + j) * 3]!;
        const uy = X[(ip * n + j) * 3 + 1]! - X[(im * n + j) * 3 + 1]!;
        const uz = X[(ip * n + j) * 3 + 2]! - X[(im * n + j) * 3 + 2]!;
        const vx = dr * c;
        const vy = dr * s;
        let nx = uy * da - uz * vy;
        let ny = uz * vx - ux * da;
        let nz = ux * vy - uy * vx;
        const l = -(Math.hypot(nx, ny, nz) || 1);
        nx /= l;
        ny /= l;
        nz /= l;
        pos.set([X[o]!, X[o + 1]!, X[o + 2]!], w * 3);
        nor.set([nx, ny, nz], w * 3);
        const st = base[j]!;
        uv.set([angles[i]!, st.part === part ? st.v : st.a], w * 2);
      }
    }
    for (let i = 0; i < seg; i++)
      for (let j = 0; j < m - 1; j++) {
        const a = i * m + j;
        idx.push(a, a + 1, a + m + 1, a, a + m + 1, a + m);
      }
    return { pos, nor, uv, idx: new Uint32Array(idx) };
  };
  return { outer: build("outer"), tread: build("tread"), inner: build("inner") };
}
