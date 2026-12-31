// Fotobühne: das eigene Foto als Kulisse. Karosserie als eigene Ebene, die mit der Höhe
// wandert; die Räder kommen gerechnet dazu – gleiche Kamera, gleiches Licht, gleiche Tonwerte.
import * as THREE from "three";
import { envTexture, sampleLights, type EnvFn, type LightSample } from "./env";
import { outward, photoView, project, wheelMatrix, type PhotoCalibration, type WheelPose } from "./photoCamera";
import { fullscreen, lightUniforms, SHADOW_ONLY, Shot, type LightUniforms } from "./shot";
import { buildWheel, disposeWheel, spinRim, type WheelSpec } from "./wheelModel";

export type Axle = "front" | "rear";
export const AXLES: Axle[] = ["front", "rear"];

export interface PhotoInfo extends PhotoCalibration {
  id: string;
  /** Name der Ansicht, z. B. „Seite“. */
  title?: string;
  /** Nahaufnahme: nur dieses Rad ist im Bild. */
  near?: Axle;
  /** Links davon endet der Wagen am Bildrand; der Ausschnitt darf nicht darüber hinaus. */
  cutLeft?: number;
  /** Lage der Karosserie-Ebene im Foto: x, y, Breite, Höhe. */
  bodyBox: [number, number, number, number];
  /** Radlaufkante um die Radmitte des Fotos: [Winkel ab vorn, Radius mm]. */
  arches: Partial<Record<Axle, [number, number][]>>;
  light: {
    /** Azimut, Höhe, Breite in Grad, Stärke. */
    lobes: [number, number, number, number][];
    gamma: number;
    gain: number[];
    offset: number[];
  };
}

export type StageWheel = Omit<WheelSpec, "detail">;

export interface StageState {
  front: StageWheel;
  rear: StageWheel;
  /** Radmitte → Radlaufkante, mm. */
  heightFront: number;
  heightRear: number;
}

export interface PhotoReference {
  heightFront: number;
  heightRear: number;
}

/** Welcher Ausschnitt des Fotos auf der Zeichenfläche liegt. */
export interface PhotoView {
  /** Fotopunkt in der Mitte. */
  cx: number;
  cy: number;
  /** Bildschirmpunkte (Gerät) je Fotopunkt. */
  scale: number;
}

const WHEELBASE = (i: PhotoInfo) => i.front.center[0] - i.rear.center[0];
/** Außenfläche des Wagens am Radlauf, mm neben der Fahrzeugmitte. */
export const FENDER = 868;
const PITCH_AXIS = 600;

/** Grobe Hülle des Coupés als zwei konvexe Körper (Rumpf und Kabine), Ebenen a·x + b·|y| + c·z ≤ d.
 *  Sie sagt nur, wie weit ein Fotopunkt von der Kamera weg ist – dafür reicht sie auf wenige cm. */
const HULL: [number, number, number, number][][] = [
  [
    [0, 1, 0, FENDER],
    [0, 0.8646, 0.5024, 1152.4],
    [1, 0, 0, 735],
    [0.7906, 0.6122, 0, 887.2],
    [0.23, 0, 0.9732, 830.8],
    [-1, 0, 0, 3735],
    [-0.7906, 0.6122, 0, 3259],
    [0, 0, 1, 1000],
    [0, -1, 0, FENDER],
  ],
  [
    [0, 0.8646, 0.5024, 1152.4],
    [0, 0, 1, 1372],
    [0.4771, 0, 0.8788, 628.9],
    [-0.36, 0, 0.933, 2160],
    [0, -1, 0, 640],
  ],
];

export function lobeEnv(l: PhotoInfo["light"]["lobes"]): EnvFn {
  const q = l.map(([az, el, br, w]) => {
    const a = (az * Math.PI) / 180;
    const e = (el * Math.PI) / 180;
    return { d: [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)] as const, k: 1 / ((br * Math.PI) / 180) ** 2, w };
  });
  return (x, y, z) => {
    let v = 0.004;
    for (const { d, k, w } of q) v += w * Math.exp(k * (x * d[0] + y * d[1] + z * d[2] - 1));
    return [v, v, v];
  };
}

const PLACE = /* glsl */ `
uniform vec2 uCanvas; uniform vec3 uView;
vec4 place(vec2 p) { vec2 q = (p - uView.xy) * uView.z; return vec4(q.x / uCanvas.x * 2.0, -q.y / uCanvas.y * 2.0, 0.0, 1.0); }`;

const PLATE_VERT = /* glsl */ `
in vec3 position; out vec2 vPx; uniform vec2 uCanvas; uniform vec3 uView;
void main() { vPx = uView.xy + vec2(position.x, -position.y) * uCanvas * 0.5 / uView.z; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const PLATE_FRAG = /* glsl */ `
precision highp float;
in vec2 vPx; out vec4 o;
uniform sampler2D uPlate; uniform vec2 uSize; uniform mat3 uRay; uniform vec3 uCam; uniform float uF;
uniform vec4 uFoot[2]; // Aufstand: x, y, halbe Länge, halbe Breite
void main() {
  vec3 c = texture(uPlate, vec2(vPx.x / uSize.x, 1.0 - vPx.y / uSize.y)).rgb;
  vec3 d = uRay * vec3((vPx - uSize * 0.5) / uF, 1.0);
  if (d.z < -0.01) {
    vec2 g = (uCam - d * (uCam.z / d.z)).xy;
    for (int i = 0; i < 2; i++) {
      vec2 q = max(abs(g - uFoot[i].xy) - uFoot[i].zw, 0.0);
      float s = length(q * vec2(0.8, 1.0));
      c *= 1.0 - 0.8 * exp(-s / 26.0) - 0.16 * exp(-s / 120.0);
    }
  }
  o = vec4(c, 1.0);
}`;

const BODY_VERT = /* glsl */ `
in vec3 position; in vec2 uv; out vec2 vUv; ${PLACE}
void main() { vUv = uv; gl_Position = place(position.xy); }`;
const BODY_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv; out vec4 o; uniform sampler2D uBody;
void main() { o = texture(uBody, vUv); }`;

const WHEEL_VERT = /* glsl */ `
in vec3 position; uniform vec4 uCrop; out vec2 vUv; out vec2 vPx; ${PLACE}
void main() { vec2 t = position.xy * 0.5 + 0.5; vUv = vec2(t.x, 1.0 - t.y); vPx = uCrop.xy + t * uCrop.zw; gl_Position = place(vPx); }`;
const WHEEL_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv; in vec2 vPx; out vec4 o;
uniform sampler2D uCol; uniform sampler2D uInfo; uniform vec4 uCrop; uniform float uGamma; uniform vec3 uGain; uniform vec3 uOffset; uniform float uFront; uniform float uMix;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 tone(vec3 l) {
  vec3 d = pow(max(l * uGain, 1e-6), vec3(uGamma)) - uOffset;
  d = mix(d, 0.82 + 0.18 * (1.0 - exp(-(d - 0.82) / 0.18)), step(0.82, d));
  return max(d, vec3(0.004, 0.012, 0.034));
}
vec4 at(vec2 off) { vec4 c = texture(uCol, vUv + off / uCrop.zw); float a = max(c.a, 1e-4); return vec4(tone(c.rgb / a) * c.a, c.a); }
void main() {
  // Schärfe des Fotos nachbilden: leichte Unschärfe der Optik, danach die Nachschärfung der Kamera
  vec4 n = at(vec2(0.0)) * 0.36;
  n += (at(vec2(0.62, 0.0)) + at(vec2(-0.62, 0.0)) + at(vec2(0.0, 0.62)) + at(vec2(0.0, -0.62))) * 0.11;
  n += (at(vec2(0.55, 0.55)) + at(vec2(-0.55, 0.55)) + at(vec2(0.55, -0.55)) + at(vec2(-0.55, -0.55))) * 0.05;
  vec4 w = (at(vec2(2.1, 0.7)) + at(vec2(-0.7, 2.1)) + at(vec2(-2.1, -0.7)) + at(vec2(0.7, -2.1)) + at(vec2(1.5, -1.5)) + at(vec2(-1.5, 1.5)) + at(vec2(1.4, 1.6)) + at(vec2(-1.6, -1.4))) * 0.125;
  vec4 far = (at(vec2(6.0, 1.5)) + at(vec2(-1.5, 6.0)) + at(vec2(-6.0, -1.5)) + at(vec2(1.5, -6.0)) + at(vec2(4.5, -4.5)) + at(vec2(-4.5, 4.5)) + at(vec2(4.2, 4.6)) + at(vec2(-4.6, -4.2))) * 0.125;
  vec3 c = n.rgb;
  if (n.a > 0.98) {
    if (w.a > 0.98) c += (n.rgb - w.rgb) * 0.42;
    if (far.a > 0.9) c += (n.rgb - far.rgb) * 0.24;
  }
  c += (hash(floor(vPx * 1.3)) - 0.5) * 0.014 * n.a;
  vec4 i = texture(uInfo, vUv);
  float k = uFront > 0.5 ? smoothstep(0.35, 0.65, i.r) : 1.0;
  o = vec4(clamp(c, 0.0, 1.0), n.a) * k * uMix;
}`;

interface Layer {
  axle: Axle;
  u: LightUniforms;
  shot: Shot;
  wheel: THREE.Group | null;
  occluders: THREE.Mesh[];
  crop: { x: number; y: number; w: number; h: number };
  back: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  front: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  key: string;
  occKey: string;
  ready: boolean;
}

const unitQuad = new THREE.PlaneGeometry(2, 2);
const occMat = new THREE.MeshBasicMaterial();

const raw = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, blend: boolean) =>
  new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader,
    fragmentShader,
    uniforms,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    transparent: blend,
    blending: blend ? THREE.CustomBlending : THREE.NoBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });

export interface PhotoStageOptions {
  /** Anzahl Lichtproben je Bild (Vielfaches von 4). */
  lights?: number;
  shadow?: number;
  /** Ab so vielen Teilbildern wird ein neues Rad gezeigt. */
  showAfter?: number;
}

export class PhotoStage {
  private view: PhotoView;
  private canvas = { value: new THREE.Vector2(1, 1) };
  private viewU = { value: new THREE.Vector3(0, 0, 1) };
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private plate: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  private body: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  private bodyRest: Float32Array;
  private bodyPts: Float32Array;
  /** Achsen, deren Rad im Bild ist. */
  readonly axles: Axle[];
  private layers: Layer[];
  private lights: LightSample[];
  private env: THREE.WebGLRenderTarget;
  private state: StageState | null = null;
  private capTexture: THREE.Texture | null = null;
  private copy = fullscreen(`precision highp float; in vec2 vUv; uniform sampler2D a; uniform sampler2D b; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; void main(){ o0 = texture(a, vUv); o1 = texture(b, vUv); }`, { a: { value: null }, b: { value: null } });
  private shown: Record<Axle, THREE.WebGLRenderTarget | null> = { front: null, rear: null };
  dirty = true;

  constructor(
    private gl: THREE.WebGLRenderer,
    readonly info: PhotoInfo,
    private reference: PhotoReference,
    plate: THREE.Texture,
    body: THREE.Texture,
    private o: PhotoStageOptions = {},
  ) {
    const [W, H] = info.size;
    this.view = { cx: W / 2, cy: H / 2, scale: 1 };
    const env = lobeEnv(info.light.lobes);
    this.lights = sampleLights(env, o.lights ?? 64);
    const pm = new THREE.PMREMGenerator(gl);
    const tex = envTexture(env);
    this.env = pm.fromEquirectangular(tex);
    tex.dispose();
    pm.dispose();
    const share = { uCanvas: this.canvas, uView: this.viewU };
    // über den Bildrand hinaus gespiegelt: so füllt das Foto jeden Bildschirm
    plate.wrapS = plate.wrapT = THREE.MirroredRepeatWrapping;
    plate.needsUpdate = true;
    const R = info.R;
    const ray = new THREE.Matrix3().set(R[0]!, R[3]!, R[6]!, R[1]!, R[4]!, R[7]!, R[2]!, R[5]!, R[8]!);
    this.plate = new THREE.Mesh(
      unitQuad,
      raw(PLATE_VERT, PLATE_FRAG, { ...share, uPlate: { value: plate }, uSize: { value: new THREE.Vector2(W, H) }, uRay: { value: ray }, uCam: { value: new THREE.Vector3(...info.C) }, uF: { value: info.f }, uFoot: { value: [new THREE.Vector4(1e6, 1e6, 0, 0), new THREE.Vector4(1e6, 1e6, 0, 0)] } }, false),
    );
    // Karosserie-Gitter: jeder Knoten kennt seinen Punkt auf der Seitenwand
    const [bx, by, bw, bh] = info.bodyBox;
    const nx = Math.ceil(bw / 24);
    const ny = Math.ceil(bh / 24);
    const geo = new THREE.PlaneGeometry(1, 1, nx, ny);
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
    this.bodyRest = new Float32Array(pos.count * 2);
    this.bodyPts = new Float32Array(pos.count * 3);
    const far = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const px = bx + uv.getX(i) * bw;
      const py = by + (1 - uv.getY(i)) * bh;
      this.bodyRest.set([px, py], i * 2);
      far[i] = this.onBody(px, py);
    }
    // Tiefe über das Gitter glätten: Sprünge an Spiegel und Scheibe würden das Blech verziehen
    const cols = nx + 1;
    for (let pass = 0; pass < 3; pass++) {
      const old = far.slice();
      for (let i = 0; i < pos.count; i++) {
        let sum = 0;
        let n = 0;
        for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const [c, q] = [(i % cols) + dx, Math.floor(i / cols) + dy];
          if (c < 0 || c >= cols || q < 0 || q > ny) continue;
          sum += old[q * cols + c]!;
          n++;
        }
        far[i] = sum / n;
      }
    }
    for (let i = 0; i < pos.count; i++) {
      const d = this.ray(this.bodyRest[i * 2]!, this.bodyRest[i * 2 + 1]!);
      for (let k = 0; k < 3; k++) this.bodyPts[i * 3 + k] = info.C[k]! + far[i]! * d[k]!;
    }
    pos.setUsage(THREE.DynamicDrawUsage);
    this.body = new THREE.Mesh(geo, raw(BODY_VERT, BODY_FRAG, { ...share, uBody: { value: body } }, true));
    this.axles = info.near ? [info.near] : AXLES;
    this.layers = this.axles.map((a) => this.makeLayer(a, share));
    const order = [this.plate, ...this.layers.map((l) => l.back), this.body, ...this.layers.map((l) => l.front)];
    order.forEach((m, i) => {
      m.renderOrder = i;
      m.frustumCulled = false;
      this.scene.add(m);
    });
    this.placeBody(0, 0);
  }

  /** Sehstrahl eines Fotopunkts im Fahrzeugsystem. */
  private ray(px: number, py: number): [number, number, number] {
    const { R, f, size } = this.info;
    const a = (px - size[0] / 2) / f;
    const b = (py - size[1] / 2) / f;
    return [R[0]! * a + R[3]! * b + R[6]!, R[1]! * a + R[4]! * b + R[7]!, R[2]! * a + R[5]! * b + R[8]!];
  }

  /** Entfernung (Vielfaches des Sehstrahls), in der der Fotopunkt den Wagen trifft. */
  private onBody(px: number, py: number): number {
    const { C, side } = this.info;
    const d = this.ray(px, py);
    let best = 0;
    let gap = Infinity;
    for (const planes of HULL) {
      let t0 = 0;
      let t1 = Infinity;
      for (const [a, b, c, w] of planes) {
        const n = a * d[0] + b * side * d[1] + c * d[2];
        const t = (w - (a * C[0] + b * side * C[1] + c * C[2])) / n;
        if (n < 0) t0 = Math.max(t0, t);
        else if (n > 0) t1 = Math.min(t1, t);
      }
      const miss = Math.max(0, t0 - t1);
      const t = miss > 0 ? (t0 + t1) / 2 : t0;
      if (miss < gap || (miss === gap && t < best)) {
        gap = miss;
        best = t;
      }
    }
    return best;
  }

  private makeLayer(axle: Axle, share: Record<string, THREE.IUniform>): Layer {
    const u = lightUniforms();
    u.uEnv.value = this.env.texture;
    u.uEnvLod.value = Math.log2(this.env.width) - 3;
    u.uCar.value.set(FENDER, 0.1, 1, this.info.side);
    u.uArch.value.set(0, 0, 0, 1);
    const p = this.info[axle];
    // Ausschnitt: Hülle eines großen Rads samt Überstand und Breite nach innen
    const n = outward(this.info.side, p.camberDeg, p.steerDeg);
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const y of [70, -290]) {
      for (let k = 0; k < 24; k++) {
        const w = (k / 24) * 2 * Math.PI;
        const [px, py] = project(this.info, p.center[0] + n.x * y + 345 * Math.cos(w), p.center[1] + n.y * y, p.center[2] + n.z * y + 345 * Math.sin(w));
        box[0] = Math.min(box[0]!, px);
        box[1] = Math.min(box[1]!, py);
        box[2] = Math.max(box[2]!, px);
        box[3] = Math.max(box[3]!, py);
      }
    }
    const crop = { x: Math.floor(box[0]! / 2) * 2 - 2, y: Math.floor(box[1]! / 2) * 2 - 2, w: 0, h: 0 };
    crop.w = Math.ceil((box[2]! - crop.x) / 2) * 2 + 2;
    crop.h = Math.ceil((box[3]! - crop.y) / 2) * 2 + 2;
    const shot = new Shot(this.gl, u, this.lights, { width: crop.w * 2, height: crop.h * 2, shadow: this.o.shadow ?? 1024 });
    shot.radius = 420;
    const l = this.info.light;
    const uni = () => ({
      ...share,
      uCol: { value: null },
      uInfo: { value: null },
      uCrop: { value: new THREE.Vector4(crop.x, crop.y, crop.w, crop.h) },
      uGamma: { value: l.gamma },
      uGain: { value: new THREE.Vector3(...(l.gain as [number, number, number])) },
      uOffset: { value: new THREE.Vector3(...(l.offset as [number, number, number])) },
      uFront: { value: 0 },
      uMix: { value: 1 },
    });
    const back = new THREE.Mesh(unitQuad, raw(WHEEL_VERT, WHEEL_FRAG, uni(), true));
    const front = new THREE.Mesh(unitQuad, raw(WHEEL_VERT, WHEEL_FRAG, uni(), true));
    front.material.uniforms.uFront!.value = 1;
    back.visible = front.visible = false;
    return { axle, u, shot, wheel: null, occluders: [], crop, back, front, key: "", occKey: "", ready: false };
  }

  /** Höhen, die der Wagen auf dem Foto hat; daraus folgt, wie weit die Karosserie wandert. */
  get ref(): PhotoReference {
    return this.reference;
  }
  setReference(r: PhotoReference) {
    if (r.heightFront === this.reference.heightFront && r.heightRear === this.reference.heightRear) return;
    this.reference = r;
    for (const l of this.layers) l.occKey = "";
    if (this.state) this.setState(this.state);
  }

  setCap(t: THREE.Texture | null) {
    this.capTexture = t;
    for (const l of this.layers) l.key = "";
    if (this.state) this.setState(this.state);
  }

  /** Aufbau der Karosserie relativ zum Foto: Hub an beiden Achsen in mm. */
  lift(s: StageState): { front: number; rear: number } {
    return {
      front: s.front.staticRadius + s.heightFront - (this.info.front.center[2] + this.ref.heightFront),
      rear: s.rear.staticRadius + s.heightRear - (this.info.rear.center[2] + this.ref.heightRear),
    };
  }

  private moved(x: number, z: number, dF: number, dR: number): [number, number] {
    const wb = WHEELBASE(this.info);
    const pitch = (dF - dR) / wb;
    return [x - (z - PITCH_AXIS) * pitch, z + dF + (dR - dF) * (-(x - this.info.front.center[0]) / wb)];
  }

  private placeBody(dF: number, dR: number) {
    const pos = this.body.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const [X, Y, Z] = [this.bodyPts[i * 3]!, this.bodyPts[i * 3 + 1]!, this.bodyPts[i * 3 + 2]!];
      const [x, z] = this.moved(X, Z, dF, dR);
      const [u, v] = project(this.info, x, Y, z);
      pos.setXYZ(i, u, v, 0);
    }
    pos.needsUpdate = true;
  }

  private occlude(l: Layer, dF: number, dR: number) {
    for (const m of l.occluders) {
      l.shot.scene.remove(m);
      m.geometry.dispose();
    }
    const { side } = this.info;
    const p = this.info[l.axle];
    const arch = this.info.arches[l.axle] ?? Array.from({ length: 30 }, (_, i) => [5 + i * 5.8, 325] as [number, number]);
    const pts = arch.map(([w, r]) => {
      const a = (w * Math.PI) / 180;
      return this.moved(p.center[0] + r * Math.cos(a), p.center[2] + r * Math.sin(a), dF, dR);
    });
    const [x0, x1] = [pts[pts.length - 1]![0], pts[0]![0]];
    const low = pts[0]![1] - 150;
    const s = new THREE.Shape();
    s.moveTo(x0 - 900, low);
    s.lineTo(x0 - 900, 1100);
    s.lineTo(x1 + 700, 1100);
    s.lineTo(x1 + 700, low);
    s.lineTo(x1, low);
    for (const [x, z] of pts) s.lineTo(x, z);
    s.lineTo(x0, low);
    s.closePath();
    const wall = new THREE.Mesh(new THREE.ShapeGeometry(s), occMat);
    wall.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)).setPosition(0, side * FENDER, 0));
    const top = Math.max(...pts.map((q) => q[1]));
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(2200, 1500), occMat);
    roof.position.set(p.center[0], side * (FENDER - 750), top + 25);
    const inner = new THREE.Mesh(new THREE.PlaneGeometry(2200, 700), occMat);
    inner.rotation.x = Math.PI / 2;
    inner.position.set(p.center[0], side * (FENDER - 330), top - 80);
    l.occluders = [wall, roof, inner];
    for (const m of l.occluders) {
      m.layers.set(SHADOW_ONLY);
      l.shot.scene.add(m);
    }
  }

  /** live = nur die Karosserie bewegen; die Räder folgen beim nächsten vollen Aufruf. */
  setState(s: StageState, live = false) {
    this.state = s;
    const { front: dF, rear: dR } = this.lift(s);
    this.placeBody(dF, dR);
    this.dirty = true;
    if (live && this.visible) return;
    const foot = this.plate.material.uniforms.uFoot!.value as THREE.Vector4[];
    this.layers.forEach((l, i) => {
      const { axle } = l;
      const p: WheelPose = this.info[axle];
      const w = s[axle];
      const n = outward(this.info.side, w.camberDeg, p.steerDeg);
      const n0 = outward(this.info.side, p.camberDeg, p.steerDeg);
      const hub = new THREE.Vector3(...p.center).addScaledVector(n0, -p.mount);
      hub.z = w.staticRadius;
      const mid = hub.clone().addScaledVector(n, w.spacer - w.et);
      foot[i]!.set(mid.x, mid.y, 78, w.tire.widthMm * 0.44);
      const occKey = [dF.toFixed(1), dR.toFixed(1)].join();
      const key = JSON.stringify([w, !!this.capTexture]);
      if (key !== l.key) {
        if (l.wheel) {
          l.shot.scene.remove(l.wheel);
          disposeWheel(l.wheel);
        }
        l.wheel = buildWheel({ ...w, detail: 0.6 }, l.u, this.capTexture);
        spinRim(l.wheel, (-p.spinDeg * Math.PI) / 180);
        l.wheel.applyMatrix4(wheelMatrix(hub, n));
        l.shot.scene.add(l.wheel);
        l.shot.center.copy(hub).addScaledVector(n, -20);
      }
      if (occKey !== l.occKey) this.occlude(l, dF, dR);
      if (key !== l.key || occKey !== l.occKey) {
        l.shot.setView(photoView(this.info, l.crop));
        l.key = key;
        l.occKey = occKey;
      }
    });
    this.dirty = true;
  }

  /** settle = Ausschnitt steht; erst dann die Räder in passender Feinheit neu rechnen. */
  setView(v: PhotoView, settle = true) {
    this.view = v;
    this.dirty = true;
    if (!settle) return;
    const k = Math.min(3, Math.max(1.5, Math.ceil(v.scale * 2) / 2));
    for (const l of this.layers) {
      l.shot.setSize(Math.round(l.crop.w * k), Math.round(l.crop.h * k));
    }
    this.dirty = true;
  }

  /** Punkt im Fahrzeugsystem → Punkt auf der Zeichenfläche (Gerätepunkte). body = wandert mit der Karosserie. */
  toCanvas(p: [number, number, number], body = false): [number, number] {
    let [x, , z] = p;
    if (body && this.state) {
      const { front, rear } = this.lift(this.state);
      [x, z] = this.moved(x, z, front, rear);
    }
    const [u, v] = project(this.info, x, p[1], z);
    return [(u - this.view.cx) * this.view.scale + this.canvas.value.x / 2, (v - this.view.cy) * this.view.scale + this.canvas.value.y / 2];
  }

  /** Alle Räder im Bild sind mindestens einmal gezeichnet. */
  get visible() {
    return this.layers.every((l) => l.ready);
  }

  /** Rad im Foto: Mitte und halbe Höhe in Fotopunkten. */
  wheelBox(axle: Axle): [number, number, number] {
    const [x, y, depth] = project(this.info, ...this.info[axle].center);
    return [x, y, (330 * this.info.f) / depth];
  }

  /** Radmitte (Hornebene) im Fahrzeugsystem für den aktuellen Stand. */
  wheelCenter(axle: Axle): [number, number, number] {
    const p = this.info[axle];
    const w = this.state?.[axle];
    return [p.center[0], p.center[1], w ? w.staticRadius : p.center[2]];
  }

  get busy() {
    return this.layers.some((l) => !l.shot.done);
  }

  /** Einen Schritt weiterrechnen und zeichnen. Liefert true, solange noch etwas zu tun ist. */
  frame(): boolean {
    const { gl } = this;
    const need = this.o.showAfter ?? 6;
    for (const l of this.layers) {
      if (!l.wheel || l.shot.done) continue;
      l.shot.step();
      if (l.shot.done || l.shot.frame >= (l.ready ? need : 1)) this.show(l);
      this.dirty = true;
    }
    if (this.dirty) {
      const size = gl.getDrawingBufferSize(new THREE.Vector2());
      this.canvas.value.copy(size);
      this.viewU.value.set(this.view.cx, this.view.cy, this.view.scale);
      gl.setRenderTarget(null);
      gl.render(this.scene, this.cam);
      this.dirty = false;
    }
    return this.busy;
  }

  /** Zwischenergebnis festhalten, damit beim Neurechnen das alte Rad stehen bleibt. */
  private show(l: Layer) {
    const [col, inf] = l.shot.result();
    let t = this.shown[l.axle];
    if (!t || t.width !== l.shot.width || t.height !== l.shot.height) {
      t?.dispose();
      t = new THREE.WebGLRenderTarget(l.shot.width, l.shot.height, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      this.shown[l.axle] = t;
    }
    this.copy.mat.uniforms.a!.value = col;
    this.copy.mat.uniforms.b!.value = inf;
    this.gl.setRenderTarget(t);
    this.gl.render(this.copy.scene, this.cam);
    for (const m of [l.back, l.front]) {
      m.material.uniforms.uCol!.value = t.textures[0];
      m.material.uniforms.uInfo!.value = t.textures[1];
      m.visible = true;
    }
    l.ready = true;
  }

  dispose() {
    for (const l of this.layers) {
      if (l.wheel) disposeWheel(l.wheel);
      l.occluders.forEach((m) => m.geometry.dispose());
      l.shot.dispose();
      l.back.material.dispose();
      l.front.material.dispose();
      this.shown[l.axle]?.dispose();
    }
    this.body.geometry.dispose();
    this.body.material.dispose();
    this.plate.material.dispose();
    this.env.dispose();
  }
}

export async function loadPhotoTexture(url: string): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.premultiplyAlpha = true;
  t.needsUpdate = true;
  return t;
}
