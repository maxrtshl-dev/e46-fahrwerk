// Eine Aufnahme: Szene + Kamera + Lichtproben, die Bild für Bild feiner wird.
import * as THREE from "three";
import type { LightSample } from "./env";
import { DEPTH_FRAG, DEPTH_VERT, MEAN_FRAG, QUAD_VERT, RESOLVE_FRAG } from "./shaders";

const LIGHTS = 4;
/** Ebene für Körper, die nur Schatten werfen (Karosserie im Foto). */
export const SHADOW_ONLY = 1;

function mrt(w: number, h: number, count: number): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(w, h, { count, type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  t.textures.forEach((x) => {
    x.generateMipmaps = false;
    x.colorSpace = THREE.NoColorSpace;
  });
  return t;
}

const quadGeo = new THREE.PlaneGeometry(2, 2);
const quadCam = new THREE.Camera();

export function fullscreen(frag: string, uniforms: Record<string, THREE.IUniform>): { scene: THREE.Scene; mat: THREE.RawShaderMaterial } {
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const m = new THREE.Mesh(quadGeo, mat);
  m.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(m);
  return { scene, mat };
}

export const drawQuad = (gl: THREE.WebGLRenderer, scene: THREE.Scene, target: THREE.WebGLRenderTarget | null) => {
  gl.setRenderTarget(target);
  gl.render(scene, quadCam);
};

/** Gemeinsam genutzte Schattenkarten: vier Lichter in einem Atlas. */
class ShadowAtlas {
  readonly size: number;
  readonly target: THREE.WebGLRenderTarget;
  readonly mats = Array.from({ length: LIGHTS }, () => new THREE.Matrix4());
  private cam = new THREE.OrthographicCamera();
  private mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: DEPTH_VERT, fragmentShader: DEPTH_FRAG, side: THREE.DoubleSide, colorWrite: false });
  constructor(cell: number) {
    this.size = cell * 2;
    const depth = new THREE.DepthTexture(this.size, this.size, THREE.UnsignedIntType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.target = new THREE.WebGLRenderTarget(this.size, this.size, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  }
  get texture() {
    return this.target.depthTexture!;
  }
  render(gl: THREE.WebGLRenderer, scene: THREE.Scene, dirs: THREE.Vector3[], center: THREE.Vector3, radius: number, far: number) {
    const c = this.cam;
    c.left = c.bottom = -radius;
    c.right = c.top = radius;
    c.near = 1;
    c.far = far + radius * 2;
    c.updateProjectionMatrix();
    c.layers.set(0);
    c.layers.enable(SHADOW_ONLY);
    const half = this.size / 2;
    const old = scene.overrideMaterial;
    scene.overrideMaterial = this.mat;
    gl.setRenderTarget(this.target);
    this.target.scissorTest = false;
    this.target.viewport.set(0, 0, this.size, this.size);
    gl.setRenderTarget(this.target);
    gl.clear(true, true, false);
    dirs.forEach((d, i) => {
      c.position.copy(center).addScaledVector(d, far);
      c.up.set(0, 0, 1);
      if (Math.abs(d.z) > 0.95) c.up.set(1, 0, 0);
      c.lookAt(center);
      c.updateMatrixWorld(true);
      this.target.viewport.set((i & 1) * half, (i >> 1) * half, half, half);
      this.target.scissor.copy(this.target.viewport);
      this.target.scissorTest = true;
      gl.setRenderTarget(this.target);
      gl.render(scene, c);
      this.mats[i]!.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    });
    this.target.scissorTest = false;
    scene.overrideMaterial = old;
  }
  dispose() {
    this.target.dispose();
    this.texture.dispose();
    this.mat.dispose();
  }
}

/** Uniforms, die alle Radmaterialien teilen; werden je Teilbild gesetzt. */
export interface LightUniforms extends Record<string, THREE.IUniform> {
  uEye: { value: THREE.Vector3 };
  uLightDir: { value: THREE.Vector3[] };
  uLightPow: { value: THREE.Vector3[] };
  uLightMat: { value: THREE.Matrix4[] };
  uShadow: { value: THREE.Texture | null };
  uShadowTexel: { value: number };
  uEnv: { value: THREE.Texture | null };
  uEnvLod: { value: number };
  uCar: { value: THREE.Vector4 };
  uArch: { value: THREE.Vector4 };
}

export const lightUniforms = (): LightUniforms => ({
  uEye: { value: new THREE.Vector3() },
  uLightDir: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3(0, 0, 1)) },
  uLightPow: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) },
  uLightMat: { value: Array.from({ length: LIGHTS }, () => new THREE.Matrix4()) },
  uShadow: { value: null },
  uShadowTexel: { value: 1 / 2048 },
  uEnv: { value: null },
  uEnvLod: { value: 5 },
  uCar: { value: new THREE.Vector4(870, 0.12, 0, -1) },
  uArch: { value: new THREE.Vector4(0, 0, 0, 0) },
});

export const halton = (i: number, b: number) => {
  let f = 1;
  let r = 0;
  for (let k = i; k > 0; k = Math.floor(k / b)) {
    f /= b;
    r += f * (k % b);
  }
  return r;
};

export interface ShotView {
  /** Projektion und Lage im Fahrzeugsystem. */
  projection: THREE.Matrix4;
  /** Fahrzeug → Kamera. */
  view: THREE.Matrix4;
  eye: THREE.Vector3;
}

export class Shot {
  readonly scene = new THREE.Scene();
  readonly center = new THREE.Vector3();
  radius = 430;
  /** So weit reicht die Schattenkamera zum Licht hin zurück (Karosserie als Schattenwerfer). */
  reach = 1500;
  frame = 0;
  private cur: THREE.WebGLRenderTarget;
  private acc: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private out: THREE.WebGLRenderTarget;
  private cam = new THREE.Camera();
  private v: ShotView | null = null;
  private atlas: ShadowAtlas;
  private mean = fullscreen(MEAN_FRAG, { uOld0: { value: null }, uOld1: { value: null }, uOld2: { value: null }, uNew0: { value: null }, uNew1: { value: null }, uNew2: { value: null }, uK: { value: 1 } });
  private resolve = fullscreen(RESOLVE_FRAG, { u0: { value: null }, u1: { value: null }, u2: { value: null } });
  private stale = true;

  constructor(
    private gl: THREE.WebGLRenderer,
    readonly u: LightUniforms,
    private lights: LightSample[],
    o: { width: number; height: number; shadow?: number },
  ) {
    this.atlas = new ShadowAtlas(o.shadow ?? 1024);
    this.cur = mrt(o.width, o.height, 3);
    this.cur.depthBuffer = true;
    this.acc = [mrt(o.width, o.height, 3), mrt(o.width, o.height, 3)];
    this.out = mrt(o.width, o.height, 2);
    this.cam.matrixAutoUpdate = false;
  }

  get frames() {
    return Math.floor(this.lights.length / LIGHTS);
  }
  get done() {
    return this.frame >= this.frames;
  }
  get width() {
    return this.cur.width;
  }
  get height() {
    return this.cur.height;
  }

  setLights(l: LightSample[]) {
    this.lights = l;
    this.restart();
  }
  setSize(w: number, h: number) {
    if (w === this.width && h === this.height) return;
    for (const t of [this.cur, ...this.acc, this.out]) t.setSize(w, h);
    this.restart();
  }
  setView(v: ShotView) {
    this.v = v;
    this.restart();
  }
  restart() {
    this.frame = 0;
  }

  /** Ein Teilbild mit vier weiteren Lichtern. Liefert true, solange noch etwas fehlt. */
  step(): boolean {
    if (this.done || !this.v) return false;
    const { gl, u, v } = this;
    const auto = gl.autoClear;
    gl.autoClear = false;
    const n = this.frames;
    const pick = Array.from({ length: LIGHTS }, (_, i) => this.lights[this.frame * LIGHTS + i]!);
    this.scene.updateMatrixWorld();
    this.atlas.render(gl, this.scene, pick.map((p) => p.dir), this.center, this.radius, this.reach);
    pick.forEach((p, i) => {
      u.uLightDir.value[i]!.copy(p.dir);
      u.uLightPow.value[i]!.copy(p.power).multiplyScalar(n);
      u.uLightMat.value[i]!.copy(this.atlas.mats[i]!);
    });
    u.uShadow.value = this.atlas.texture;
    u.uShadowTexel.value = 1 / this.atlas.size;
    u.uEye.value.copy(v.eye);
    // Kantenglättung: Bild um Bruchteile eines Pixels versetzen
    const jx = halton(this.frame + 1, 2) - 0.5;
    const jy = halton(this.frame + 1, 3) - 0.5;
    this.cam.projectionMatrix.makeTranslation((2 * jx) / this.width, (2 * jy) / this.height, 0).multiply(v.projection);
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
    this.cam.matrixWorldInverse.copy(v.view);
    this.cam.matrixWorld.copy(v.view).invert();
    this.cam.matrixWorldAutoUpdate = false;
    this.cam.layers.set(0);
    gl.setRenderTarget(this.cur);
    gl.setClearColor(0, 0);
    gl.clear(true, true, false);
    gl.render(this.scene, this.cam);
    const [a, b] = this.acc;
    const m = this.mean.mat.uniforms;
    [0, 1, 2].forEach((i) => {
      m[`uOld${i}`]!.value = a.textures[i];
      m[`uNew${i}`]!.value = this.cur.textures[i];
    });
    m.uK!.value = 1 / (this.frame + 1);
    drawQuad(gl, this.mean.scene, b);
    this.acc = [b, a];
    this.frame++;
    this.stale = true;
    gl.autoClear = auto;
    return !this.done;
  }

  /** Ergebnis: [Farbe linear vormultipliziert + Deckung, Anteil vor der Karosserie]. */
  result(): THREE.Texture[] {
    if (this.stale) {
      const r = this.resolve.mat.uniforms;
      [0, 1, 2].forEach((i) => (r[`u${i}`]!.value = this.acc[0].textures[i]));
      drawQuad(this.gl, this.resolve.scene, this.out);
      this.stale = false;
    }
    return this.out.textures;
  }

  dispose() {
    for (const t of [this.cur, ...this.acc, this.out]) t.dispose();
    this.atlas.dispose();
    this.mean.mat.dispose();
    this.resolve.mat.dispose();
  }
}
