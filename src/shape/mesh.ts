// Dreiecksnetze ohne three: reine Zahlenfelder, damit alles testbar bleibt.
//
// Radsystem (rechtshändig), mm: x nach rechts, y nach oben, z nach außen – so, wie man
// von außen auf das Rad schaut. Ursprung: Radmitte in der Ebene des äußeren Felgenhorns
// (Felge) bzw. in der Felgenmitte (Reifen); das Umsetzen übernimmt der Aufrufer.

export interface Mesh {
  pos: Float32Array;
  nor: Float32Array;
  /** Zwei freie Werte je Ecke (Textur, Abwicklung). */
  uv: Float32Array;
  idx: Uint32Array;
}

export type Pt = readonly [number, number];

/** Sammelt Teilnetze; Normalen werden mitgeliefert, nicht geraten. */
export class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  idx: number[] = [];

  get count() {
    return this.pos.length / 3;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.pos.push(x, y, z);
    this.nor.push(nx / l, ny / l, nz / l);
    this.uv.push(u, v);
    return this.count - 1;
  }

  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }

  add(m: Mesh) {
    const o = this.count;
    for (const v of m.pos) this.pos.push(v);
    for (const v of m.nor) this.nor.push(v);
    for (const v of m.uv) this.uv.push(v);
    for (const i of m.idx) this.idx.push(i + o);
  }

  build(): Mesh {
    return {
      pos: new Float32Array(this.pos),
      nor: new Float32Array(this.nor),
      uv: new Float32Array(this.uv),
      idx: new Uint32Array(this.idx),
    };
  }
}

export interface ProfilePoint {
  r: number;
  z: number;
  /** Normale im Halbschnitt (radial, axial); fehlt sie, wird sie aus den Nachbarn gebildet. */
  n?: Pt;
  /** Beginn einer harten Kante: Punkt wird doppelt angelegt. */
  hard?: boolean;
}

/**
 * Drehkörper um die z-Achse. Das Profil läuft so, dass die sichtbare Seite rechts liegt
 * (radial → rechts, axial → oben): von außen nach innen ergibt eine Fläche, die nach außen zeigt.
 */
export function revolve(profile: ProfilePoint[], segments: number, from = 0, to = Math.PI * 2): Mesh {
  const pts: { r: number; z: number; nr: number; nz: number; s: number }[] = [];
  let s = 0;
  const dir = (a: ProfilePoint, b: ProfilePoint): Pt => {
    const l = Math.hypot(b.r - a.r, b.z - a.z) || 1;
    return [(b.r - a.r) / l, (b.z - a.z) / l];
  };
  profile.forEach((p, i) => {
    const prev = profile[i - 1];
    const next = profile[i + 1];
    if (prev) s += Math.hypot(p.r - prev.r, p.z - prev.z);
    const push = (d: Pt) => pts.push({ r: p.r, z: p.z, nr: d[1], nz: -d[0], s });
    if (p.n) {
      pts.push({ r: p.r, z: p.z, nr: p.n[0], nz: p.n[1], s });
      return;
    }
    if (prev && next && p.hard) {
      push(dir(prev, p));
      push(dir(p, next));
      return;
    }
    const a = prev ? dir(prev, p) : dir(p, next!);
    const b = next ? dir(p, next) : a;
    push([a[0] + b[0], a[1] + b[1]]);
  });
  const n = pts.length;
  const pos = new Float32Array(n * (segments + 1) * 3);
  const nor = new Float32Array(n * (segments + 1) * 3);
  const uv = new Float32Array(n * (segments + 1) * 2);
  const idx = new Uint32Array((n - 1) * segments * 6);
  let k = 0;
  for (let j = 0; j <= segments; j++) {
    const t = from + ((to - from) * j) / segments;
    const c = Math.cos(t);
    const q = Math.sin(t);
    for (const p of pts) {
      const l = Math.hypot(p.nr, p.nz) || 1;
      pos.set([p.r * c, p.r * q, p.z], k * 3);
      nor.set([(p.nr / l) * c, (p.nr / l) * q, p.nz / l], k * 3);
      uv.set([t, p.s], k * 2);
      k++;
    }
  }
  let w = 0;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      idx.set([a, a + n, a + n + 1, a, a + n + 1, a + 1], w);
      w += 6;
    }
  }
  return { pos, nor, uv, idx };
}

/** Um die z-Achse drehen (und wahlweise an der y-Achse spiegeln), dann verschieben. */
export function turned(m: Mesh, angle: number, dz = 0, mirror = false): Mesh {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const f = mirror ? -1 : 1;
  const n = m.pos.length / 3;
  const pos = new Float32Array(m.pos.length);
  const nor = new Float32Array(m.nor.length);
  for (let i = 0; i < n; i++) {
    const x = m.pos[i * 3]! * f;
    const y = m.pos[i * 3 + 1]!;
    pos[i * 3] = x * c - y * s;
    pos[i * 3 + 1] = x * s + y * c;
    pos[i * 3 + 2] = m.pos[i * 3 + 2]! + dz;
    const a = m.nor[i * 3]! * f;
    const b = m.nor[i * 3 + 1]!;
    nor[i * 3] = a * c - b * s;
    nor[i * 3 + 1] = a * s + b * c;
    nor[i * 3 + 2] = m.nor[i * 3 + 2]!;
  }
  const idx = new Uint32Array(m.idx);
  if (mirror) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
  return { pos, nor, uv: m.uv, idx };
}

export function merge(list: Mesh[]): Mesh {
  const nv = list.reduce((a, m) => a + m.pos.length / 3, 0);
  const ni = list.reduce((a, m) => a + m.idx.length, 0);
  const out: Mesh = { pos: new Float32Array(nv * 3), nor: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), idx: new Uint32Array(ni) };
  let v = 0;
  let i = 0;
  for (const m of list) {
    out.pos.set(m.pos, v * 3);
    out.nor.set(m.nor, v * 3);
    out.uv.set(m.uv, v * 2);
    for (let k = 0; k < m.idx.length; k++) out.idx[i + k] = m.idx[k]! + v;
    v += m.pos.length / 3;
    i += m.idx.length;
  }
  return out;
}
