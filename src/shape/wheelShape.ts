// Felge aus Konturen: Durchbrüche und Taschen als Linien in der Radebene, dazu ein Tiefenprofil.
//
// Die Sichtseite ist ein Höhenfeld z = −Tiefe(x, y). Fensterwände, Verrundungen und Taschen
// ergeben sich aus dem Abstand zur jeweiligen Kontur. Vernetzt wird per Delaunay auf Punkten,
// die sich an den Konturen drängen; die Normalen kommen aus der Höhenfunktion selbst, deshalb
// laufen die Glanzkanten sauber, egal wie grob das Netz ist.
//
// Radsystem: x rechts, y oben, z außen; z = 0 ist die Ebene der äußeren Hornkante.
import Delaunator from "delaunator";
import { DistanceField, area, inside, monotone, resample, smoothstep } from "./curve";
import { MeshBuilder, merge, revolve, turned, type Mesh, type ProfilePoint, type Pt } from "./mesh";
import { flangeRadius } from "./rimNorm";

/** Hornscheitel liegt so weit außerhalb der Maulweite. */
export const FLANGE_TOP = 8;

/** Vertiefung: Kontur mit Boden und Wandbreite. */
export interface Recess {
  line: Pt[];
  /** Tiefe unter der Sichtfläche, mm. */
  depth: (x: number, y: number, r: number) => number;
  /** Breite der Wand in der Draufsicht. */
  wall: number;
  /** Nut mit gerundeter Kante und steiler Wand statt weicher Mulde; geht ohne Absatz in Durchbrüche über. */
  groove?: { round: number; steep: number };
  /** Eigene Wiederholung, z. B. fünf Schrauben bei sechs Speichen (nur wenn repeat = 1). */
  repeat?: number;
}

export interface Wall {
  /** Tiefe der Wand hinter der Sichtfläche, Verrundung vorn, Steilheit (Tiefe je mm Weg). */
  depth: number;
  round: number;
  steep: number;
}

export interface Opening {
  /** Hintere Kontur, geschlossen. */
  line: Pt[];
  wall?: Wall;
}

export interface FaceSpec {
  /** Zahl der Wiederholungen; 1 = Konturen decken schon das ganze Rad ab. */
  repeat: number;
  /** Durchbrüche in einem Sektor um die y-Achse. */
  openings: Opening[];
  recesses?: Recess[];
  /** Profil der Sichtfläche: [Radius, Tiefe hinter der Hornebene]. */
  profile: Pt[];
  /** Fensterwand, wo die Öffnung nichts Eigenes angibt. */
  wall: Wall;
  /** Wölbung der Speichen quer: Höhe in mm und Auslauf in mm ab Kante. */
  crown?: { height: number; reach: number };
  /** Zusätzliche Form auf der Sichtfläche (+ = tiefer), z. B. Rücken oder Fase. */
  relief?: (x: number, y: number, r: number) => number;
  /** Außenrand der Fläche; dahinter übernimmt das Felgenbett. */
  outer: number;
  /** Innenrand (Nabenbohrung). */
  bore: number;
  /** Punktabstand in der Fläche; größer = gröber. */
  spacing?: number;
}

/** Fensterkante: 0 im Material, wächst zur Kontur hin auf `depth`. */
export function edgeDrop(d: number, w: Wall): number {
  const phi = Math.atan(w.steep);
  const ex = w.round * Math.sin(phi);
  const ez = w.round * (1 - Math.cos(phi));
  const line = (w.depth - ez) / w.steep;
  if (d <= 0) return w.depth;
  if (d < line) return w.depth - d * w.steep;
  const x = line + ex - d;
  if (x <= 0) return 0;
  return w.round - Math.sqrt(Math.max(0, w.round * w.round - x * x));
}

/** Nutwand: `d` mm innerhalb der Kontur, unten mit kleiner Hohlkehle in den Boden `depth`. */
export function grooveDrop(d: number, depth: number, g: { round: number; steep: number }): number {
  const phi = Math.atan(g.steep);
  const ex = g.round * Math.sin(phi);
  const z = d < ex ? g.round - Math.sqrt(Math.max(0, g.round * g.round - d * d)) : g.round * (1 - Math.cos(phi)) + (d - ex) * g.steep;
  const k = 3;
  const h = Math.min(1, Math.max(0, 0.5 + (depth - z) / (2 * k)));
  return Math.max(0, z * h + depth * (1 - h) - k * h * (1 - h));
}

export const edgeReach = (w: Wall) => {
  const phi = Math.atan(w.steep);
  return w.round * Math.sin(phi) + (w.depth - w.round * (1 - Math.cos(phi))) / w.steep;
};

/** Drehungen einer n-fachen Wiederholung als [cos, sin]. */
const turnsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const a = (Math.PI * 2 * i) / n;
    return [Math.cos(a), Math.sin(a)] as const;
  });

export function faceDepth(spec: FaceSpec): (x: number, y: number) => number {
  const base = monotone(spec.profile);
  // gleiche Wände teilen sich ein Abstandsfeld
  const walls = new Map<string, { w: Wall; lines: Pt[][] }>();
  for (const o of spec.openings) {
    const w = o.wall ?? spec.wall;
    const k = JSON.stringify(w);
    walls.set(k, { w, lines: [...(walls.get(k)?.lines ?? []), o.line] });
  }
  const edges = [...walls.values()].map(({ w, lines }) => ({
    w,
    crown: w === spec.wall || JSON.stringify(w) === JSON.stringify(spec.wall),
    f: new DistanceField(replicate(lines, spec.repeat).map((p) => ({ p, closed: true })), Math.max(edgeReach(w), spec.crown?.reach ?? 0) + 2),
  }));
  const rec = (spec.recesses ?? []).map((q) => {
    const c = q.line.reduce((a, p) => [a[0] + p[0] / q.line.length, a[1] + p[1] / q.line.length] as const, [0, 0] as Pt);
    return { ...q, c, turns: turnsOf(q.repeat ?? spec.repeat), reach: Math.max(...q.line.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]))), f: new DistanceField([{ p: q.line, closed: true }], q.wall + 2) };
  });
  return (x, y) => {
    const r = Math.hypot(x, y);
    let z = base(r) + (spec.relief?.(x, y, r) ?? 0);
    let cut = 0;
    for (const e of edges) {
      const d = e.f.at(x, y);
      cut += edgeDrop(d, e.w);
      if (spec.crown && e.crown) {
        const t = Math.min(1, d / spec.crown.reach);
        z += spec.crown.height * (1 - t) * (1 - t);
      }
    }
    for (const q of rec)
      for (const [c, s] of q.turns) {
        // Punkt in den Grundsektor drehen, in dem Kontur und Boden beschrieben sind
        const u = x * c - y * s;
        const v = x * s + y * c;
        if (Math.hypot(u - q.c[0], v - q.c[1]) > q.reach || !inside(q.line, u, v)) continue;
        const d = q.f.at(u, v);
        if (q.groove) cut = Math.max(cut, grooveDrop(d, q.depth(u, v, r), q.groove));
        else z += q.depth(u, v, r) * smoothstep(0, q.wall, d);
      }
    return z + cut;
  };
}

function replicate(lines: Pt[][], n: number): Pt[][] {
  if (n === 1) return lines;
  const out: Pt[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (-Math.PI * 2 * i) / n;
    const c = Math.cos(a);
    const s = Math.sin(a);
    for (const l of lines) out.push(l.map(([x, y]) => [x * c - y * s, x * s + y * c] as const));
  }
  return out;
}

/** Räumliches Raster, das zu enge Nachbarn ablehnt. */
class Sieve {
  private cells = new Map<number, [number, number, number][]>();
  constructor(private cell = 4) {}
  /** Punkte derselben Linie (tag) liegen geordnet in Zeilen und dürfen dichter stehen. */
  free(x: number, y: number, gap: number, tag = 0): boolean {
    const n = Math.ceil(gap / this.cell);
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const c = this.cells.get((cx + i) * 8192 + cy + j);
        if (c) for (const p of c) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < (tag && p[2] === tag ? 0.02 : gap * gap)) return false;
      }
    return true;
  }
  put(x: number, y: number, tag = 0) {
    const k = Math.floor(x / this.cell) * 8192 + Math.floor(y / this.cell);
    const c = this.cells.get(k);
    if (c) c.push([x, y, tag]);
    else this.cells.set(k, [[x, y, tag]]);
  }
}

/** Sichtseite vernetzen. Bei Wiederholung wird ein Sektor gebaut und gedreht. */
export function faceMesh(spec: FaceSpec): Mesh {
  const depth = faceDepth(spec);
  const half = Math.PI / spec.repeat;
  const h = spec.spacing ?? 4.2;
  const fine = Math.min(1.7, h * 0.42);
  const pts: Pt[] = [];
  /** Wo die Steigung gemessen wird – an der Kontur ein Stück im Material, sonst am Punkt selbst. */
  const probe: Pt[] = [];
  const sieve = new Sieve();
  const openings = spec.openings.map((o) => {
    const q = resample(o.line, fine, true);
    return { line: area(q) < 0 ? q.reverse() : q, wall: o.wall ?? spec.wall };
  });
  const near = replicate(openings.map((o) => o.line), spec.repeat);
  const sector = spec.repeat > 1;
  const inSector = (x: number, y: number, slack = 1e-6) => !sector || Math.abs(Math.atan2(x, y)) <= half + slack;
  const solid = (x: number, y: number) => {
    const r = Math.hypot(x, y);
    return r >= spec.bore - 1e-6 && r <= spec.outer + 1e-6 && !near.some((p) => inside(p, x, y));
  };
  const add = (x: number, y: number, gap: number, force = false, tag = 0, at: Pt = [x, y]) => {
    if (!inSector(x, y) || Math.hypot(x, y) > spec.outer + 1e-6 || (!force && !solid(x, y))) return;
    if (!sieve.free(x, y, gap, tag)) return;
    sieve.put(x, y, tag);
    pts.push([x, y]);
    probe.push(at);
  };
  const c = Math.sin(half);
  const k = Math.cos(half);
  /** Punktpaar auf beiden Sektorrändern: die Sektoren schließen fugenlos an. */
  const seam = (q: number, gap: number, force: boolean, tag = 0, off: Pt = [0, 0]) => {
    if (q < spec.bore || q > spec.outer) return;
    for (const m of [-1, 1]) {
      const x = m * q * c * (1 - 1e-9);
      const y = q * k;
      if ((force || solid(x, y)) && sieve.free(x, y, gap, tag)) {
        sieve.put(x, y, tag);
        pts.push([x, y]);
        // `off` gilt am rechten Rand; links um die Sektorbreite gedreht
        const [cw, sw] = m > 0 ? [1, 0] : [Math.cos(2 * half), Math.sin(2 * half)];
        probe.push([x + off[0] * cw - off[1] * sw, y + off[0] * sw + off[1] * cw]);
      }
    }
  };
  /** So weit im Material wird an der Kontur die Steigung gemessen. */
  const EDGE = 0.3;
  /** Parallele zur Kontur im Abstand o. Vorzeichen −1: nach innen. */
  const parallel = (p: Pt[], o: number): Pt[] =>
    p.map((q, i) => {
      const a = p[(i + p.length - 1) % p.length]!;
      const b = p[(i + 1) % p.length]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [q[0] + ((b[1] - a[1]) * o) / l, q[1] - ((b[0] - a[0]) * o) / l] as const;
    });
  // Im Bereich einer Fensterwand bestimmen deren Zeilen das Netz, nicht die einer Tasche daneben
  const zones = openings.map((o) => ({ reach: edgeReach(o.wall) + 0.4, f: new DistanceField(replicate([o.line], spec.repeat).map((p) => ({ p, closed: true })), edgeReach(o.wall) + 1) }));
  const inWall = (x: number, y: number) => zones.some((z) => z.f.at(x, y) < z.reach);
  /** late = Reihen außerhalb der Wand: erst nach allen Wänden, sonst verdrängen sie deren Punkte. */
  const rings: { p: Pt[]; gap: number; exact: boolean; recess?: boolean; late?: boolean; tag: number }[] = [];
  let tag = 0;
  for (const o of openings) {
    const reach = edgeReach(o.wall);
    const line = reach - o.wall.round * Math.sin(Math.atan(o.wall.steep));
    // Zeilen quer zur Wand nie enger als nötig – sonst verzahnt die Triangulierung
    const n = Math.max(1, Math.min(5, Math.round((reach - line) / 0.55)));
    const list = [0, ...(line > 1.4 ? [line * 0.5] : []), ...Array.from({ length: n + 1 }, (_, i) => line + ((reach - line) * i) / n), reach + 1.1, reach + 2.8, reach + 5.2];
    for (const q of replicate([o.line], spec.repeat)) {
      tag++;
      for (const d of list) rings.push({ p: parallel(q, d), gap: fine * 0.6, exact: d === 0, late: d > reach + 0.1, tag });
    }
  }
  for (const q of spec.recesses ?? []) {
    // dichter dort, wo die Wand ansetzt und ausläuft: da kippt die Normale am schnellsten
    const n0 = resample(q.line, fine * 0.8, true);
    const l = area(n0) < 0 ? n0.reverse() : n0;
    const ex = q.groove ? q.groove.round * Math.sin(Math.atan(q.groove.steep)) : 0;
    const steps = q.groove
      ? [0.5, 0.02, -ex * 0.25, -ex * 0.5, -ex * 0.75, -ex, -(ex + q.wall) / 2, -q.wall]
      : [0.5, 0.03 * q.wall, ...[-0.1, -0.22, -0.4, -0.6, -0.78, -0.9, -1].map((t) => t * q.wall)];
    const list = steps.concat(1.7, -q.wall - 0.6, -q.wall - 1.9);
    for (const p of replicate([l], q.repeat ?? spec.repeat)) {
      tag++;
      for (const d of list) rings.push({ p: parallel(p, d), gap: fine * 0.55, exact: false, recess: true, late: d > 0.6 || d < -q.wall - 0.1, tag });
    }
  }
  rings.sort((a, b) => Number(!!a.late) - Number(!!b.late));
  if (sector) {
    // Erst die Schnittpunkte aller Linien mit dem Sektorrand, dann auffüllen
    for (const { p, gap, exact, tag: g } of rings)
      for (let i = 0; i < p.length; i++) {
        const a = p[i]!;
        const b = p[(i + 1) % p.length]!;
        const sa = a[0] * k - a[1] * c;
        const sb = b[0] * k - b[1] * c;
        if (sa * sb > 0 || sa === sb) continue;
        const f = sa / (sa - sb);
        const x = a[0] + (b[0] - a[0]) * f;
        const y = a[1] + (b[1] - a[1]) * f;
        if (y * k + x * c <= 0) continue;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        seam(Math.hypot(x, y), gap * 0.7, exact, g, exact ? [((b[1] - a[1]) * EDGE) / l, (-(b[0] - a[0]) * EDGE) / l] : undefined);
      }
    for (let q = spec.bore; q < spec.outer; q += h * 0.5) seam(q, 1.1, false);
    seam(spec.bore, 0.2, false);
    seam(spec.outer, 0.2, false);
  }
  // Schnitt der Linien mit dem Außenrand: dort endet die Speiche, nicht am nächsten Konturpunkt
  for (const { p, gap, exact, tag: g } of rings)
    for (let i = 0; i < p.length; i++) {
      const [a, b] = [p[i]!, p[(i + 1) % p.length]!];
      const q = onCircle(a, b, spec.outer);
      if (!q) continue;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      add(q[0], q[1], gap * 0.7, exact, g, exact ? [(q[0] + ((b[1] - a[1]) * EDGE) / l) * 0.998, (q[1] - ((b[0] - a[0]) * EDGE) / l) * 0.998] : q);
    }
  for (const { p, exact, tag: g } of rings) {
    if (!exact) continue;
    const inner = parallel(p, EDGE);
    p.forEach((q, i) => add(q[0], q[1], fine * 0.4, true, g, inner[i]!));
  }
  for (const { p, gap, exact, recess, tag: g } of rings) if (!exact) for (const q of p) if (!recess || !inWall(q[0], q[1])) add(q[0], q[1], gap, false, g);
  // Ränder
  for (const [r, g] of [
    [spec.outer, 2.4],
    [spec.outer - 0.7, 2.4],
    [spec.outer - 1.5, 2.4],
    [spec.outer - 2.6, 2.4],
    [spec.bore, 2],
  ] as const) {
    const n = Math.round((Math.PI * 2 * r) / g / spec.repeat) * spec.repeat;
    for (let i = 0; i < n; i++) add(r * Math.sin((Math.PI * 2 * i) / n), r * Math.cos((Math.PI * 2 * i) / n), 0.8);
  }
  // Fläche: Dreiecksgitter
  const R = spec.outer;
  for (let j = -Math.ceil(R / (h * 0.866)); j <= Math.ceil(R / (h * 0.866)); j++)
    for (let i = -Math.ceil(R / h); i <= Math.ceil(R / h); i++) add((i + (j & 1) / 2) * h, j * h * 0.866, h * 0.55);

  const flat = new Float64Array(pts.length * 2);
  pts.forEach((p, i) => flat.set(p, i * 2));
  const del = new Delaunator(flat);
  const b = new MeshBuilder();
  const e = 0.12;
  const grad = new Float64Array(pts.length * 3);
  pts.forEach(([x, y], i) => {
    const z = depth(x, y);
    // zur Mitte des Materials hin ableiten – jenseits der Kontur ist die Funktion abgeschnitten
    const gx = slope(depth, ...probe[i]!, e, 0);
    const gy = slope(depth, ...probe[i]!, 0, e);
    grad.set([gx, gy, z], i * 3);
    b.vertex(x, y, -z, gx, gy, 1, x, y);
  });
  const tri = del.triangles;
  const keep = new Uint8Array(tri.length / 3);
  for (let t = 0; t < keep.length; t++) {
    const [p, q, r] = [pts[tri[t * 3]!]!, pts[tri[t * 3 + 1]!]!, pts[tri[t * 3 + 2]!]!];
    keep[t] = solid((p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3) ? 1 : 0;
  }
  flipToShape(tri, del.halfedges, pts, grad, keep);
  for (let t = 0; t < tri.length; t += 3) {
    if (!keep[t / 3]) continue;
    const [i, j, m] = [tri[t]!, tri[t + 1]!, tri[t + 2]!];
    const [p, q, r] = [pts[i]!, pts[j]!, pts[m]!];
    const cw = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (Math.abs(cw) < 1e-7) continue;
    if (cw > 0) b.tri(i, j, m);
    else b.tri(i, m, j);
  }
  // Rückwand der Fenster: gerade nach hinten, damit keine Haut ohne Dicke zu sehen ist
  for (const p of near) {
    const n = p.length;
    for (let i = 0; i < n; i++) {
      let u = p[i]!;
      let v = p[(i + 1) % n]!;
      const m: Pt = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
      const [ru, rv] = [Math.hypot(u[0], u[1]), Math.hypot(v[0], v[1])];
      if (!inSector(m[0], m[1]) || Math.min(ru, rv) >= spec.outer || Math.hypot(m[0], m[1]) < spec.bore) continue;
      const rim = onCircle(u, v, spec.outer);
      if (rim && ru > rv) u = rim;
      else if (rim) v = rim;
      const w = p[(i + n - 1) % n]!;
      const x = p[(i + 2) % n]!;
      const at = (q: Pt, a: Pt, b2: Pt) => {
        const z = -depth(q[0], q[1]);
        const nx = -(b2[1] - a[1]);
        const ny = b2[0] - a[0];
        // oben mit der Neigung der Wand beginnen: kein Knick zwischen Wand und Rückwand
        b.vertex(q[0], q[1], z, nx, ny, 0.2 * Math.hypot(nx, ny), q[0], q[1]);
        return b.vertex(q[0], q[1], z - 7, nx, ny, 0, q[0], q[1]) - 1;
      };
      const i0 = at(u, w, v);
      const i1 = at(v, u, x);
      b.quad(i0, i1, i1 + 1, i0 + 1);
    }
  }
  const one = b.build();
  if (!sector) return one;
  return merge(Array.from({ length: spec.repeat }, (_, i) => turned(one, (-Math.PI * 2 * i) / spec.repeat)));
}

/**
 * Kanten umklappen, bis das Netz der Form folgt: Von den zwei Diagonalen eines Vierecks bleibt
 * die, deren Sehne die Fläche besser trifft (geschätzt aus den Steigungen an den Enden).
 */
function flipToShape(tri: Uint32Array, half: Int32Array, pts: Pt[], g: Float64Array, keep: Uint8Array) {
  const cost = (i: number, j: number) => {
    const dx = pts[j]![0] - pts[i]![0];
    const dy = pts[j]![1] - pts[i]![1];
    const dz = g[j * 3 + 2]! - g[i * 3 + 2]!;
    const sag = Math.abs((g[j * 3]! - g[i * 3]!) * dx + (g[j * 3 + 1]! - g[i * 3 + 1]!) * dy) / 8;
    // Sprung gegen die mittlere Steigung: verrät Sehnen, die eine ganze Wand überspringen
    const miss = Math.abs(dz - ((g[j * 3]! + g[i * 3]!) * dx + (g[j * 3 + 1]! + g[i * 3 + 1]!) * dy) / 2) / 4;
    return sag + miss + 0.012 * (dx * dx + dy * dy + dz * dz);
  };
  const side = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const link = (a: number, b: number) => {
    half[a] = b;
    if (b >= 0) half[b] = a;
  };
  for (let pass = 0; pass < 10; pass++) {
    let n = 0;
    for (let a = 0; a < tri.length; a++) {
      const b = half[a]!;
      if (b < a) continue;
      const a0 = a - (a % 3);
      const b0 = b - (b % 3);
      if (!keep[a0 / 3] || !keep[b0 / 3]) continue;
      const ar = a0 + ((a + 2) % 3);
      const al = a0 + ((a + 1) % 3);
      const bl = b0 + ((b + 2) % 3);
      const [p0, pr, pl, p1] = [tri[ar]!, tri[a]!, tri[al]!, tri[bl]!];
      // nur konvexe Vierecke
      const s0 = side(pts[p0]!, pts[p1]!, pts[pr]!);
      const s1 = side(pts[p0]!, pts[p1]!, pts[pl]!);
      if (s0 * s1 >= -1e-6) continue;
      if (cost(p0, p1) >= cost(pr, pl) - 1e-4) continue;
      tri[a] = p1;
      tri[b] = p0;
      const hbl = half[bl]!;
      link(a, hbl);
      link(b, half[ar]!);
      link(ar, bl);
      n++;
    }
    if (!n) break;
  }
}

/** Schnittpunkt einer Strecke mit dem Kreis um den Ursprung, falls sie ihn einmal kreuzt. */
function onCircle(a: Pt, b: Pt, r: number): Pt | null {
  const f = (p: Pt) => p[0] * p[0] + p[1] * p[1] - r * r;
  if (f(a) > 0 === f(b) > 0) return null;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const A = dx * dx + dy * dy;
  const B = a[0] * dx + a[1] * dy;
  const w = Math.sqrt(Math.max(0, B * B - A * f(a)));
  const t = f(a) > 0 ? (-B - w) / A : (-B + w) / A;
  return [a[0] + dx * t, a[1] + dy * t];
}

function slope(f: (x: number, y: number) => number, x: number, y: number, ex: number, ey: number): number {
  const c = f(x, y);
  const p = f(x + ex, y + ey) - c;
  const m = c - f(x - ex, y - ey);
  const e = ex + ey;
  // einseitig, wo eine Seite über die Kontur hinausreicht (dort ist die Tiefe konstant)
  if (p === 0 && m !== 0) return m / e;
  if (m === 0 && p !== 0) return p / e;
  return (p + m) / (2 * e);
}

// ------------------------------------------------------------------ Felgenbett

export interface RimSpec {
  inch: number;
  J: number;
  /** Übergang Lippe → Bett. `step`: Absatz hinter der Lippe, `flush`: Speichen laufen bis zur Lippe. */
  lip: "step" | "flush" | "deep";
  /** Nur `deep`: Tiefe der Lippe bis zum Stern, mm. */
  lipDepth?: number;
}

/**
 * Stufenlippe: gerolltes Horn, dahinter die Hohlkehle bis unter die Wulstauflage und von dort
 * fast zylindrisch nach hinten zum Stern in Tiefe d. Der Wulst sitzt 17,3 mm unter der Hornkante,
 * deshalb läuft die sichtbare Wand rund 23 mm darunter.
 */
function deepLip(d: number): [number, number][] {
  const D = Math.max(16, d);
  const wall = Math.max(0, D - 16);
  return [
    [0, 0.4], [-0.3, -1.2], [-1.2, -2.6], [-2.8, -3.2], [-4.8, -2.9], [-7.4, -1.7], [-10.6, 0.2], [-14, 2.6], [-17.2, 5.6], [-19.8, 9.2], [-21.4, 13],
    ...(wall > 4 ? ([[-22.2 - wall * 0.012, 13 + wall * 0.5], [-22.7 - wall * 0.03, 13 + wall]] as [number, number][]) : []),
    [-24 - wall * 0.03, D - 1.2], [-27 - wall * 0.03, D + 0.6], [-31, D + 2.2], [-35, D + 6], [-38, D + 14], [-40, D + 24],
  ];
}

/** Halbschnitt des Betts, Sichtseite, vom Hornscheitel nach innen. Radius relativ zur Hornkante. */
export function rimProfile(s: RimSpec): ProfilePoint[] {
  const R = flangeRadius(s.inch);
  const w = s.J * 25.4 + 2 * FLANGE_TOP;
  const lip: Record<RimSpec["lip"], [number, number, boolean?][]> = {
    // Styling 68: Ring, der nach innen stetig steiler wird, dann ein Absatz. Aus dem Nahfoto über
    // den ganzen Umfang: Innenkante r = 213,8 bei 6,6 mm Tiefe (Parallaxe); die Neigung aus dem
    // Helligkeitsverlauf führt unabhängig davon auf dieselbe Stelle. Dahinter eine tiefe Kehle, das
    // Bett ab 32 mm sauber (r = 205), sein Ende bei 54 mm (r = 193,5), dann Rille und Grat (r = 185).
    step: [
      [0, 0.4], [-0.25, -0.8], [-0.9, -1.8], [-1.9, -2.35], [-3.2, -2.45], [-5, -2.18], [-7.6, -1.43], [-9.6, -0.77], [-11.6, 0.02], [-13.6, 0.92],
      [-15.6, 1.93], [-17.6, 3.09], [-19.6, 4.46], [-21, 5.7], [-21.8, 7], [-22.15, 9], [-22.3, 13], [-22.5, 18.4], [-23.4, 23], [-25.4, 26.8], [-28, 29.6], [-30.8, 32.4],
      [-34.2, 37.8], [-38.2, 45.8], [-41.7, 53.6], [-42.6, 56.4], [-44.6, 59], [-47.4, 59.4], [-48.9, 57.8], [-50.6, 57.2], [-52.2, 57.7], [-52.9, 60], [-51.6, 66], [-47, 75], [-42, 84],
    ],
    flush: [
      [0, 0.4], [-0.3, -1.2], [-1.2, -2.6], [-2.6, -3.3], [-4.6, -3.4], [-7, -2.7], [-9, -1.2], [-11, 2], [-12.6, 6.5],
      [-14, 13], [-16, 21], [-19, 30], [-23, 38], [-27, 45],
    ],
    deep: deepLip(s.lipDepth ?? 30),
  };
  const tail: [number, number][] = [
    [-34.5, 58], [-38.6, 66], [-40.6, 76], [-41, 88], [-40, 102], [-36.4, 114], [-31.4, 124], [-28, 134], [-26, w - 34], [-25, w - 16], [-22, w - 8], [-17.4, w - 1], [-8, w + 3], [0, w],
  ];
  const l = lip[s.lip];
  const last = l[l.length - 1]!;
  return [...l, ...tail.filter((p) => p[1] > last[1] + 4)].map(([dr, z]) => ({ r: R + dr, z: -z }));
}

/** Glättet das Profil über Stützpunkte (Catmull-Rom, zentripetal), damit Reflexe nicht knicken. */
function refine(p: ProfilePoint[], sub: number): ProfilePoint[] {
  const out: ProfilePoint[] = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)]!;
    const b = p[i]!;
    const c = p[i + 1]!;
    const d = p[Math.min(p.length - 1, i + 2)]!;
    const tj = (u: ProfilePoint, v: ProfilePoint) => Math.max(1e-3, Math.sqrt(Math.hypot(u.r - v.r, u.z - v.z)));
    const [t1, t2, t3] = [tj(a, b), tj(b, c), tj(c, d)];
    const m = (k: "r" | "z"): [number, number] => {
      const m1 = i === 0 ? c[k] - b[k] : t2 * ((b[k] - a[k]) / t1 - (c[k] - a[k]) / (t1 + t2) + (c[k] - b[k]) / t2);
      const m2 = i === p.length - 2 ? c[k] - b[k] : t2 * ((c[k] - b[k]) / t2 - (d[k] - b[k]) / (t2 + t3) + (d[k] - c[k]) / t3);
      return [m1, m2];
    };
    const [r1, r2] = m("r");
    const [z1, z2] = m("z");
    for (let j = 0; j < sub; j++) {
      const t = j / sub;
      const h = [2 * t ** 3 - 3 * t * t + 1, t ** 3 - 2 * t * t + t, -2 * t ** 3 + 3 * t * t, t ** 3 - t * t] as const;
      out.push({ r: h[0] * b.r + h[1] * r1 + h[2] * c.r + h[3] * r2, z: h[0] * b.z + h[1] * z1 + h[2] * c.z + h[3] * z2 });
    }
  }
  out.push(p[p.length - 1]!);
  return out;
}

export interface RimMeshes {
  /** Lippe bis zum Absatz – kann eine eigene Oberfläche haben (poliert). */
  lip: Mesh;
  barrel: Mesh;
  /** Reifenseite des Horns, sichtbar als schmaler Rand neben dem Reifen. */
  back: Mesh;
}

export function rimMeshes(s: RimSpec, segments = 180): RimMeshes {
  const prof = refine(rimProfile(s), 4);
  const R = flangeRadius(s.inch);
  const cut = prof.findIndex((p) => p.r < R - (s.lip === "deep" ? 25.5 : s.lip === "flush" ? 11 : 22.05));
  const behind: ProfilePoint[] = [
    { r: R - 17, z: -FLANGE_TOP - 0.5 },
    { r: R - 9, z: -FLANGE_TOP },
    { r: R - 4, z: -FLANGE_TOP + 1.8 },
    { r: R - 1.2, z: -FLANGE_TOP + 4.6 },
    { r: R, z: -0.4 },
  ];
  return { lip: revolve(prof.slice(0, cut + 1), segments), barrel: revolve(prof.slice(cut), segments), back: revolve(refine(behind, 3), segments) };
}

/**
 * Stern dort kappen, wo seine Speichen durch das Felgenbett in die Luftkammer ragen würden. Von außen
 * liegt das ohnehin hinter dem Bett, im Schnitt durch das Rad sähe man es.
 */
export function tuckIn(face: Mesh, s: RimSpec, slack = 2.5): Mesh {
  const DEPTH = 100;
  const top = new Float32Array(DEPTH + 1);
  const p = refine(rimProfile(s), 4);
  for (const q of p) for (let i = Math.max(0, Math.floor(-q.z) - 1); i <= Math.min(DEPTH, Math.ceil(-q.z) + 1); i++) top[i] = Math.max(top[i]!, q.r);
  const pos = face.pos.slice();
  for (let k = 0; k < pos.length; k += 3) {
    const r = Math.hypot(pos[k]!, pos[k + 1]!);
    const limit = top[Math.min(DEPTH, Math.max(0, Math.round(-pos[k + 2]!)))]! + slack;
    if (limit > slack && r > limit) {
      pos[k]! *= limit / r;
      pos[k + 1]! *= limit / r;
    }
  }
  return { ...face, pos };
}

// ------------------------------------------------------------------ Kleinteile

/** Radschraube SW17 mit Kegel, Kopf nach außen. Ursprung am Sitz. */
export function boltMesh(): Mesh {
  const b = new MeshBuilder();
  const R = 17 / 2 / Math.cos(Math.PI / 6);
  const hgt = 13;
  for (let i = 0; i < 6; i++) {
    const a0 = (Math.PI / 3) * i;
    const a1 = a0 + Math.PI / 3;
    const am = (a0 + a1) / 2;
    const p = (a: number, r: number, z: number, nx: number, ny: number, nz: number) => b.vertex(r * Math.cos(a), r * Math.sin(a), z, nx, ny, nz);
    const n: Pt = [Math.cos(am), Math.sin(am)];
    b.quad(p(a0, R, 0, n[0], n[1], 0), p(a1, R, 0, n[0], n[1], 0), p(a1, R, hgt - 1, n[0], n[1], 0), p(a0, R, hgt - 1, n[0], n[1], 0));
    b.quad(p(a0, R, hgt - 1, n[0], n[1], 1), p(a1, R, hgt - 1, n[0], n[1], 1), p(a1, R - 1.4, hgt, n[0] * 0.4, n[1] * 0.4, 1), p(a0, R - 1.4, hgt, n[0] * 0.4, n[1] * 0.4, 1));
    b.tri(p(a0, R - 1.4, hgt, 0, 0, 1), p(a1, R - 1.4, hgt, 0, 0, 1), p(0, 0, hgt, 0, 0, 1));
  }
  b.add(revolve([{ r: 6, z: -2 }, { r: 12.4, z: 1.5 }, { r: 12.4, z: 3 }, { r: 9, z: 3.2 }], 28));
  return b.build();
}

/** Kleine Vielzahnschraube der Felgenverschraubung, Ursprung auf der Fläche. */
export function studMesh(): Mesh {
  return revolve(refine([{ r: 4.6, z: -1 }, { r: 4.6, z: 0.6 }, { r: 3.6, z: 1 }, { r: 3.4, z: 4.2 }, { r: 2.9, z: 5 }, { r: 1.7, z: 5 }, { r: 1.5, z: 3.4 }, { r: 0.01, z: 3.2 }], 1), 12);
}

/** Gummiventil: Fuß in der Bohrung, Schaft, Kappe. Ursprung am Sitz, z zeigt aus der Felge heraus. */
export function valveMesh(): Mesh {
  return revolve(
    refine(
      [
        { r: 8.6, z: -1 }, { r: 8.4, z: 1.6 }, { r: 6.4, z: 3 }, { r: 4.9, z: 6 }, { r: 4.5, z: 14 }, { r: 4.4, z: 17 }, { r: 5, z: 17.6 },
        { r: 5, z: 25 }, { r: 4.2, z: 26.6 }, { r: 0.01, z: 27 },
      ],
      2,
    ),
    20,
  );
}

/** Nabendeckel Ø 68: gewölbte Scheibe mit Ring. Texturkoordinaten = Lage in mm. */
export function capMesh(radius = 34): { disc: Mesh; ring: Mesh } {
  const dome = (r: number) => 1.7 * (1 - (r / radius) ** 2);
  const prof: ProfilePoint[] = [];
  for (let i = 0; i <= 12; i++) {
    const r = ((radius - 1.6) * (12 - i)) / 12;
    prof.push({ r, z: dome(r) });
  }
  const disc = revolve(prof, 56);
  for (let i = 0; i < disc.uv.length / 2; i++) disc.uv.set([disc.pos[i * 3]!, disc.pos[i * 3 + 1]!], i * 2);
  const ring = revolve(
    [
      { r: radius + 0.4, z: -3 },
      { r: radius + 0.3, z: 0.3 },
      { r: radius - 0.3, z: 0.95 },
      { r: radius - 1.1, z: 1 },
      { r: radius - 1.7, z: 0.4 },
    ],
    72,
  );
  return { disc, ring };
}

/** Bremsscheibe hinter der Felge: Topf, Reibring, Belüftungsspalt. Ursprung = Radanlagefläche. */
export function discMesh(radius: number): { iron: Mesh; swept: Mesh } {
  const iron = revolve(
    [
      { r: 74, z: -38 },
      { r: 74, z: -4 },
      { r: 71, z: 0 },
      { r: 34, z: 0 },
    ],
    72,
  );
  const edge = revolve(
    [
      { r: radius, z: -62 },
      { r: radius, z: -40.5 },
      { r: radius - 1.5, z: -39 },
      { r: radius - 5, z: -39 },
    ],
    96,
  );
  const swept = revolve(
    [
      { r: radius - 5, z: -39.4 },
      { r: 84, z: -39.4 },
      { r: 83, z: -39 },
      { r: 74, z: -39 },
    ],
    96,
  );
  return { iron: merge([iron, edge]), swept };
}
