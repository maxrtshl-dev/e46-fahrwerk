// Echte Umgebung aus eigenen Fotos: Rundumbild, Straßenrand und Asphalt von oben. Die Bilder liegen wie die
// Fotoansichten nicht im öffentlichen Repo; fehlen sie, bleibt es beim gerechneten Himmel aus place.ts.
// Alle Bilder tragen Fotowerte. Der Shader rechnet sie mit der Umkehrung der Ausgabekurve in Strahldichte um,
// dadurch steht der Hintergrund am Ende genau so im Bild wie im Foto.
import * as THREE from "three";
import type { EnvFn, Rgb } from "../env";
import { findAround, type LightGain } from "../pack";
import type { Place } from "./place";

/** Aufbau des Rundumbilds: Zeilen bis 58° gestaucht, darunter gleichmäßig bis −16°; bezogen auf 8192 × 1804. */
const KNEE = 58;
const CAP = 120;
const ROWS = 1804;
const PPD = 8192 / 360;
const row = (el: number) => (el > KNEE ? ((90 - el) * CAP) / (90 - KNEE) : CAP + (KNEE - el) * PPD);

/**
 * Wirkliche Helligkeit über dem Horizont. Das Telefon hebt dunkle Bäume an, staucht helle Wolken und färbt den
 * Himmel blauer, als er ist; am Blech des Wagens lässt sich ablesen, wie es wirklich war (Maßstab: Fotos gegen Rechnung).
 */
const LIFT = { low: 1.55, high: 2.9, mid: 0.3, top: 0.8, power: 0.6, tint: [1.08, 1, 0.86] as Rgb };
/**
 * Fahrbahn: Nur ein Drittel des Fotowerts ist stumpfe Farbe, der Rest ist gespiegelter Himmel. Aus der Nähe des
 * Wagens gesehen, und dort, wo er den Himmel verdeckt, ist die Straße deshalb viel dunkler als im Foto.
 * Anteile aus Straße und Lack in vier Fotos gemeinsam bestimmt (Näheres in werkzeug/karosserie/README.md).
 */
const MATT = 0.33;
const FILM = 0.042;
const SHEEN = 0.2;
/** Mittlerer Anteil des Scheins bei Licht von überall: FILM + SHEEN · ∫ 2c(1−c)³ dc. */
const SHINE = FILM + SHEEN * 0.1;

export interface Scenery {
  pano: THREE.Texture;
  strip: THREE.Texture;
  tar: THREE.Texture;
  /** Verstärkung je Richtung, siehe LightGain. */
  gain: THREE.DataTexture;
  place: Place;
}

const S = 0.76;
const D = 1 - S;
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
/** Fotowert (linear) → Strahldichte: Umkehrung von tone() in TONE_GLSL. */
export function scene(c: Rgb): Rgb {
  const n0 = Math.max(c[0], c[1], c[2], 1e-6);
  const n = Math.min(n0, 0.97);
  let q = c.map((v) => (v * n) / n0) as Rgb;
  if (n > S) {
    const p = (D * D) / (1 - n) + S - D;
    const g = 1 - 1 / (0.15 * (p - n) + 1);
    q = q.map((v) => (Math.max((v - n * g) / (1 - g), 0) * p) / n) as Rgb;
  }
  const x = Math.max(q[0], q[1], q[2], 1e-6);
  const k = (x < 0.04 ? Math.sqrt(x / 6.25) : x + 0.04) / x;
  return [q[0] * k, q[1] * k, q[2] * k];
}
const sst = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
type Gain = (x: number, y: number, z: number) => Rgb;
const COLS = 16;
/** Zeilen der Tabelle in gleichmäßigen Schritten von 1°, damit sie als Textur taugt. */
const GAIN = { from: -16, rows: 107 };
function gainRows(g: LightGain): Float32Array {
  const out = new Float32Array(GAIN.rows * COLS * 3);
  for (let j = 0; j < GAIN.rows; j++) {
    const e = Math.min(g.el[g.el.length - 1]!, Math.max(g.el[0]!, GAIN.from + j));
    let k = 0;
    while (k < g.el.length - 2 && g.el[k + 1]! < e) k++;
    const f = (e - g.el[k]!) / (g.el[k + 1]! - g.el[k]!);
    const at = (r: number, i: number) => g.rgb[r * COLS * 3 + i] ?? 1;
    for (let i = 0; i < COLS * 3; i++) out[j * COLS * 3 + i] = at(k, i) * (1 - f) + at(k + 1, i) * f;
  }
  return out;
}
const gainOf = (t: Float32Array): Gain => (x, y, z) => {
  const u = (Math.atan2(-y, x) / (2 * Math.PI) + 0.5) * COLS;
  const v = Math.min(GAIN.rows - 1.001, Math.max(0, (Math.asin(Math.min(1, Math.max(-1, z))) * 180) / Math.PI - GAIN.from));
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [fu, fv] = [u - i, v - j];
  const at = (r: number, c: number, k: number) => t[(r * COLS + (c % COLS)) * 3 + k]!;
  return [0, 1, 2].map((k) => (at(j, i, k) * (1 - fu) + at(j, i + 1, k) * fu) * (1 - fv) + (at(j + 1, i, k) * (1 - fu) + at(j + 1, i + 1, k) * fu) * fv) as Rgb;
};
const lifted = (c: Rgb, x: number, y: number, z: number, gain: Gain): Rgb => {
  const lum = Math.min(LIFT.top, 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2]);
  const k = (LIFT.low + (LIFT.high - LIFT.low) * sst(0.1, 0.9, z)) * Math.pow(lum / LIFT.mid, LIFT.power);
  const w = sst(-0.03, 0.01, z);
  const g = gain(x, y, z);
  return c.map((v, i) => v * (1 + w * (k * LIFT.tint[i]! - 1)) * g[i]!) as Rgb;
};

/** Mittlere Fotowerte des Bodens als Strahldichte: Fahrbahn und Wiese. */
const TAR: Rgb = [0.118, 0.126, 0.15];
const GRASS: Rgb = [0.085, 0.083, 0.055];

/** Umgebung als Funktion der Richtung, aus einer kleinen Fassung des Rundumbilds. */
function photoSky(px: Uint8ClampedArray, w: number, h: number, gain: Gain): EnvFn {
  const table = Float32Array.from({ length: 256 }, (_, i) => lin(i / 255));
  const env: EnvFn = (x, y, z) => {
    const el = (Math.asin(Math.min(1, Math.max(-1, z))) * 180) / Math.PI;
    if (z < 0) {
      // Boden aus Höhe der Radmitte; weiter weg und im Tal bleibt es beim Bild
      const t = 0.6 / Math.max(-z, 1e-3);
      const side = y * t;
      if (t < 13 && side < 4.5) {
        const road = side < 0.95 && side > -3.5;
        const f = (FILM + SHEEN * Math.pow(1 + z, 3)) * (road ? 1 : 0.3);
        const up = env(x, y, -z);
        return (road ? TAR : GRASS).map((v, k) => v * (road ? MATT : 1) + up[k]! * f) as Rgb;
      }
    }
    const u = ((Math.atan2(-y, x) / (2 * Math.PI) + 0.5) * w - 0.5 + w) % w;
    const v = Math.min(h - 1, Math.max(0, (row(el) / ROWS) * h - 0.5));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [fu, fv] = [u - i, v - j];
    const at = (a: number, b: number, k: number) => table[px[(Math.min(h - 1, b) * w + (a % w)) * 4 + k]!]!;
    const c = [0, 1, 2].map((k) => (at(i, j, k) * (1 - fu) + at(i + 1, j, k) * fu) * (1 - fv) + (at(i, j + 1, k) * (1 - fu) + at(i + 1, j + 1, k) * fu) * fv) as Rgb;
    return lifted(scene(c), x, y, z, gain);
  };
  return env;
}

/** Lädt und entpackt abseits des Hauptfadens, damit das Hochladen später nicht stockt. */
const image = async (src: string) => {
  const i = new Image();
  i.src = src;
  await i.decode();
  return i;
};

function texture(img: HTMLImageElement, wrapY: THREE.Wrapping, anisotropy: number): THREE.Texture {
  const t = new THREE.Texture(img);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = wrapY;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

export interface SceneryUrls {
  pano: string;
  strip: string;
  asphalt: string;
  light?: LightGain;
}
function gainTexture(t: Float32Array): THREE.DataTexture {
  const half = THREE.DataUtils.toHalfFloat;
  const px = new Uint16Array(COLS * GAIN.rows * 4);
  for (let i = 0; i < COLS * GAIN.rows; i++) {
    for (let k = 0; k < 3; k++) px[i * 4 + k] = half(t[i * 3 + k]!);
    px[i * 4 + 3] = half(1);
  }
  const d = new THREE.DataTexture(px, COLS, GAIN.rows, THREE.RGBAFormat, THREE.HalfFloatType);
  d.wrapS = THREE.RepeatWrapping;
  d.minFilter = d.magFilter = THREE.LinearFilter;
  d.needsUpdate = true;
  return d;
}
export async function loadScenery(u: SceneryUrls): Promise<Scenery> {
  const [pano, strip, tar] = await Promise.all([image(u.pano), image(u.strip), image(u.asphalt)]);
  const [w, h] = [1024, 226];
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(pano, 0, 0, w, h);
  const rows = gainRows(u.light ?? { el: [-16, 90], rgb: [] });
  const env = photoSky(g.getImageData(0, 0, w, h).data, w, h, gainOf(rows));
  return {
    pano: texture(pano, THREE.ClampToEdgeWrapping, 1),
    strip: texture(strip, THREE.ClampToEdgeWrapping, 8),
    tar: texture(tar, THREE.RepeatWrapping, 8),
    gain: gainTexture(rows),
    place: {
      id: "draussen",
      label: "Draußen",
      env,
      below: env,
      ceiling: -9500,
      floor: TAR.map((v) => v * MATT) as Rgb,
      shine: SHINE,
      albedo: [0.05, 0.05, 0.055],
      rim: GRASS,
      reach: 60000,
      ground: { grain: 1, film: 1, rough: 0.3 },
      bokeh: 0.001,
      exposure: 1,
    },
  };
}

const found = new Map<boolean, Promise<Scenery | null>>();
/** Umgebung zum Fotopaket, falls vorhanden. wide: großes Rundumbild, sonst das sparsame. */
export function findScenery(wide: boolean): Promise<Scenery | null> {
  let p = found.get(wide);
  if (!p) {
    p = findAround()
      .then((a) => {
        if (!a) return null;
        const sizes = Object.keys(a.pano).map(Number).sort((x, y) => x - y);
        return loadScenery({ pano: a.pano[wide ? sizes[sizes.length - 1]! : sizes[0]!]!, strip: a.strip, asphalt: a.asphalt, light: a.light });
      })
      .catch(() => null);
    found.set(wide, p);
  }
  return p;
}

const empty = () => {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};
export const sceneryUniforms = () => ({
  uPano: { value: empty() as THREE.Texture },
  uStrip: { value: empty() as THREE.Texture },
  uTar: { value: empty() as THREE.Texture },
  uGain: { value: empty() as THREE.Texture },
  uPanoAt: { value: new THREE.Vector4(0, 1, LIFT.low, LIFT.high) },
});
export type SceneryUniforms = ReturnType<typeof sceneryUniforms>;
export function bindScenery(u: SceneryUniforms, s: Scenery | null) {
  u.uPanoAt.value.x = s ? 1 : 0;
  if (!s) return;
  u.uPano.value = s.pano;
  u.uStrip.value = s.strip;
  u.uTar.value = s.tar;
  u.uGain.value = s.gain;
  u.uPanoAt.value.y = (s.pano.image as HTMLImageElement).width / (2 * Math.PI);
}

export const SCENERY_GLSL = /* glsl */ `
uniform sampler2D uPano;   // Rundumbild von der Wagenmitte aus
uniform sampler2D uStrip;  // Straßenrand von oben: Linie, Kante, Schotter, Gras
uniform sampler2D uTar;    // Asphalt von oben
uniform sampler2D uGain;   // wirkliche Helligkeit je Richtung im Verhältnis zum Rundumbild
uniform vec4 uPanoAt;      // 1 = vorhanden, Bildpunkte je rad, Verstärkung des Himmels tief und hoch
const vec3 MID = vec3(-1362.0, 0.0, 1400.0);   // Standpunkt des Rundumbilds
vec3 scene(vec3 c) {
  float n0 = max(max(c.r, max(c.g, c.b)), 1e-5), n = min(n0, 0.97);
  c *= n / n0;
  if (n > ${S}) {
    float p = ${(D * D).toFixed(4)} / (1.0 - n) + ${(S - D).toFixed(2)}, g = 1.0 - 1.0 / (0.15 * (p - n) + 1.0);
    c = max((c - n * g) / (1.0 - g), 0.0) * p / n;
  }
  float x = max(max(c.r, max(c.g, c.b)), 1e-6);
  return c * ((x < 0.04 ? sqrt(x / 6.25) : x + 0.04) / x);
}
vec3 photo(vec3 d, float blur) {
  float el = degrees(asin(clamp(d.z, -1.0, 1.0)));
  float v = el > ${KNEE}.0 ? (90.0 - el) * ${(CAP / (90 - KNEE)).toFixed(5)} : ${CAP}.0 + (${KNEE}.0 - el) * ${PPD.toFixed(5)};
  return scene(textureLod(uPano, vec2(atan(-d.y, d.x) * 0.15915494 + 0.5, v / ${ROWS}.0), log2(max(1.0, blur * uPanoAt.y))).rgb);
}
vec3 lift(vec3 c, vec3 d) {
  float w = smoothstep(-0.03, 0.01, d.z);
  float k = mix(uPanoAt.z, uPanoAt.w, smoothstep(0.1, 0.9, d.z)) * pow(min(dot(c, vec3(0.3, 0.6, 0.1)), ${LIFT.top}) / ${LIFT.mid}, ${LIFT.power});
  c *= mix(vec3(1.0), k * vec3(${LIFT.tint.map((v) => v.toFixed(3)).join(", ")}), w);
  vec2 at = vec2(atan(-d.y, d.x) * 0.15915494 + ${0.5 + 0.5 / COLS}, (degrees(asin(clamp(d.z, -1.0, 1.0))) - (${GAIN.from - 0.5})) / ${GAIN.rows}.0);
  return c * textureLod(uGain, at, 0.0).rgb;
}
const float MATT = ${MATT.toFixed(3)};
// Anteil des gespiegelten Himmels auf der Fahrbahn; w = Abstand ab Randlinie, daneben bleibt ein Rest
float sheen(float nv, float w) {
  float low = 1.0 - nv;
  return (${FILM.toFixed(3)} + ${SHEEN.toFixed(3)} * low * low * low) * (1.0 - 0.7 * smoothstep(-0.03, 0.03, w));
}
// Kehrwert des Abstands der Kulisse in 1/mm: rechts eine Baumreihe längs der Straße, die Straße weiter, das Tal unendlich
float nearness(vec2 d) {
  float s = d.y;
  return s < 0.0 ? max(3.0e-5, -9.5e-5 * s) : mix(3.0e-5, 4.5e-5, smoothstep(0.05, 0.34, s)) * (1.0 - smoothstep(0.45, 0.68, s));
}
// Blick von p aus: in welcher Richtung liegt das Gesehene vom Standpunkt des Rundumbilds aus?
vec3 seen(vec3 p, vec3 d) {
  vec2 h = normalize(d.xy + 1e-6);
  float k = nearness(h);
  vec3 c = (p - MID) * k;
  float b = dot(c, d), s = sqrt(max(b * b - dot(c, c) + 1.0, 0.0)) - b;
  if (d.z < 0.0) s = mix(min(s, p.z * k / max(-d.z, 1e-4)), s, smoothstep(0.3, 0.5, h.y));
  return normalize(c + d * s);
}
// Innenkante der rechten und der linken Randlinie an der Stelle x, m
vec2 banks(float x) {
  x = x > -1.36 ? -2.72 - x : x;
  float k = max(0.0, -x - 10.0), t = clamp((-x - 8.0) / 16.0, 0.0, 1.0);
  k *= 0.0024 * k;
  return vec2(-3.38 + k, 0.9 + k + 0.6 * t * t * (3.0 - 2.0 * t));
}
float grainy(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  #define HASH(o) fract(sin(dot(i + o, vec2(127.1, 311.7))) * 43758.5453)
  return mix(mix(HASH(vec2(0, 0)), HASH(vec2(1, 0)), f.x), mix(HASH(vec2(0, 1)), HASH(vec2(1, 1)), f.x), f.y);
}
// Stumpfer Anteil des Bodens bei offenem Himmel, grit = Helligkeit des Korns um 1 (gilt auch für den Schein).
// p in m, w = Abstand nach außen ab Innenkante der Randlinie, gx/gy = Fußabdruck des Bildpunkts
vec3 terrain(vec2 p, float w, float side, vec2 gx, vec2 gy, out float grit) {
  vec3 a = mix(textureGrad(uTar, p / 2.44, gx / 2.44, gy / 2.44).rgb, textureGrad(uTar, vec2(-p.y, p.x) / 3.31 + 0.37, vec2(-gx.y, gx.x) / 3.31, vec2(-gy.y, gy.x) / 3.31).rgb, 0.4);
  a = scene(a * (0.7 + 0.16 * (grainy(p / 1.9) * 0.6 + grainy(p / 0.64 + 7.0) * 0.4)));
  grit = dot(a, vec3(${(1 / (TAR[0] + TAR[1] + TAR[2])).toFixed(4)}));
  a *= MATT;
  if (w > -0.04) {
    float v = (w + 0.24375) * 0.15625;
    if (v > 0.97) v = 0.36 + abs(mod(v - 0.97, 1.22) - 0.61);
    vec3 s = textureGrad(uStrip, vec2(p.x / 12.8 + side * 0.37, v), vec2(gx.x / 12.8, gx.y * 0.15625), vec2(gy.x / 12.8, gy.y * 0.15625)).rgb;
    a = mix(a, scene(s), clamp(w * 33.0 + 1.0, 0.0, 1.0));
    float dry = clamp(0.9 * clamp((w - 3.2) / 7.0, 0.0, 1.0) + (grainy(p / 2.3) * 0.6 + grainy(p / 0.7) * 0.4 - 0.5) * 1.1 * clamp(w - 1.2, 0.0, 1.0), 0.0, 1.0);
    a = mix(a, scene(vec3(0.163, 0.133, 0.059) * (0.72 + 0.56 * grainy(p / 0.35))), 0.72 * dry);
  }
  return a;
}
// Dasselbe grob, für Spiegelungen: wide = Breite des Flecks in m
vec3 plain(vec2 p, float w, float wide) {
  const vec3 tar = vec3(${TAR.map((v) => (v * MATT).toFixed(4)).join(", ")}), grass = vec3(${GRASS.join(", ")});
  if (w < -0.3) return tar;
  vec3 s = scene(textureLod(uStrip, vec2(p.x / 12.8, clamp((w + 0.24375) * 0.15625, 0.0, 0.97)), log2(max(1.0, wide * 160.0))).rgb);
  return mix(tar, mix(s, grass, smoothstep(2.0, 5.0, w)), smoothstep(-0.3, 0.0, w));
}
// Wie weit der Boden gilt, bevor das Rundumbild übernimmt. q in mm
float reachOf(vec2 q) {
  vec2 o = q - MID.xy;
  float r = length(o);
  return (1.0 - smoothstep(0.62, 0.92, r * nearness(o / max(r, 1.0)))) * (1.0 - smoothstep(22000.0, 32000.0, r));
}`;
