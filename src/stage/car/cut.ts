// Schnitt durch Wagen und Rad. Die Ebene enthält immer die Radachse: So zeigt sie den wahren
// Reifenquerschnitt, und der kürzeste Abstand zum Blech an dieser Stelle liegt genau in ihr.
//
// Die Schnittkanten der Karosserie entstehen beim Ziehen neu aus dem Netz (jedes Dreieck, das die
// Ebene kreuzt, gibt eine Strecke). Reifen und Felge bekommen gefüllte Schnittflächen aus denselben
// Profilen, aus denen auch ihre Netze gebaut sind.
import * as THREE from "three";
import { rimSection, tireSection, type P } from "../../shape/sectionShapes";
import { tireShape } from "../../shape/tireShape";
import type { StageWheel } from "../photoStage";
import type { Axle, BodyModel } from "./body";

export type Side = "right" | "left";

export interface CutSpec {
  axle: Axle;
  side: Side;
  /** Stelle am Radlauf, Grad: 90 = oben, kleiner = davor, größer = dahinter. */
  angle: number;
}

/** Ebene ohne Wirkung. */
export const NO_CUT = () => new THREE.Vector4(0, 0, 0, 1);

/** Radiale Richtung zur Stelle am Radlauf; out = Radachse nach außen. */
export function radial(out: THREE.Vector3, deg: number): THREE.Vector3 {
  const a = (deg * Math.PI) / 180;
  const up = new THREE.Vector3(0, 0, 1).addScaledVector(out, -out.z).normalize();
  const fwd = new THREE.Vector3(1, 0, 0).addScaledVector(out, -out.x).normalize();
  return fwd.multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
}

/** Schnittebene durch die Radachse: xyz = Normale zur weggenommenen Seite (immer vorn), w = Abstand. */
export function cutPlane(center: THREE.Vector3, out: THREE.Vector3, c: CutSpec, into: THREE.Vector4): THREE.Vector4 {
  const r = radial(out, c.angle);
  const n = new THREE.Vector3().crossVectors(out, r).normalize();
  const f = new THREE.Vector3(Math.sin((c.angle * Math.PI) / 180), 0, -Math.cos((c.angle * Math.PI) / 180));
  if (n.dot(f) < 0) n.negate();
  return into.set(n.x, n.y, n.z, n.dot(center));
}

// ------------------------------------------------------------------ Schnittkanten der Karosserie

type Tone = [number, number, number];
/** Farbe (linear) und halbe Strichbreite in mm je Werkstoff. */
const EDGE: Record<string, { tone: Tone; half: number }> = {
  lack: { tone: [0.86, 0.88, 0.9], half: 1.25 },
  radhaus: { tone: [0.2, 0.21, 0.225], half: 0.8 },
  glas: { tone: [0.3, 0.36, 0.38], half: 1.2 },
};
const EDGE_ELSE = { tone: [0.13, 0.135, 0.145] as Tone, half: 0.8 };

const LINE_VERT = /* glsl */ `
in vec2 position;   // Anfang/Ende, Seite
in vec3 a;
in vec3 b;
in vec4 look;       // Farbe, halbe Breite
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform mat4 modelMatrix;
uniform vec3 uN;    // Normale der Ebene zur Kamera hin
uniform vec2 uPx;   // mm je Bildpunkt in 1 mm Abstand, halbe Mindestbreite in Bildpunkten
out vec3 vCol;
void main() {
  vec3 A = (modelMatrix * vec4(a, 1.0)).xyz;
  vec3 B = (modelMatrix * vec4(b, 1.0)).xyz;
  vec3 d = B - A;
  float l = length(d);
  d = l > 1e-4 ? d / l : vec3(0.0, 0.0, 1.0);
  vec3 p = mix(A, B, position.x);
  float h = max(look.a, -(viewMatrix * vec4(p, 1.0)).z * uPx.x * uPx.y);
  p += cross(uN, d) * (position.y * h) + d * ((position.x * 2.0 - 1.0) * h * 0.55) + uN * 1.4;
  vCol = look.rgb;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FLAT_VERT = /* glsl */ `
in vec3 position;
in vec3 color;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform mat4 modelMatrix;
out vec3 vCol;
void main() { vCol = color; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;
const FLAT_FRAG = /* glsl */ `
precision highp float;
in vec3 vCol;
out vec4 o;
void main() { o = vec4(vCol, 1.0); }`;

export interface LineUniforms {
  uN: { value: THREE.Vector3 };
  uPx: { value: THREE.Vector2 };
}

/** Strichbündel: wächst bei Bedarf, wird sonst nur überschrieben. */
export class Strokes {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.RawShaderMaterial>;
  private data = new Float32Array(0);
  private n = 0;
  constructor(readonly u: LineUniforms) {
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: LINE_VERT, fragmentShader: FLAT_FRAG, uniforms: { uN: u.uN, uPx: u.uPx }, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(this.geometry(256), mat);
    this.mesh.frustumCulled = false;
  }
  private geometry(room: number): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), 2));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    this.data = new Float32Array(room * 10);
    const b = new THREE.InstancedInterleavedBuffer(this.data, 10).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("a", new THREE.InterleavedBufferAttribute(b, 3, 0));
    g.setAttribute("b", new THREE.InterleavedBufferAttribute(b, 3, 3));
    g.setAttribute("look", new THREE.InterleavedBufferAttribute(b, 4, 6));
    g.instanceCount = 0;
    // three würde sie aus „position“ rechnen, das hier nur Ecke und Seite trägt
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }
  begin() {
    this.n = 0;
  }
  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, tone: Tone, half: number) {
    if ((this.n + 1) * 10 > this.data.length) {
      const old = this.data;
      this.mesh.geometry.dispose();
      this.mesh.geometry = this.geometry(Math.max(256, (old.length / 10) * 2));
      this.data.set(old);
    }
    const d = this.data;
    const k = this.n++ * 10;
    d[k] = ax;
    d[k + 1] = ay;
    d[k + 2] = az;
    d[k + 3] = bx;
    d[k + 4] = by;
    d[k + 5] = bz;
    d[k + 6] = tone[0];
    d[k + 7] = tone[1];
    d[k + 8] = tone[2];
    d[k + 9] = half;
  }
  end() {
    const g = this.mesh.geometry;
    (g.getAttribute("a") as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
    g.instanceCount = this.n;
  }
  get count() {
    return this.n;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Werkstoffe, die zusammen die Hülle bilden; nur sie zählen für Füllung und Umriss. */
const HULL = new Set(["lack", "glas", "schwarzglas", "schwarz", "gummi", "radhaus"]);
/** Ton der Schnittfläche und aller Flächen, auf die man durch den Schnitt von innen schaut. */
export const FILL: Tone = [0.05, 0.053, 0.06];

/** Reihenfolge in der Schnittebene: mm zur Kamera hin. */
const LIFT = { fill: 0.15, caps: 0.3, lines: 1.4 };

/**
 * Aufgeschnittene Karosserie: Umriss als Striche, dahinter eine massive Schnittfläche.
 *
 * Gefüllt wird über die Windungszahl im Schablonenspeicher: Jede Strecke spannt mit einem festen Punkt
 * ein Dreieck auf, vorwärts zählt +1, rückwärts −1. Übrig bleibt ≠ 0 genau im Inneren – ohne den Umriss
 * vorher zu einem Vieleck ordnen zu müssen. Kleine Lücken im Netz (Fugen, Bördelkante → Schale)
 * schließen Brücken zwischen den jeweils nächsten offenen Enden.
 */
export class BodyCut {
  readonly group = new THREE.Group();
  private readonly strokes: Strokes;
  private readonly fan = new THREE.BufferGeometry();
  private corners = new Float32Array(0);
  private readonly cover: THREE.Mesh<THREE.PlaneGeometry, THREE.RawShaderMaterial>;
  private readonly counters: THREE.RawShaderMaterial[] = [];
  private dist = new Float32Array(0);

  constructor(u: LineUniforms) {
    this.strokes = new Strokes(u);
    this.strokes.mesh.renderOrder = 3;
    const flat = { glslVersion: THREE.GLSL3, vertexShader: FLAT_VERT, fragmentShader: FLAT_FRAG } as const;
    this.fan.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    for (const [side, op] of [
      [THREE.FrontSide, THREE.IncrementWrapStencilOp],
      [THREE.BackSide, THREE.DecrementWrapStencilOp],
    ] as const) {
      const m = new THREE.RawShaderMaterial({ ...flat, side, colorWrite: false, depthTest: false, depthWrite: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: op });
      const o = new THREE.Mesh(this.fan, m);
      o.renderOrder = 1;
      o.frustumCulled = false;
      this.counters.push(m);
      this.group.add(o);
    }
    const g = new THREE.PlaneGeometry(9000, 9000);
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Array.from({ length: 4 }, () => FILL).flat()), 3));
    this.cover = new THREE.Mesh(
      g,
      new THREE.RawShaderMaterial({ ...flat, side: THREE.DoubleSide, stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 0, stencilFail: THREE.ZeroStencilOp, stencilZFail: THREE.ZeroStencilOp, stencilZPass: THREE.ZeroStencilOp }),
    );
    this.cover.renderOrder = 2;
    this.cover.frustumCulled = false;
    this.cover.matrixAutoUpdate = false;
    this.group.add(this.cover, this.strokes.mesh);
    this.group.visible = false;
  }

  /** Schnitt der Ebene mit dem Netz neu bilden. center und e2 legen die Zeichenebene fest (e2 = radial nach oben). */
  update(model: BodyModel, m: THREE.Matrix4, plane: THREE.Vector4, center: THREE.Vector3, e2: THREE.Vector3) {
    const pos = model.position.array as Float32Array;
    const idx = model.index.array as Uint32Array;
    if (this.dist.length < model.count) this.dist = new Float32Array(model.count);
    const dist = this.dist;
    // Ebene ins System der Karosserie: spart das Umrechnen aller Punkte
    const e = m.elements;
    const n = new THREE.Vector3(plane.x, plane.y, plane.z);
    const nx = n.x * e[0]! + n.y * e[1]! + n.z * e[2]!;
    const ny = n.x * e[4]! + n.y * e[5]! + n.z * e[6]!;
    const nz = n.x * e[8]! + n.y * e[9]! + n.z * e[10]!;
    const w = plane.w - (n.x * e[12]! + n.y * e[13]! + n.z * e[14]!);
    for (let i = 0, k = 0; i < model.count; i++, k += 3) dist[i] = pos[k]! * nx + pos[k + 1]! * ny + pos[k + 2]! * nz - w;

    const o = center.clone().addScaledVector(n, plane.w - n.dot(center));
    const e1 = new THREE.Vector3().crossVectors(e2, n).normalize();
    const segs: number[] = []; // je Strecke x0 y0 x1 y1 in der Zeichenebene
    const open = new Map<number, { x: number; y: number; n: number }>();
    const touch = (x: number, y: number, by: number) => {
      const k = Math.round(x * 10) + 40000 + (Math.round(y * 10) + 40000) * 131072;
      const p = open.get(k);
      if (p) p.n += by;
      else open.set(k, { x, y, n: by });
    };
    const strokes = this.strokes;
    const p3 = new THREE.Vector3();
    const put = (x0: number, y0: number, x1: number, y1: number, tone: Tone, half: number) => {
      const a = p3.copy(o).addScaledVector(e1, x0).addScaledVector(e2, y0);
      const [ax, ay, az] = [a.x, a.y, a.z];
      const b = p3.copy(o).addScaledVector(e1, x1).addScaledVector(e2, y1);
      strokes.add(ax, ay, az, b.x, b.y, b.z, tone, half);
    };
    const flatten = (p: number, q: number): [number, number] => {
      // gemeinsame Kanten immer in derselben Richtung rechnen, damit Nachbarn denselben Punkt treffen
      if (p > q) [p, q] = [q, p];
      const f = dist[p]! / (dist[p]! - dist[q]!);
      const [x, y, z] = [0, 1, 2].map((v) => pos[p * 3 + v]! + (pos[q * 3 + v]! - pos[p * 3 + v]!) * f) as [number, number, number];
      p3.set(e[0]! * x + e[4]! * y + e[8]! * z + e[12]!, e[1]! * x + e[5]! * y + e[9]! * z + e[13]!, e[2]! * x + e[6]! * y + e[10]! * z + e[14]!).sub(o);
      return [p3.dot(e1), p3.dot(e2)];
    };
    strokes.begin();
    for (const g of model.groups) {
      if (!HULL.has(g.stoff)) continue;
      const s = EDGE[g.stoff] ?? EDGE_ELSE;
      for (let t = g.ab; t < g.ab + g.n; t += 3) {
        const [i, j, k] = [idx[t]!, idx[t + 1]!, idx[t + 2]!];
        const [a, b, c] = [dist[i]! > 0, dist[j]! > 0, dist[k]! > 0];
        if (a === b && b === c) continue;
        // Laufrichtung aus dem Umlaufsinn: vom Übergang + → − zum Übergang − → +
        const from = a && !b ? flatten(i, j) : b && !c ? flatten(j, k) : flatten(k, i);
        const to = !a && b ? flatten(i, j) : !b && c ? flatten(j, k) : flatten(k, i);
        if (Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]) < 1e-4) continue;
        segs.push(from[0], from[1], to[0], to[1]);
        touch(from[0], from[1], 1);
        touch(to[0], to[1], -1);
        put(from[0], from[1], to[0], to[1], s.tone, s.half);
      }
    }
    // Lücken schließen: jedes offene Ende an den nächsten offenen Anfang
    const starts: { x: number; y: number }[] = [];
    const ends: { x: number; y: number }[] = [];
    for (const p of open.values()) {
      for (let i = 0; i < p.n; i++) starts.push(p);
      for (let i = 0; i > p.n; i--) ends.push(p);
    }
    const pairs = ends.flatMap((p, i) => starts.map((q, j) => ({ d: Math.hypot(p.x - q.x, p.y - q.y), i, j }))).sort((p, q) => p.d - q.d);
    const [ue, us] = [new Set<number>(), new Set<number>()];
    for (const { d, i, j } of pairs) {
      if (ue.has(i) || us.has(j)) continue;
      ue.add(i);
      us.add(j);
      const [p, q] = [ends[i]!, starts[j]!];
      const way: [number, number][] = [[p.x, p.y], [q.x, q.y]];
      if (d > 500) {
        // Unterboden zwischen den Radhäusern: im Netz offen, hier als Wanne angenommen
        const inward = Math.sign(q.x - p.x) * 34;
        way.splice(1, 0, [p.x + inward, p.y - 128], [q.x - inward, q.y - 128]);
        for (let k = 0; k < 3; k++) put(...way[k]!, ...way[k + 1]!, EDGE_ELSE.tone, EDGE_ELSE.half);
      }
      for (let k = 0; k < way.length - 1; k++) segs.push(...way[k]!, ...way[k + 1]!);
    }
    strokes.end();

    const count = segs.length / 4;
    this.fan.setDrawRange(0, count * 3);
    if (!count) return; // Ebene steht noch vor dem Wagen
    if (this.corners.length < count * 9) {
      this.fan.dispose();
      this.corners = new Float32Array(Math.ceil(count * 1.6) * 9);
      this.fan.setAttribute("position", new THREE.BufferAttribute(this.corners, 3).setUsage(THREE.DynamicDrawUsage));
      this.fan.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.corners.length), 3));
    }
    const q = this.corners;
    for (let i = 0, k = 0; i < count; i++) {
      q[k++] = o.x;
      q[k++] = o.y;
      q[k++] = o.z;
      for (const v of [0, 2]) {
        p3.copy(o).addScaledVector(e1, segs[i * 4 + v]!).addScaledVector(e2, segs[i * 4 + v + 1]!);
        q[k++] = p3.x;
        q[k++] = p3.y;
        q[k++] = p3.z;
      }
    }
    this.fan.getAttribute("position").needsUpdate = true;
    this.cover.matrix.makeBasis(e1, e2, n).setPosition(o.addScaledVector(n, LIFT.fill));
    this.cover.matrixWorldNeedsUpdate = true;
  }

  dispose() {
    this.strokes.dispose();
    this.fan.dispose();
    this.cover.geometry.dispose();
    this.cover.material.dispose();
    for (const m of this.counters) m.dispose();
  }
}

// ------------------------------------------------------------------ Schnittflächen am Rad

const RUBBER: Tone = [0.052, 0.053, 0.056];
const RUBBER_EDGE: Tone = [0.42, 0.43, 0.45];
const CORD: Tone = [0.4, 0.36, 0.28];
const METAL: Tone = [0.5, 0.515, 0.535];
const METAL_EDGE: Tone = [0.9, 0.915, 0.93];
const IRON: Tone = [0.15, 0.146, 0.142];
const IRON_EDGE: Tone = [0.36, 0.355, 0.35];
const VANE: Tone = [0.05, 0.048, 0.046];
const STEEL: Tone = [0.23, 0.235, 0.245];
const BALL: Tone = [0.6, 0.62, 0.65];
const PLATE: Tone = [0.62, 0.64, 0.67];
/** Luftkammer: Reifenseele und Bett von innen. */
const LINER: Tone = [0.045, 0.046, 0.05];
const LINER_RIM: Tone = [0.16, 0.165, 0.175];

/** Bremsscheibe, belüftet: zwei Reibringe, Topf. Nur Darstellung, Maße wie im 3D-Netz. */
const brake = (R: number): P[][] => [
  [[-62, 88], [-62, R], [-55.5, R], [-55.5, 88]],
  [[-45.5, 88], [-45.5, R], [-39, R], [-39, 88], [-39, 76], [-4, 74], [0, 71], [0, 36.8], [-7, 36.8], [-7, 66], [-45.5, 68]],
];
/** Radnabe mit Lager: Flansch, Zentrierbund, Lagersitz. */
const HUB: P[] = [[-88, 0], [-88, 21], [-19, 21], [-19, 62], [-15, 66], [-7, 66], [-7, 36.3], [9, 36.3], [11, 34], [11, 24], [-2, 22], [-2, 0]];
const RACE: P[] = [[-82, 33], [-82, 43], [-25, 43], [-25, 33]];

/** Gefüllte Flächen, in die Ebene des Rads gelegt. */
class Faces {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];
  private layer = 0;
  /** n: Richtung zur Kamera; jede Fläche liegt eine Spur vor der vorigen, sonst flimmern sie. */
  constructor(private readonly n: THREE.Vector3) {}
  /** map: (a, r) → Raum. */
  poly(p: P[], tone: Tone, map: (q: P) => THREE.Vector3) {
    const lift = LIFT.caps + 0.05 * this.layer++;
    const pts = p.map((q) => new THREE.Vector2(q[0], q[1]));
    if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
    const base = this.pos.length / 3;
    for (const q of pts) {
      const v = map([q.x, q.y]).addScaledVector(this.n, lift);
      this.pos.push(v.x, v.y, v.z);
      this.col.push(...tone);
    }
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) this.idx.push(base + t[0]!, base + t[1]!, base + t[2]!);
  }
}
/** Netz mit fertiger Farbe je Punkt. */
function painted(f: { pos: number[]; col: number[]; idx: number[] }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(f.pos), 3));
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(f.col), 3));
  g.setIndex(f.idx);
  return g;
}

/**
 * Innenwand der Luftkammer hinter der Schnittebene: halbe Umdrehung von Bett oder Reifenseele.
 * Ein Streiflicht aus Blickrichtung lässt die Höhlung erkennen, nach hinten wird sie dunkel.
 */
class Hollow {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];
  /** from: Richtung der Schnittstelle im Radsystem (rad), n: Normale der Ebene zur Kamera, floor: tiefste Stelle über dem Aufstand. */
  constructor(
    private readonly from: number,
    private readonly n: THREE.Vector3,
    private readonly floor: number,
  ) {}
  /** inward: Wand zeigt zur Radachse (Reifen) statt von ihr weg (Bett). */
  add(p: P[], tone: Tone, dy: number, inward: boolean, depth: number) {
    const seg = 40;
    // die Hälfte, die hinter der Ebene liegt
    const dir = -Math.sin(this.from) * this.n.x + Math.cos(this.from) * this.n.y < 0 ? 1 : -1;
    const base = this.pos.length / 3;
    for (let j = 0; j <= seg; j++) {
      const a = this.from + (dir * Math.PI * j) / seg;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      p.forEach(([x, r], i) => {
        const [q, t] = [p[Math.max(0, i - 1)]!, p[Math.min(p.length - 1, i + 1)]!];
        const l = Math.hypot(t[0] - q[0], t[1] - q[1]) || 1;
        const nr = ((inward ? 1 : -1) * (t[0] - q[0])) / l;
        const facing = Math.max(0, nr * (ca * this.n.x + sa * this.n.y));
        const behind = -r * (ca * this.n.x + sa * this.n.y);
        const k = (0.22 + 0.78 * facing) * Math.exp(-Math.max(0, behind) / depth);
        const y = Math.max(r * sa, -this.floor);
        this.pos.push(r * ca, y, x + dy);
        this.col.push(tone[0] * k, tone[1] * k, tone[2] * k);
      });
    }
    const m = p.length;
    for (let j = 0; j < seg; j++) for (let i = 0; i < m - 1; i++) this.idx.push(base + j * m + i, base + (j + 1) * m + i, base + (j + 1) * m + i + 1, base + j * m + i, base + (j + 1) * m + i + 1, base + j * m + i + 1);
  }
}

const disk = (a: number, r: number, R: number): P[] => Array.from({ length: 18 }, (_, i): P => [a + R * Math.cos((i / 9) * Math.PI), r + R * Math.sin((i / 9) * Math.PI)]);

/** Einfederung des Reifens in Richtung deg (270 = senkrecht nach unten). */
const squash = (Ro: number, stat: number, deg: number) => {
  const down = -Math.sin((deg * Math.PI) / 180);
  return down > 0.5 ? Math.max(0, Ro - stat / down) : 0;
};

/**
 * Schnittflächen eines Rads im Radsystem (z nach außen, Ursprung Radanlagefläche).
 */
export function wheelCaps(w: StageWheel, c: CutSpec, u: LineUniforms): THREE.Group {
  const shape = tireShape(w.tire);
  const rim = rimSection(w.design, w.tire.rimInch, w.tire.rimJ, w.et);
  const mid = w.spacer - w.et;
  // Normale der Ebene im Radsystem: x läuft beim linken Rad nach hinten
  const phi = (c.angle * Math.PI) / 180;
  const faces = new Faces(new THREE.Vector3((c.side === "right" ? 1 : -1) * Math.sin(phi), -Math.cos(phi), 0));
  const strokes = new Strokes(u);
  strokes.begin();
  for (const deg of [c.angle, c.angle + 180]) {
    // Im Radsystem zeigt x beim rechten Rad nach vorn, beim linken nach hinten
    const a = ((c.side === "right" ? deg : 180 - deg) * Math.PI) / 180;
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    const at = (dy: number) => (q: P) => new THREE.Vector3(q[1] * ca, q[1] * sa, q[0] + dy);
    const line = (p: P[], tone: Tone, half: number, dy: number, closed = false) => {
      const m = at(dy);
      for (let i = 0; i < p.length - (closed ? 0 : 1); i++) {
        const [s, t] = [m(p[i]!), m(p[(i + 1) % p.length]!)];
        strokes.add(s.x, s.y, s.z, t.x, t.y, t.z, tone, half);
      }
    };
    // Bremsscheibe und Nabe stehen fest am Fahrzeug
    const R = w.discRadius;
    faces.poly([[-55.5, 88], [-55.5, R - 2], [-45.5, R - 2], [-45.5, 88]], VANE, at(0));
    for (const p of brake(R)) {
      faces.poly(p, IRON, at(0));
      line(p, IRON_EDGE, 0.45, 0, true);
    }
    faces.poly(HUB, STEEL, at(0));
    faces.poly(RACE, IRON, at(0));
    for (const z of [-68, -39]) faces.poly(disk(z, 27, 6.4), BALL, at(0));
    if (w.spacer > 0) {
      const p: P[] = [[0, 36.8], [0, 73], [1.2, 74], [w.spacer - 1.2, 74], [w.spacer, 73], [w.spacer, 36.8]];
      faces.poly(p, PLATE, at(0));
      line(p, METAL_EDGE, 0.55, 0, true);
    }
    faces.poly(rim.disc, METAL, at(mid));
    faces.poly(rim.bed, METAL, at(mid));
    line(rim.bed, METAL_EDGE, 0.55, mid, true);
    const t = tireSection(shape, squash(shape.outerRadius, w.staticRadius, ((deg % 360) + 360) % 360));
    const ring = [...t.outer, ...[...t.inside].reverse()];
    faces.poly(ring, RUBBER, at(mid));
    line(ring, RUBBER_EDGE, 0.6, mid, true);
    for (const b of t.belts) line(b, CORD, 0.7, mid);
    for (const b of t.beads) faces.poly(disk(b[0], b[1], 4.2), CORD, at(mid));
  }
  strokes.end();
  const a0 = ((c.side === "right" ? c.angle : 180 - c.angle) * Math.PI) / 180;
  const hollow = new Hollow(a0, new THREE.Vector3((c.side === "right" ? 1 : -1) * Math.sin(phi), -Math.cos(phi), 0), w.staticRadius - 12);
  hollow.add(rim.chamber, LINER_RIM, mid, false, 90);
  hollow.add(tireSection(shape, 0).inside, LINER, mid, true, 240);
  const g = new THREE.Group();
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FLAT_VERT, fragmentShader: FLAT_FRAG, side: THREE.DoubleSide });
  for (const part of [faces, hollow]) {
    const m = new THREE.Mesh(painted(part), mat);
    m.frustumCulled = false;
    g.add(m);
  }
  g.add(strokes.mesh);
  g.name = "schnitt";
  return g;
}

export function disposeCaps(g: THREE.Group) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      (o.geometry as THREE.BufferGeometry).dispose();
      (o.material as THREE.Material).dispose();
    }
  });
}
