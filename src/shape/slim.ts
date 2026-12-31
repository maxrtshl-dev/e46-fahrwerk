// Netze für die drehbare Bühne ausdünnen: gleiche Form, ein Bruchteil der Dreiecke.
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";
import type { Mesh } from "./mesh";

export const slimReady: Promise<void> = MeshoptSimplifier.ready;

export interface SlimOptions {
  /** Zulässige Abweichung in mm. */
  error: number;
  /** Abweichung der Normalen (Sehne), die so viel zählt wie `error`. */
  normal: number;
  /** Wellenlänge eines Hilfsmusters in mm: hält die Kanten kurz genug für das Licht je Netzpunkt. */
  wave: number;
  /** Zulässige Abweichung der Texturkoordinaten je Achse; leer = Textur egal. */
  uv?: [number, number];
}

const cache = new WeakMap<Mesh, Map<string, Mesh>>();

export function slim(m: Mesh, o: SlimOptions): Mesh {
  const key = JSON.stringify(o);
  let own = cache.get(m);
  if (!own) cache.set(m, (own = new Map()));
  const known = own.get(key);
  if (known) return known;
  const n = m.pos.length / 3;
  const st = o.uv ? 11 : 9;
  const at = new Float32Array(n * st);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      at[i * st + c] = m.nor[i * 3 + c]!;
      const w = (m.pos[i * 3 + c]! * 2 * Math.PI) / o.wave;
      at[i * st + 3 + c * 2] = Math.sin(w);
      at[i * st + 4 + c * 2] = Math.cos(w);
    }
    if (o.uv) {
      at[i * st + 9] = m.uv[i * 2]! / o.uv[0];
      at[i * st + 10] = m.uv[i * 2 + 1]! / o.uv[1];
    }
  }
  const scale = MeshoptSimplifier.getScale(m.pos, 3);
  const e = o.error / scale;
  const g = [o.error / o.normal, o.error / o.normal, o.error / o.normal, ...Array<number>(6).fill(o.error / 0.18), ...(o.uv ? [o.error, o.error] : [])].map((v) => v / scale);
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(m.idx, m.pos, 3, at, st, g, null, 0, e);
  const [remap, unique] = MeshoptSimplifier.compactMesh(idx);
  const out: Mesh = { pos: new Float32Array(unique * 3), nor: new Float32Array(unique * 3), uv: new Float32Array(unique * 2), idx };
  for (let i = 0; i < n; i++) {
    const j = remap[i]!;
    if (j === 0xffffffff) continue;
    out.pos.set(m.pos.subarray(i * 3, i * 3 + 3), j * 3);
    out.nor.set(m.nor.subarray(i * 3, i * 3 + 3), j * 3);
    out.uv.set(m.uv.subarray(i * 2, i * 2 + 2), j * 2);
  }
  own.set(key, out);
  return out;
}
