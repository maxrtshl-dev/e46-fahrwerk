// Linienzüge in der Radebene: glätten, neu abtasten, Abstände, Monotonkurven.
import type { Pt } from "./mesh";

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Gleichmäßig neu abtasten; geschlossene Züge ohne doppelten Endpunkt. */
export function resample(p: Pt[], step: number, closed: boolean): Pt[] {
  const src = closed ? [...p, p[0]!] : p;
  let len = 0;
  for (let i = 1; i < src.length; i++) len += dist(src[i - 1]!, src[i]!);
  const n = Math.max(closed ? 6 : 1, Math.round(len / step));
  const out: Pt[] = [];
  let k = 1;
  let run = 0;
  for (let i = 0; i < (closed ? n : n + 1); i++) {
    const t = (len * i) / n;
    while (k < src.length - 1 && run + dist(src[k - 1]!, src[k]!) < t) run += dist(src[k - 1]!, src[k++]!);
    const a = src[k - 1]!;
    const b = src[k]!;
    const f = Math.min(1, Math.max(0, (t - run) / (dist(a, b) || 1)));
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

/** Geschlossenen Zug glätten (Tiefpass ohne Schrumpfen nach Taubin). */
export function smoothClosed(p: Pt[], rounds: number): Pt[] {
  let q = p.map((a) => [a[0], a[1]] as [number, number]);
  const pass = (k: number) => {
    const n = q.length;
    q = q.map((a, i) => {
      const b = q[(i + n - 1) % n]!;
      const c = q[(i + 1) % n]!;
      return [a[0] + k * ((b[0] + c[0]) / 2 - a[0]), a[1] + k * ((b[1] + c[1]) / 2 - a[1])];
    });
  };
  for (let i = 0; i < rounds; i++) {
    pass(0.5);
    pass(-0.52);
  }
  return q;
}

export function area(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]!;
    a += p[i]![0] * q[1] - q[0] * p[i]![1];
  }
  return a / 2;
}

export function inside(p: Pt[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i]!;
    const b = p[j]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Abstand zu vielen Strecken, über ein Raster beschleunigt. */
export class DistanceField {
  private seg: number[] = [];
  private cells = new Map<number, number[]>();
  constructor(
    lines: { p: Pt[]; closed: boolean }[],
    private reach: number,
    private cell = 8,
  ) {
    for (const { p, closed } of lines) {
      for (let i = 0; i < (closed ? p.length : p.length - 1); i++) {
        const a = p[i]!;
        const b = p[(i + 1) % p.length]!;
        const id = this.seg.length / 4;
        this.seg.push(a[0], a[1], b[0], b[1]);
        const x0 = Math.floor((Math.min(a[0], b[0]) - reach) / cell);
        const x1 = Math.floor((Math.max(a[0], b[0]) + reach) / cell);
        const y0 = Math.floor((Math.min(a[1], b[1]) - reach) / cell);
        const y1 = Math.floor((Math.max(a[1], b[1]) + reach) / cell);
        for (let y = y0; y <= y1; y++)
          for (let x = x0; x <= x1; x++) {
            const k = x * 4096 + y;
            const c = this.cells.get(k);
            if (c) c.push(id);
            else this.cells.set(k, [id]);
          }
      }
    }
  }
  /** Abstand zur nächsten Strecke, höchstens `reach`. */
  at(x: number, y: number): number {
    const list = this.cells.get(Math.floor(x / this.cell) * 4096 + Math.floor(y / this.cell));
    if (!list) return this.reach;
    let best = this.reach * this.reach;
    const s = this.seg;
    for (const id of list) {
      const i = id * 4;
      const ax = s[i]!;
      const ay = s[i + 1]!;
      const dx = s[i + 2]! - ax;
      const dy = s[i + 3]! - ay;
      const l = dx * dx + dy * dy;
      let t = l > 0 ? ((x - ax) * dx + (y - ay) * dy) / l : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - t * dx;
      const ey = y - ay - t * dy;
      const d = ex * ex + ey * ey;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
}

/** Monotone kubische Interpolation (Fritsch–Carlson) – keine Überschwinger im Profil. */
export function monotone(pts: Pt[]): (x: number) => number {
  const n = pts.length;
  const d: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1]![1] - pts[i]![1]) / (pts[i + 1]![0] - pts[i]![0]));
  m.push(d[0]!);
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (2 * d[i - 1]! * d[i]!) / (d[i - 1]! + d[i]!));
  m.push(d[n - 2]!);
  return (x) => {
    if (x <= pts[0]![0]) return pts[0]![1];
    if (x >= pts[n - 1]![0]) return pts[n - 1]![1];
    let i = 0;
    while (x > pts[i + 1]![0]) i++;
    const h = pts[i + 1]![0] - pts[i]![0];
    const t = (x - pts[i]![0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * pts[i]![1] + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * pts[i + 1]![1] + (t3 - t2) * h * m[i + 1]!;
  };
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
