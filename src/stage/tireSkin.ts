// Höhenkarte der Reifenflanke: Schrift, Rippenbänder, Ringe und Schulterkerben.
// Breite = Umfang, Höhe = Bogenlänge vom Horn bis zur Laufflächenkante. Grau 128 = Grundfläche.
import * as THREE from "three";

export interface SkinSpec {
  /** Größe, wie sie auf dem Reifen steht, z. B. "225/45 R17 91W". */
  size: string;
  /** Neutraler Schriftzug, z. B. der Modellname. */
  name: string;
  /** Bogenlänge der Flanke bis zur Laufflächenkante, mm. */
  arc: number;
  /** Mittlerer Radius der Flanke, mm. */
  radius: number;
  /** Teilung der Schulterblöcke am Umfang. */
  blocks: number;
}

export const SKIN_W = 4096;
export const SKIN_H = 256;
/** Höhe zwischen Schwarz und Weiß, mm. */
export const SKIN_RELIEF = 2.4;

const cache = new Map<string, THREE.Texture>();

export function tireSkin(s: SkinSpec): THREE.Texture {
  const key = JSON.stringify(s);
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = SKIN_W;
  c.height = SKIN_H;
  const g = c.getContext("2d")!;
  const mmX = SKIN_W / (Math.PI * 2 * s.radius); // Texel je mm am Umfang
  const mmY = SKIN_H / s.arc;
  const y = (mm: number) => SKIN_H - mm * mmY; // mm ab Horn, nach oben wachsend
  const grey = (v: number) => `rgb(${v},${v},${v})`;
  g.fillStyle = grey(128);
  g.fillRect(0, 0, SKIN_W, SKIN_H);
  const band = (a: number, b: number, v: number) => {
    g.fillStyle = grey(v);
    g.fillRect(0, y(b), SKIN_W, (b - a) * mmY);
  };
  const ring = (at: number, w: number, v: number) => band(at - w / 2, at + w / 2, v);
  const ribs = (a: number, b: number, pitch: number, v: number, from = 0, to = 1) => {
    const n = Math.round((SKIN_W * (to - from)) / (pitch * mmX));
    g.fillStyle = grey(v);
    for (let i = 0; i < n; i++) g.fillRect(from * SKIN_W + (i * SKIN_W * (to - from)) / n, y(b), pitch * mmX * 0.5, (b - a) * mmY);
  };
  const L = s.arc;
  // Felgenschutzleiste: feine Kerben, darüber ein Ring
  ribs(4.6, 9.4, 2.6, 112);
  ring(13.2, 0.7, 152);
  // Schriftfeld in der Flankenmitte, abgesetzt durch zwei Ringe
  const lo = 15.5;
  const hi = Math.max(lo + 18, L - 25);
  const h = hi - lo;
  ring(lo, 0.6, 150);
  ring(hi, 0.6, 150);
  // Zierrippen in vier Bögen zwischen den Schriftzügen
  const text = (t: string, turn: number, mm: number, at: number, weight: number, v: number, spread = 1) => {
    g.save();
    g.font = `${weight} ${mm * mmY}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = grey(v);
    const k = (mmX / mmY) * spread;
    const x = (((turn % 1) + 1) % 1) * SKIN_W;
    for (const o of [-SKIN_W, 0, SKIN_W]) {
      g.setTransform(k, 0, 0, 1, x + o, y(at));
      g.fillText(t, 0, 0);
    }
    g.restore();
  };
  const width = (t: string, mm: number, weight: number, spread = 1) => {
    g.font = `${weight} ${mm * mmY}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    return (g.measureText(t).width * (mmX / mmY) * spread) / SKIN_W;
  };
  const big = Math.min(21, h * 0.62);
  const name = s.name.toUpperCase();
  const wide = Math.min(0.3, width(name, big, 700, 1.18));
  const mid = lo + h * 0.52;
  for (const t of [0.25, 0.75]) {
    const gap = wide / 2 + 0.012;
    ribs(lo + 1.6, hi - 1.6, 1.9, 116, t + gap - (t + gap > 1 ? 1 : 0), t + 0.25 - 0.075);
    ribs(lo + 1.6, hi - 1.6, 1.9, 116, t - 0.25 + 0.075, t - gap);
    text(name, t, big, mid, 700, 214, 1.18);
  }
  const sizeMm = Math.min(11, h * 0.36);
  for (const t of [0, 0.5]) {
    text(s.size, t, sizeMm, lo + h * 0.68, 700, 200, 1.05);
    text("RADIAL  TUBELESS   OUTSIDE", t, sizeMm * 0.45, lo + h * 0.27, 600, 178, 1.1);
  }
  for (const t of [0.11, 0.39, 0.61, 0.89]) text("DOT  E4  0217  MAX LOAD  TREADWEAR 280  TRACTION A", t, 3.1, lo + h * 0.1 + 1.5, 600, 168, 1);
  // Schulter: Profilrillen laufen ein Stück in die Flanke aus
  const sh = L - 15;
  ring(sh - 3.5, 0.9, 152);
  for (let i = 0; i < s.blocks; i++) {
    const x = (i / s.blocks) * SKIN_W;
    const w = (SKIN_W / s.blocks) * 0.11;
    const grad = g.createLinearGradient(0, y(L), 0, y(sh - 1.5));
    grad.addColorStop(0, "rgba(0,0,0,1)");
    grad.addColorStop(0.75, "rgba(20,20,20,.9)");
    grad.addColorStop(1, "rgba(90,90,90,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x, y(L));
    g.lineTo(x + w, y(L));
    g.lineTo(x + w + 16, y(sh - 1.5));
    g.lineTo(x + 16, y(sh - 1.5));
    g.fill();
    // schmale Lamelle im Block
    g.fillStyle = "rgba(70,70,70,.55)";
    g.beginPath();
    g.moveTo(x + (SKIN_W / s.blocks) * 0.55, y(L));
    g.lineTo(x + (SKIN_W / s.blocks) * 0.55 + w * 0.22, y(L));
    g.lineTo(x + (SKIN_W / s.blocks) * 0.55 + w * 0.22 + 9, y(L - 9));
    g.lineTo(x + (SKIN_W / s.blocks) * 0.55 + 9, y(L - 9));
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  cache.set(key, t);
  if (cache.size > 12) {
    const [k, v] = cache.entries().next().value!;
    v.dispose();
    cache.delete(k);
  }
  return t;
}
