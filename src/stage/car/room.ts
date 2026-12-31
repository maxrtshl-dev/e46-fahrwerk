// Raum der drehbaren Bühne: Tageslicht unter einer großen Lichtdecke, heller Boden.
// Eine Beschreibung für beides – Lichtproben (hier) und scharfe Spiegelung im Klarlack (GLSL).
import type { EnvFn, Rgb } from "../env";

/** Lichtdecke: Höhe über dem Boden, Mitte und halbe Kanten in mm. */
export const PANEL = { z: 3300, x: -1500, hx: 2700, hy: 760, soft: 260 } as const;
export const FLOOR_ALBEDO = 0.26;

const sst = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Strahldichte aus Richtung (x, y, z), gesehen von der Fahrzeugmitte. Unterhalb des Horizonts 0: dort liegt der Boden. */
export const roomEnv: EnvFn = (x, y, z) => {
  if (z < 0) return [0, 0, 0];
  const w = 0.3 + 0.62 * sst(0.02, 0.5, z) + 0.12 * sst(0.4, 1, z);
  const c: Rgb = [w * 0.975, w * 0.995, w * 1.03];
  const t = (PANEL.z - 700) / Math.max(z, 1e-3);
  const px = 1 - sst(PANEL.hx - PANEL.soft, PANEL.hx + PANEL.soft, Math.abs(x * t));
  const py = 1 - sst(PANEL.hy - PANEL.soft, PANEL.hy + PANEL.soft, Math.abs(y * t));
  const p = 3.4 * px * py;
  return [c[0] + p, c[1] + p * 0.995, c[2] + p * 0.98];
};

/** Dasselbe in GLSL, mit Standort (Spiegelungen wandern über den Lack) und Unschärfe. */
export const ROOM_GLSL = /* glsl */ `
vec3 room(vec3 p, vec3 d, float blur) {
  float z = max(d.z, 1e-3);
  float w = 0.3 + 0.62 * smoothstep(0.02 - blur, 0.5 + blur, d.z) + 0.12 * smoothstep(0.4, 1.0, d.z);
  vec3 c = w * vec3(0.975, 0.995, 1.03);
  float t = (${PANEL.z.toFixed(1)} - p.z) / z;
  vec2 q = abs(p.xy + d.xy * t - vec2(${PANEL.x.toFixed(1)}, 0.0));
  float s = ${PANEL.soft.toFixed(1)} + blur * t;
  vec2 e = 1.0 - smoothstep(vec2(${PANEL.hx.toFixed(1)}, ${PANEL.hy.toFixed(1)}) - s, vec2(${PANEL.hx.toFixed(1)}, ${PANEL.hy.toFixed(1)}) + s, q);
  return c + 3.4 * e.x * e.y * vec3(1.0, 0.995, 0.98) * step(0.0, d.z);
}`;
