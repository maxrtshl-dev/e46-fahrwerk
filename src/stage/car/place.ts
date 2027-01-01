// Orte für die drehbare Bühne. Ein Ort ist eine Umgebung als Funktion der Richtung plus ein Boden.
// Aus derselben Funktion entstehen Lichtproben, gefilterte Spiegelung, scharfe Spiegelung im Klarlack
// und der sichtbare Hintergrund – darum passen Glanz, Schatten und Bild zusammen.
import * as THREE from "three";
import type { EnvFn, Rgb } from "../env";
import { bindScenery, sceneryUniforms, type Scenery } from "./scenery";

export type PlaceId = "draussen" | "studio";

export interface Place {
  id: PlaceId;
  label: string;
  /** Strahldichte aus einer Richtung über dem Horizont, gesehen von der Fahrzeugmitte. */
  env: EnvFn;
  /** Strahldichte unter dem Horizont; fehlt sie, gilt Boden mit Rand. */
  below?: EnvFn;
  /** Deckung dunkler Dinge vor dem Himmel (kahle Bäume), je Bildpunkt der oberen Kartenhälfte. */
  before?: () => Float32Array;
  /**
   * Spiegelungen wandern mit dem Standort über den Wagen. Halle: Höhe der Lichtdecke in mm.
   * Draußen negativ: Abstand der Bäume, die sich in Scheiben und Türen spiegeln.
   */
  ceiling: number;
  /** Rückstrahlgrad des Bodens. */
  albedo: Rgb;
  /** Gemessene Strahldichte des freien Bodens ohne Glanz; daraus folgt dann der Rückstrahlgrad. */
  floor?: Rgb;
  /** Was der Glanz im Mittel dazugibt, als Rückstrahlgrad. */
  shine?: number;
  /** Farbe am fernen Rand des Bodens. */
  rim: Rgb;
  /** So weit reicht der Platz um den Wagen, mm; dahinter beginnt der Rand. */
  reach: number;
  ground: {
    /** 1 = Asphalt mit Körnung, 0 = glatter Hallenboden. */
    grain: number;
    /** Anteil der glatten Oberfläche: feuchter Film auf dem Asphalt, Versiegelung in der Halle. */
    film: number;
    /** Rauheit dieses Films. */
    rough: number;
  };
  /** Verlauf hinter dem Wagen statt der Umgebung selbst: unten, oben. */
  backdrop?: [Rgb, Rgb];
  /** Unschärfe des Hintergrunds, rad. */
  bokeh: number;
  exposure: number;
}

/** Kantenlängen der Umgebungskarte. */
const W = 1024;
const H = 512;

const sst = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const hash = (x: number, y: number): number => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Weiches Rauschen 0…1; wrap: Periode in x, damit sich der Horizont ohne Naht schließt. */
export function noise(x: number, y: number, wrap = 0): number {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - i, y - j];
  const w = (k: number) => (wrap ? ((k % wrap) + wrap) % wrap : k);
  const [u, v] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
  const [a, b, c, d] = [hash(w(i), j), hash(w(i + 1), j), hash(w(i), j + 1), hash(w(i + 1), j + 1)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, y: number, n: number): number => {
  let [s, a, t] = [0, 0.5, 0];
  for (let k = 0; k < n; k++) {
    s += a * noise(x, y);
    t += a;
    a *= 0.5;
    [x, y] = [x * 1.6 + y * 1.2 + 17.3, y * 1.6 - x * 1.2 + 5.1];
  }
  return s / t;
};

/** Richtung, aus der es durch die Wolken am hellsten kommt. */
const SUN = new THREE.Vector3(0.44, -0.62, 0.65).normalize();

/** Ein Baum im Hang: Farbe nach Art, Krone nach oben schmaler. Liefert null, wenn der Blick vorbeigeht. */
function tree(u: number, el: number, row: number, foot: number, tall: number, count: number): Rgb | null {
  const cell = Math.floor(u * count);
  let best: Rgb | null = null;
  let front = -1;
  // Nachbarn ragen in die Zelle hinein
  for (let k = cell - 1; k <= cell + 1; k++) {
    const id = ((k % count) + count) % count;
    const [r1, r2, r3, r4] = [hash(id, row * 7 + 1), hash(id, row * 7 + 2), hash(id, row * 7 + 3), hash(id, row * 7 + 4)];
    const h = tall * (0.62 + 0.6 * r2);
    const y = (el - foot + 0.012 * r3) / h;
    if (y < -0.2 || y > 1) continue;
    const kind = noise((id / count) * 26, row * 0.55 + 20, 26) * 0.6 + r4 * 0.4;
    const conifer = kind < 0.47 || kind > 0.62;
    const wide = conifer ? 0.62 * Math.pow(1 - Math.max(y, 0), 0.8) + 0.05 : 0.7 * Math.sqrt(Math.max(0, 1 - y * y));
    const x = u * count - k - 0.5 - 0.7 * (r1 - 0.5);
    if (Math.abs(x) > wide * (0.8 + 0.4 * noise(x * 6 + id, y * 9))) continue;
    if (r3 <= front) continue;
    front = r3;
    const lit = (0.45 + 0.55 * Math.max(0, y)) * (0.75 + 0.5 * noise(x * 7 + id * 3, y * 11));
    // Fichte, Lärche im Herbst, kahle Buche
    const c: Rgb = kind > 0.62 ? [0.2, 0.105, 0.034] : conifer ? [0.02, 0.026, 0.02] : [0.062, 0.05, 0.045];
    best = [c[0] * lit, c[1] * lit, c[2] * lit];
  }
  return best;
}

/** Bedeckter Herbsttag: Wolkendecke über einem Waldhang. */
export const overcastHill: EnvFn = (x, y, z) => {
  const az = Math.atan2(y, x) / (2 * Math.PI) + 0.5; // 0…1 rundum
  const el = Math.asin(Math.min(1, Math.max(0, z)));
  const rise = 0.5 + 0.5 * Math.cos((az - 0.9) * 2 * Math.PI);
  if (el < 0.05 + 0.2 * rise) {
    const rows = 4 + Math.round(9 * rise);
    for (let r = 0; r < rows; r++) {
      const foot = 0.002 + r * 0.0125 + 0.008 * (noise(az * 14 + r, r * 3.1, 14) - 0.5);
      const c = tree(az, el, r, foot, 0.052 - 0.0016 * r, 230 + 34 * r);
      if (c) return mix(c, [0.17, 0.185, 0.205], 0.03 + 0.03 * r);
    }
    if (el < 0.006) return [0.03, 0.031, 0.018];
  }
  // Wolken auf einer Ebene über dem Platz
  const k = 1.25 / (Math.max(z, 0) + 0.2);
  const bank = sst(0.36, 0.68, fbm(x * k + 5.2, y * k + 1.7, 5));
  const s = Math.max(0, x * SUN.x + y * SUN.y + z * SUN.z);
  const l = ((1 + 2 * Math.max(0, z)) / 3) * (0.44 + 0.82 * bank) + 0.34 * s * s + (0.35 + 0.9 * bank) * Math.pow(s, 7);
  const tint = mix([0.79, 0.93, 1.16], [0.94, 1.0, 1.09], bank);
  return [tint[0] * l, tint[1] * l, tint[2] * l];
};

/**
 * Kahle Bäume am Rand des Platzes, als Deckung je Bildpunkt der oberen Kartenhälfte. Sie stehen hinter dem
 * Betrachter und geben Scheiben und Türen etwas zu spiegeln.
 */
function bareTrees(): Float32Array {
  const m = new Float32Array((W * H) / 2);
  const px = W / (2 * Math.PI);
  let seed = 41;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  /** Ast als weicher Strich; u rundum in Bildpunkten, v ab Horizont. */
  const stroke = (u0: number, v0: number, u1: number, v1: number, w: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) * 1.5));
    const r = Math.max(0.5, w / 2);
    const cover = Math.min(1, w) * (w < 1 ? 0.75 : 1);
    for (let k = 0; k <= n; k++) {
      const [u, v] = [u0 + ((u1 - u0) * k) / n, v0 + ((v1 - v0) * k) / n];
      for (let j = Math.floor(v - r - 1); j <= v + r + 1; j++)
        for (let i = Math.floor(u - r - 1); i <= u + r + 1; i++) {
          if (j < 0 || j >= H / 2) continue;
          const a = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(i + 0.5 - u, j + 0.5 - v))) * cover;
          const at = j * W + (((i % W) + W) % W);
          if (a > m[at]!) m[at] = a;
        }
    }
  };
  const grow = (u: number, v: number, a: number, len: number, w: number, depth: number) => {
    const steps = 3;
    for (let k = 0; k < steps; k++) {
      const [u1, v1] = [u + (Math.sin(a) * len) / steps, v + (Math.cos(a) * len) / steps];
      stroke(u, v, u1, v1, w * (1 - (0.3 * k) / steps));
      [u, v] = [u1, v1];
      a += (rnd() - 0.5) * 0.3;
      if (depth > 0 && k > 0) grow(u, v, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + 0.5 * rnd()), len * (0.45 + 0.25 * rnd()), w * 0.45, depth - 1);
    }
    if (depth <= 0) return;
    grow(u, v, a - 0.22 - 0.25 * rnd(), len * (0.6 + 0.2 * rnd()), w * 0.62, depth - 1);
    grow(u, v, a + 0.22 + 0.25 * rnd(), len * (0.6 + 0.2 * rnd()), w * 0.62, depth - 1);
  };
  // Azimut (0 = vor dem Wagen, −90 = rechts), Höhe des Stamms, Dicke
  for (const [az, tall, w] of [[-128, 0.2, 0.05], [-104, 0.26, 0.062], [-86, 0.17, 0.04], [-63, 0.23, 0.055], [-22, 0.15, 0.04], [72, 0.19, 0.045], [104, 0.24, 0.055], [128, 0.17, 0.04]] as const)
    grow((-az / 360 + 0.5) * W, 0, 0.06 * (rnd() - 0.5), tall * px, w * px, 5);
  return m;
}

/** Lichtdecke des Studios: Höhe, halbe Kanten, weicher Rand in mm; Mitte über dem Wagen. */
const PANEL = { z: 3300, hx: 2700, hy: 760, soft: 260 } as const;

/** Halle: helle Wände, eine große Lichtdecke längs über dem Wagen. */
export const studioHall: EnvFn = (x, y, z) => {
  const w = 0.3 + 0.62 * sst(0.02, 0.5, z) + 0.12 * sst(0.4, 1, z);
  const t = (PANEL.z - 700) / Math.max(z, 1e-3);
  const px = 1 - sst(PANEL.hx - PANEL.soft, PANEL.hx + PANEL.soft, Math.abs(x * t));
  const py = 1 - sst(PANEL.hy - PANEL.soft, PANEL.hy + PANEL.soft, Math.abs(y * t));
  const p = 3.4 * px * py;
  return [w * 0.975 + p, w * 0.995 + p * 0.995, w * 1.03 + p * 0.98];
};

export const PLACES: Record<PlaceId, Place> = {
  draussen: {
    id: "draussen",
    label: "Draußen",
    env: overcastHill,
    before: bareTrees,
    ceiling: -9500,
    albedo: [0.041, 0.0425, 0.0455],
    rim: [0.04, 0.041, 0.025],
    reach: 60000,
    ground: { grain: 1, film: 0.42, rough: 0.2 },
    bokeh: 0.017,
    exposure: 1.95,
  },
  studio: {
    id: "studio",
    label: "Studio",
    env: studioHall,
    ceiling: PANEL.z,
    albedo: [0.26, 0.26, 0.26],
    rim: [0.42, 0.43, 0.445],
    reach: 5400,
    ground: { grain: 0, film: 0.55, rough: 0.12 },
    backdrop: [
      [0.4, 0.41, 0.425],
      [0.74, 0.755, 0.78],
    ],
    bokeh: 0,
    exposure: 1,
  },
};

/** Zellen für die Lichtproben: Mittelwerte aus je 8 × 8 Bildpunkten der oberen Halbkugel. */
const CW = W / 8;
const CH = H / 16;

export interface PlaceData {
  /** Umgebung rundum; Achsen wie bei three (y oben), damit dieselbe Karte auch die raue Spiegelung speist. */
  map: THREE.DataTexture;
  /** Beleuchtung des freien Bodens. */
  open: Rgb;
  cells: Float32Array;
  albedo: Rgb;
}

export function placeData(p: Place): PlaceData {
  const px = new Uint16Array(W * H * 4);
  const half = THREE.DataUtils.toHalfFloat;
  const one = half(1);
  const cells = new Float32Array(CW * CH * 3);
  const open: Rgb = [0, 0, 0];
  const mask = p.before?.();
  const put = (i: number, j: number, c: Rgb) => {
    const k = (j * W + i) * 4;
    px[k] = half(c[0]);
    px[k + 1] = half(c[1]);
    px[k + 2] = half(c[2]);
    px[k + 3] = one;
  };
  for (let j = H / 2; j < H; j++) {
    const th = ((j + 0.5) / H - 0.5) * Math.PI;
    const [q, z] = [Math.cos(th), Math.sin(th)];
    const area = ((q * Math.PI) / H) * ((2 * Math.PI) / W);
    for (let i = 0; i < W; i++) {
      const a = ((i + 0.5) / W - 0.5) * 2 * Math.PI;
      let c = p.env(q * Math.cos(a), -q * Math.sin(a), z);
      const m0 = mask?.[(j - H / 2) * W + i];
      if (m0) c = mix(c, [0.028, 0.026, 0.026], m0);
      put(i, j, c);
      const k = (((j - H / 2) >> 3) * CW + (i >> 3)) * 3;
      for (let m = 0; m < 3; m++) {
        open[m]! += c[m]! * z * area;
        cells[k + m]! += c[m]! / 64;
      }
    }
  }
  const albedo = p.floor ? (p.floor.map((v, k) => (v * Math.PI) / open[k]! + (p.shine ?? 0)) as Rgb) : p.albedo;
  const floor = albedo.map((v, k) => (v * open[k]!) / Math.PI) as Rgb;
  for (let j = 0; j < H / 2; j++) {
    const th = ((j + 0.5) / H - 0.5) * Math.PI;
    const c = mix(p.rim, floor, sst(0.03, 0.16, -Math.sin(th)));
    for (let i = 0; i < W; i++) {
      const a = ((i + 0.5) / W - 0.5) * 2 * Math.PI;
      put(i, j, p.below ? p.below(Math.cos(th) * Math.cos(a), -Math.cos(th) * Math.sin(a), Math.sin(th)) : c);
    }
  }
  const map = new THREE.DataTexture(px, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.wrapS = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return { map, open, cells, albedo };
}

export interface SkyLight {
  dir: THREE.Vector3;
  rad: THREE.Vector3;
  /** Raumwinkel, für den die Probe steht. */
  omega: number;
}

/** Lichtproben vom Himmel, nach Helligkeit verteilt; jede Teilmenge ist ausgewogen. */
export function sampleSky(cells: Float32Array, n: number): SkyLight[] {
  const lum = (k: number) => 0.3 * cells[k * 3]! + 0.6 * cells[k * 3 + 1]! + 0.1 * cells[k * 3 + 2]!;
  const cdf = new Float64Array(CW * CH);
  let sum = 0;
  for (let j = 0; j < CH; j++) {
    const area = (Math.sin(((j + 1) / CH / 2) * Math.PI) - Math.sin((j / CH / 2) * Math.PI)) * ((2 * Math.PI) / CW);
    for (let i = 0; i < CW; i++) cdf[j * CW + i] = sum += lum(j * CW + i) * area;
  }
  const out: SkyLight[] = [];
  for (let k = 0; k < n; k++) {
    const t = ((k + 0.5) / n) * sum;
    let [lo, hi] = [0, cdf.length - 1];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cdf[m]! < t) lo = m + 1;
      else hi = m;
    }
    const a = (((lo % CW) + (((k + 0.5) * 0.7548776662) % 1)) / CW - 0.5) * 2 * Math.PI;
    const th = ((Math.floor(lo / CW) + (((k + 0.5) * 0.5698402909) % 1)) / CH / 2) * Math.PI;
    const q = Math.cos(th);
    out.push({
      dir: new THREE.Vector3(q * Math.cos(a), -q * Math.sin(a), Math.sin(th)),
      rad: new THREE.Vector3(cells[lo * 3], cells[lo * 3 + 1], cells[lo * 3 + 2]),
      omega: sum / n / lum(lo),
    });
  }
  return shuffle(out);
}

/** Van-der-Corput-Reihenfolge. */
export function shuffle<T>(list: T[]): T[] {
  const bits = Math.max(1, Math.ceil(Math.log2(list.length)));
  return list
    .map((s, i) => {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      return { s, r };
    })
    .sort((a, b) => a.r - b.r)
    .map((q) => q.s);
}

/** Werte, über die alle Shader der Bühne den Ort lesen. */
export const placeUniforms = () => ({
  uSky: { value: null as THREE.Texture | null },
  uSkyAt: { value: new THREE.Vector4(0, -1500, 700, W / (2 * Math.PI)) },
  uFloorTint: { value: new THREE.Vector3() },
  ...sceneryUniforms(),
});
export type PlaceUniforms = ReturnType<typeof placeUniforms>;
export function bindPlace(u: PlaceUniforms, p: Place, d: PlaceData, s: Scenery | null = null) {
  u.uSky.value = d.map;
  u.uSkyAt.value.x = p.ceiling;
  u.uFloorTint.value.set(...d.albedo).divideScalar(Math.PI);
  bindScenery(u, s);
}

/** Kachel in mm und ihre Kantenlänge in Bildpunkten. */
export const GRAIN_TILE = 1100;
const GRAIN = 512;

/** Asphalt von oben, kachelbar: Helligkeit, Neigung in x und y, Höhe. Splitt liegt dicht im dunklen Bitumen. */
export function asphaltMap(): THREE.DataTexture {
  const n = GRAIN;
  const tone = new Float32Array(n * n).fill(0.34);
  const high = new Float32Array(n * n);
  const px = n / GRAIN_TILE;
  let seed = 7;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let s = 0; s < 21000; s++) {
    const [cx, cy, u] = [rnd() * n, rnd() * n, rnd()];
    const r = (2 + 4.6 * u * u) * px;
    const [e, w] = [0.7 + 0.6 * rnd(), rnd() * Math.PI];
    const [co, si] = [Math.cos(w), Math.sin(w)];
    // Grauwacke und Basalt, selten ein heller Quarz
    const c = rnd();
    const v = c > 0.985 ? 2.6 : c > 0.8 ? 1.25 + 0.5 * rnd() : 0.55 + 0.6 * rnd();
    const top = 0.5 + 0.5 * rnd();
    const R = Math.ceil(r * 1.4);
    for (let j = -R; j <= R; j++)
      for (let i = -R; i <= R; i++) {
        const [a, b] = [(i * co + j * si) / (r * e), ((j * co - i * si) * e) / r];
        const d = a * a + b * b;
        if (d >= 1) continue;
        const k = ((((Math.floor(cy) + j) % n) + n) % n) * n + ((((Math.floor(cx) + i) % n) + n) % n);
        const h = top * Math.sqrt(1 - d);
        if (h <= high[k]!) continue;
        high[k] = h;
        tone[k] = v * (0.62 + 0.38 * h);
      }
  }
  const out = new Uint8Array(n * n * 4);
  const at = (i: number, j: number) => high[((j + n) % n) * n + ((i + n) % n)]!;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      out[k * 4] = Math.min(255, tone[k]! * 85);
      out[k * 4 + 1] = Math.max(0, Math.min(255, 127.5 + (at(i - 1, j) - at(i + 1, j)) * 90));
      out[k * 4 + 2] = Math.max(0, Math.min(255, 127.5 + (at(i, j - 1) - at(i, j + 1)) * 90));
      out[k * 4 + 3] = high[k]! * 255;
    }
  const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
