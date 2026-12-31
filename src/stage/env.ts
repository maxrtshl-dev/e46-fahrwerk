// Licht: eine Umgebung als Funktion der Richtung. Daraus entstehen die Lichtproben (mit
// Schatten) und die gefilterte Karte für Spiegelungen – beides aus derselben Quelle, damit
// Glanz und Schatten zusammenpassen. Achsen wie das Fahrzeug: x vorn, y links, z oben.
import * as THREE from "three";

export type Rgb = [number, number, number];
export type EnvFn = (x: number, y: number, z: number) => Rgb;

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sst = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Bedeckter Himmel nach CIE, Horizontlinie aus Bäumen und Häusern, Fahrbahn darunter. */
export function overcast(o: { zenith?: Rgb; ground?: Rgb; skyline?: Rgb; sun?: [number, number, number]; glow?: number } = {}): EnvFn {
  const zenith = o.zenith ?? [1.0, 1.05, 1.14];
  const ground = o.ground ?? [0.17, 0.165, 0.16];
  const skyline = o.skyline ?? [0.2, 0.21, 0.2];
  const s = o.sun ?? [0.2, -0.6, 0.77];
  const sl = Math.hypot(...s);
  return (x, y, z) => {
    const a = Math.atan2(y, x);
    // unruhige Silhouette: gibt dem Klarlack etwas zu spiegeln
    const edge = 0.13 + 0.05 * Math.sin(a * 3.1 + 0.7) + 0.035 * Math.sin(a * 7.3 + 2.1) + 0.02 * Math.sin(a * 17.7);
    const lum = (1 + 2 * Math.max(0, z)) / 3;
    const d = Math.max(0, (x * s[0] + y * s[1] + z * s[2]) / sl);
    const sky: Rgb = zenith.map((v) => v * (lum * 1.05 + (o.glow ?? 0.5) * Math.pow(d, 6))) as Rgb;
    const up = mix(skyline, sky, sst(edge - 0.03, edge + 0.03, z));
    return mix(ground, up, sst(-0.03, 0.02, z));
  };
}

/** Fotostudio: große Lichtwanne oben, zwei Streifen seitlich, dunkler Raum. */
export function studio(): EnvFn {
  const box = (u: number, v: number, w: number, h: number, soft: number) => (1 - sst(w - soft, w + soft, Math.abs(u))) * (1 - sst(h - soft, h + soft, Math.abs(v)));
  return (x, y, z) => {
    const base = 0.1 + 0.16 * sst(-0.2, 1, z);
    let l = z < 0 ? 0.13 : base;
    if (z > 0.05) l += 3.4 * box(x / z, (y / z + 0.35) / 1, 1.5, 0.62, 0.16);
    const out = -y;
    if (out > 0.05) {
      l += 2.1 * box((x / out - 1.35) / 1, (z / out - 0.42) / 1, 0.17, 0.62, 0.06);
      l += 1.5 * box((x / out + 1.6) / 1, (z / out - 0.35) / 1, 0.22, 0.55, 0.08);
    }
    return [l * 0.985, l, l * 1.03];
  };
}

export interface LightSample {
  dir: THREE.Vector3;
  /** Strahldichte / Wahrscheinlichkeit: Summe über alle Proben ergibt das Integral. */
  power: THREE.Vector3;
}

const W = 128;
const H = 64;

/** Richtung zur Texelmitte einer Rektangularkarte (u entlang x→y, v von unten nach oben). */
function texelDir(u: number, v: number): [number, number, number] {
  const phi = (u - 0.5) * Math.PI * 2;
  const th = (v - 0.5) * Math.PI;
  return [Math.cos(th) * Math.cos(phi), Math.cos(th) * Math.sin(phi), Math.sin(th)];
}

/** Lichtproben nach Helligkeit gewichtet und gleichmäßig verteilt; Reihenfolge so, dass jede Teilmenge ausgewogen ist. */
export function sampleLights(env: EnvFn, n: number): LightSample[] {
  const lum: number[] = [];
  const cdf: number[] = [];
  let sum = 0;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const [x, y, z] = texelDir((i + 0.5) / W, (j + 0.5) / H);
      const c = env(x, y, z);
      const area = Math.cos(((j + 0.5) / H - 0.5) * Math.PI) * ((Math.PI * 2) / W) * (Math.PI / H);
      const w = (0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2]) * area;
      lum.push(w);
      sum += w;
      cdf.push(sum);
    }
  const out: LightSample[] = [];
  for (let k = 0; k < n; k++) {
    const t = ((k + 0.5) / n) * sum;
    let lo = 0;
    let hi = cdf.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cdf[m]! < t) lo = m + 1;
      else hi = m;
    }
    const i = lo % W;
    const j = Math.floor(lo / W);
    const jx = (k * 0.7548776662) % 1;
    const jy = (k * 0.5698402909) % 1;
    const [x, y, z] = texelDir((i + jx) / W, (j + jy) / H);
    const c = env(x, y, z);
    const l = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2] || 1;
    const p = sum / n / l;
    out.push({ dir: new THREE.Vector3(x, y, z), power: new THREE.Vector3(c[0] * p, c[1] * p, c[2] * p) });
  }
  // Van-der-Corput-Reihenfolge
  const bits = Math.ceil(Math.log2(n));
  return out
    .map((s, i) => {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      return { s, r };
    })
    .sort((a, b) => a.r - b.r)
    .map((q) => q.s);
}

/** Umgebung als Rektangularkarte für die Spiegelung; three erwartet y oben. */
export function envTexture(env: EnvFn): THREE.DataTexture {
  const w = 512;
  const h = 256;
  const px = new Float32Array(w * h * 4);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const phi = ((i + 0.5) / w - 0.5) * Math.PI * 2;
      const th = ((j + 0.5) / h - 0.5) * Math.PI;
      // three: Richtung (x, y oben, z) → hier Fahrzeugsystem (x, −z, y)
      const X = Math.cos(th) * Math.cos(phi);
      const Z = Math.cos(th) * Math.sin(phi);
      const Y = Math.sin(th);
      const c = env(X, -Z, Y);
      px.set([c[0], c[1], c[2], 1], (j * w + i) * 4);
    }
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
