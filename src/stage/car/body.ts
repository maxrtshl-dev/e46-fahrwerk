// Karosserie laden: gepacktes Netz aus werkzeug/karosserie (Aufbau siehe dort, klein.mjs).
import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { slimReady } from "../../shape/slim";

export type Axle = "front" | "rear";

export interface BodyGroup {
  stoff: string;
  /** Erster Index und Anzahl im Dreieckspuffer. */
  ab: number;
  n: number;
}

export interface Arch {
  /** Radmitte des Modells: x, z. */
  mitte: [number, number];
  /** Radlaufkante rechts, von vorn unten über oben nach hinten. */
  kante: [number, number, number][];
}

interface Header {
  fassung: number;
  punkte: number;
  indizes: number;
  min: [number, number, number];
  weite: number;
  bytes: [number, number];
  gruppen: (BodyGroup & { punkte: [number, number] })[];
  radlauf: Record<Axle, Arch>;
}

export interface BodyModel {
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  /** Nahverdeckung 0…1 (Fugen, Lampen, Gitter). */
  near: THREE.BufferAttribute;
  index: THREE.BufferAttribute;
  count: number;
  groups: BodyGroup[];
  arch: Record<Axle, Arch>;
}

export function unpackBody(buf: ArrayBuffer): BodyModel {
  const hl = new Uint32Array(buf, 0, 1)[0]!;
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as Header;
  if (h.fassung !== 1) throw new Error("Karosserie: unbekannte Fassung");
  const n = h.punkte;
  const v = new Uint8Array(n * 12);
  const i = new Uint8Array(h.indizes * 4);
  const o = 4 + hl;
  MeshoptDecoder.decodeVertexBuffer(v, n, 12, new Uint8Array(buf, o, h.bytes[0]));
  MeshoptDecoder.decodeIndexBuffer(i, h.indizes, 4, new Uint8Array(buf, o + h.bytes[0], h.bytes[1]));
  const u = new Uint16Array(v.buffer);
  const s = new Int16Array(v.buffer);
  const pos = new Float32Array(n * 3);
  const nor = new Int16Array(n * 4);
  const near = new Uint8Array(n);
  const k = h.weite / 65535;
  for (let j = 0; j < n; j++) {
    const a = j * 6;
    for (let c = 0; c < 3; c++) pos[j * 3 + c] = h.min[c]! + u[a + c]! * k;
    near[j] = u[a + 3]! >> 8;
    // oktaedrisch gepackte Normale zurückrechnen
    let x = s[a + 4]! / 32752;
    let y = s[a + 5]! / 32752;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)];
    const l = 32767 / Math.hypot(x, y, z);
    nor[j * 4] = x * l;
    nor[j * 4 + 1] = y * l;
    nor[j * 4 + 2] = z * l;
  }
  return {
    position: new THREE.BufferAttribute(pos, 3),
    normal: new THREE.BufferAttribute(nor, 4, true),
    near: new THREE.BufferAttribute(near, 1, true),
    index: new THREE.BufferAttribute(new Uint32Array(i.buffer), 1),
    count: n,
    groups: h.gruppen.map(({ stoff, ab, n: m }) => ({ stoff, ab, n: m })),
    arch: h.radlauf,
  };
}

let cache: Promise<BodyModel> | null = null;
export function loadBody(url = `${import.meta.env.BASE_URL}modell/e46.bin`): Promise<BodyModel> {
  cache ??= (async () => {
    const [buf] = await Promise.all([
      fetch(url).then((r) => {
        if (!r.ok) throw new Error(`Karosserie: ${r.status}`);
        return r.arrayBuffer();
      }),
      MeshoptDecoder.ready,
      slimReady,
    ]);
    return unpackBody(buf);
  })().catch((e: unknown) => {
    cache = null;
    throw e;
  });
  return cache;
}
