// Felgendesigns als Flächenfunktion: + im Material, − im Fenster, Wert ≈ Abstand in mm.
// Speichen, Nabe und Außenring verschmelzen weich – die Verrundungen in den Ecken ergeben
// sich dabei wie bei einem Gussrad. Die Fensterkonturen liest Marching Squares heraus.
import { area, resample, smoothClosed } from "./curve";
import type { Pt } from "./mesh";

export type Field = (x: number, y: number) => number;

/** Weiches Maximum: k ≈ Verrundungsradius in mm. */
export const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

export const blend = (k: number, ...f: Field[]): Field => (x, y) => f.reduce((v, g, i) => (i ? smax(v, g(x, y), k) : g(x, y)), 0);
export const cut = (f: Field, ...g: Field[]): Field => (x, y) => g.reduce((v, q) => Math.min(v, -q(x, y)), f(x, y));

export const disc = (r: number, cx = 0, cy = 0): Field => (x, y) => r - Math.hypot(x - cx, y - cy);
/** Material außerhalb von r. */
export const ring = (r: number): Field => (x, y) => Math.hypot(x, y) - r;

/** Speiche entlang einer Linie; Halbbreite je Stützpunkt. */
export function spoke(line: [x: number, y: number, half: number][]): Field {
  return (x, y) => {
    let best = -1e9;
    for (let i = 0; i < line.length - 1; i++) {
      const [ax, ay, aw] = line[i]!;
      const [bx, by, bw] = line[i + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const d = aw + (bw - aw) * t - Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d > best) best = d;
    }
    return best;
  };
}

/** Kurve durch Stützpunkte (Catmull-Rom), fein genug für `spoke`. */
export function bent(p: [number, number, number][], n = 6): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [p[Math.max(0, i - 1)]!, p[i]!, p[i + 1]!, p[Math.min(p.length - 1, i + 2)]!];
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const f = (k: 0 | 1 | 2) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
      out.push([f(0), f(1), f(2)]);
    }
  }
  out.push(p[p.length - 1]!);
  return out;
}

export const mirrored = (f: Field): Field => (x, y) => Math.max(f(x, y), f(-x, y));

/** n-fach um die Achse; die Nachbarn werden mit ausgewertet, damit Übergänge weich bleiben. */
export function around(f: Field, n: number, k: number): Field {
  const step = (Math.PI * 2) / n;
  const rot = Array.from({ length: n }, (_, i) => [Math.cos(i * step), Math.sin(i * step)] as const);
  return (x, y) => {
    const near = Math.round(Math.atan2(x, y) / step);
    let v = -1e9;
    for (let j = -2; j <= 2; j++) {
      const [c, s] = rot[(((near + j) % n) + n) % n]!;
      const g = f(x * c - y * s, x * s + y * c);
      v = v < -1e8 ? g : smax(v, g, k);
    }
    return v;
  };
}

/** Fensterkonturen eines Sektors (repeat-fach wiederholt), geschlossen und geglättet. */
export function windows(f: Field, repeat: number, outer: number, step = 1.6): Pt[][] {
  const half = Math.PI / repeat;
  const n = Math.ceil((outer + 6) / step);
  const N = 2 * n + 1;
  const val = new Float32Array(N * N);
  const reach = repeat === 1 ? Math.PI : Math.min(Math.PI, half * 2.05);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = (i - n) * step;
      const y = (j - n) * step;
      const r = Math.hypot(x, y);
      // außerhalb des Suchbereichs gilt Material: so bleiben alle Linien geschlossen
      val[j * N + i] = r > outer + 4 || r < 12 || Math.abs(Math.atan2(x, y)) > reach + 0.02 ? 5 : f(x, y);
    }
  // Kantenpunkte verketten
  const next = new Map<number, number>();
  const at = new Map<number, Pt>();
  const node = (i: number, j: number, horizontal: boolean) => {
    const id = (j * N + i) * 2 + (horizontal ? 0 : 1);
    if (!at.has(id)) {
      const a = val[j * N + i]!;
      const b = horizontal ? val[j * N + i + 1]! : val[(j + 1) * N + i]!;
      const t = a / (a - b);
      at.set(id, [(i - n + (horizontal ? t : 0)) * step, (j - n + (horizontal ? 0 : t)) * step]);
    }
    return id;
  };
  for (let j = 0; j < N - 1; j++)
    for (let i = 0; i < N - 1; i++) {
      const [a, b, c, d] = [val[j * N + i]! < 0, val[j * N + i + 1]! < 0, val[(j + 1) * N + i + 1]! < 0, val[(j + 1) * N + i]! < 0];
      const code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const S = () => node(i, j, true);
      const E = () => node(i + 1, j, false);
      const T = () => node(i, j + 1, true);
      const W = () => node(i, j, false);
      // Laufrichtung: Fenster links
      const seg = (p: number, q: number) => next.set(p, q);
      if (code === 1) seg(S(), W());
      else if (code === 2) seg(E(), S());
      else if (code === 3) seg(E(), W());
      else if (code === 4) seg(T(), E());
      else if (code === 5) (seg(S(), W()), seg(T(), E()));
      else if (code === 6) seg(T(), S());
      else if (code === 7) seg(T(), W());
      else if (code === 8) seg(W(), T());
      else if (code === 9) seg(S(), T());
      else if (code === 10) (seg(E(), S()), seg(W(), T()));
      else if (code === 11) seg(E(), T());
      else if (code === 12) seg(W(), E());
      else if (code === 13) seg(S(), E());
      else if (code === 14) seg(W(), S());
    }
  const out: Pt[][] = [];
  while (next.size) {
    const start = next.keys().next().value!;
    const loop: Pt[] = [];
    let k = start;
    while (next.has(k)) {
      loop.push(at.get(k)!);
      const m = next.get(k)!;
      next.delete(k);
      k = m;
    }
    if (loop.length < 8 || k !== start) continue;
    const A = Math.abs(area(loop));
    if (A < 30) continue;
    // Flächenschwerpunkt: die Punkte selbst liegen je nach Richtung verschieden dicht
    let cx = 0;
    let cy = 0;
    loop.forEach((p, i) => {
      const q = loop[(i + 1) % loop.length]!;
      const c = p[0] * q[1] - q[0] * p[1];
      cx += (p[0] + q[0]) * c;
      cy += (p[1] + q[1]) * c;
    });
    const sign = Math.sign(area(loop));
    cx *= sign;
    cy *= sign;
    const w = Math.atan2(cx, cy);
    // jedes Fenster nur einmal: Mitte im Sektor, der rechte Rand gehört dazu
    if (repeat > 1 && (w <= -half + 0.004 || w > half + 0.004)) continue;
    out.push(smoothClosed(resample(loop, 1.5, true), 2));
  }
  return out;
}
