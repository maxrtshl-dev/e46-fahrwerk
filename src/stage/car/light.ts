// Licht der drehbaren Bühne: weiche Schatten je Netzpunkt.
//
// Jeder Netzpunkt von Karosserie und Rädern belegt einen Bildpunkt im Lichtspeicher. Pro Schritt
// kommen vier Lichtrichtungen dazu (drei vom Himmel, eine vom Boden zurückgeworfen), jede mit eigener
// Schattenkarte. Das Mittel über alle Schritte ist das Licht der ganzen Lichtdecke. Beim Drehen muss
// nichts davon neu gerechnet werden – deshalb flimmert nichts.
import * as THREE from "three";
import { sampleLights } from "../env";
import { DEPTH_FRAG, DEPTH_VERT } from "../shaders";
import { roomEnv } from "./room";
import { BAKE_FRAG, BAKE_VERT, CUT_DEPTH_FRAG, CUT_DEPTH_VERT, FLOOR_FRAG, FLOOR_VERT } from "./shaders";

export const LAYER = { view: 0, cast: 1, bake: 2 } as const;
const LIGHTS = 4;
const BAKE_W = 1024;

/** Bodenausschnitt, der eigene Schatten bekommt: x0, y0, Länge, Breite. */
export const FLOOR = { x: -4900, y: -2300, w: 7000, h: 4600 } as const;
const FLOOR_BOX = new THREE.Vector4(FLOOR.x, FLOOR.y, 1 / FLOOR.w, 1 / FLOOR.h);
/** Hüllquader des Wagens samt Rädern. */
const HULL_MIN = new THREE.Vector3(-3760, -1010, -5);
const HULL_MAX = new THREE.Vector3(800, 1010, 1420);

interface Ray {
  dir: THREE.Vector3;
  rad: THREE.Vector3;
  omega: number;
}

/** Himmel und Boden, je vier zu einem Schritt gruppiert. */
export function carLights(steps: number): Ray[][] {
  const up = sampleLights(roomEnv, steps * 3).map((s): Ray => {
    const c = roomEnv(s.dir.x, s.dir.y, s.dir.z);
    return { dir: s.dir, rad: new THREE.Vector3(...c), omega: s.power.x / c[0] };
  });
  const bits = Math.max(1, Math.ceil(Math.log2(steps)));
  const down = Array.from({ length: steps }, (_, i) => {
    let r = 0;
    for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
    return { i, r };
  })
    .sort((a, b) => a.r - b.r)
    .map(({ i }): Ray => {
      const z = -(i + 0.5) / steps;
      const a = i * Math.PI * (3 - Math.sqrt(5));
      const q = Math.sqrt(1 - z * z);
      return { dir: new THREE.Vector3(q * Math.cos(a), q * Math.sin(a), z), rad: new THREE.Vector3(), omega: (2 * Math.PI) / steps };
    });
  return down.map((d, i) => [up[i * 3]!, up[i * 3 + 1]!, up[i * 3 + 2]!, d]);
}

/** Ergebnis eines Lichtlaufs. */
export class LightStore {
  readonly points: THREE.WebGLRenderTarget;
  readonly floor: THREE.WebGLRenderTarget;
  /** Beleuchtung des freien Bodens aus den bisher gerechneten Lichtern. */
  readonly open = new THREE.Vector3(1, 1, 1);
  step = 0;
  constructor(count: number, floorWidth: number) {
    const near = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false } as const;
    this.points = new THREE.WebGLRenderTarget(BAKE_W, Math.ceil(count / BAKE_W), { ...near, count: 3 });
    this.floor = new THREE.WebGLRenderTarget(floorWidth, Math.round((floorWidth * FLOOR.h) / FLOOR.w), {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
    });
  }
  get capacity() {
    return this.points.width * this.points.height;
  }
  dispose() {
    this.points.dispose();
    this.floor.dispose();
  }
}

/** Uniforms, über die Material und Hintergrund den Speicher lesen. */
export const storeUniforms = () => ({
  uBake0: { value: null as THREE.Texture | null },
  uBake1: { value: null as THREE.Texture | null },
  uBake2: { value: null as THREE.Texture | null },
  uFloor: { value: null as THREE.Texture | null },
  uFloorBox: { value: FLOOR_BOX },
  uFloorOpen: { value: new THREE.Vector3(1, 1, 1) },
});
export type StoreUniforms = ReturnType<typeof storeUniforms>;
export function bindStore(u: StoreUniforms, s: LightStore) {
  u.uBake0.value = s.points.textures[0]!;
  u.uBake1.value = s.points.textures[1]!;
  u.uBake2.value = s.points.textures[2]!;
  u.uFloor.value = s.floor.texture;
  u.uFloorOpen.value.copy(s.open);
}

const mean = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.ConstantAlphaFactor,
  blendDst: THREE.OneMinusConstantAlphaFactor,
  blendSrcAlpha: THREE.ConstantAlphaFactor,
  blendDstAlpha: THREE.OneMinusConstantAlphaFactor,
  depthTest: false,
  depthWrite: false,
} as const;

export class LightRig {
  private readonly size: number;
  private readonly map: THREE.WebGLRenderTarget;
  private readonly depth = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: DEPTH_VERT, fragmentShader: DEPTH_FRAG, side: THREE.DoubleSide, colorWrite: false });
  /** Für den geöffneten Wagen; die Ebene setzt jeder Schattenwerfer selbst (siehe turning). */
  private readonly depthCut = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: CUT_DEPTH_VERT, fragmentShader: CUT_DEPTH_FRAG, side: THREE.DoubleSide, colorWrite: false, uniforms: { uCut: { value: new THREE.Vector4(0, 0, 0, 1) } } });
  /** Wagen ist aufgeschnitten. */
  open = false;
  private readonly cam = new THREE.OrthographicCamera();
  private readonly rays: Ray[][];
  private readonly bakeCam = new THREE.Camera();
  private readonly floorScene = new THREE.Scene();
  private readonly floorMat: THREE.RawShaderMaterial;
  private readonly u;
  /** Materialien der Punktwolken; ihr Mischfaktor wechselt mit jedem Schritt. */
  private readonly mats = new Set<THREE.RawShaderMaterial>();

  constructor(
    private gl: THREE.WebGLRenderer,
    readonly steps: number,
    cell: number,
  ) {
    this.size = cell * 2;
    const depth = new THREE.DepthTexture(this.size, this.size, THREE.UnsignedIntType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.map = new THREE.WebGLRenderTarget(this.size, this.size, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.rays = carLights(steps);
    this.u = {
      uLightDir: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3(0, 0, 1)) },
      uLightRad: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) },
      uLightMat: { value: Array.from({ length: LIGHTS }, () => new THREE.Matrix4()) },
      uShadow: { value: depth as THREE.Texture },
      uBias: { value: new THREE.Vector2(1500 / cell + 1.2, 4600 / cell) },
      uFloor: { value: null as THREE.Texture | null },
      uFloorBox: { value: FLOOR_BOX },
      uFloorOpen: { value: new THREE.Vector3(1, 1, 1) },
      uBakeSize: { value: new THREE.Vector2() },
    };
    this.floorMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FLOOR_VERT, fragmentShader: FLOOR_FRAG, uniforms: this.u, ...mean });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.floorMat);
    q.frustumCulled = false;
    this.floorScene.add(q);
    this.bakeCam.layers.set(LAYER.bake);
  }

  /** Material für eine Punktwolke: at = erster Platz im Speicher. */
  pointMaterial(at: number): THREE.RawShaderMaterial {
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: BAKE_VERT, fragmentShader: BAKE_FRAG, uniforms: { ...this.u, uTurn: { value: new THREE.Matrix3() }, uBakeAt: { value: at } }, ...mean });
    this.mats.add(m);
    m.addEventListener("dispose", () => this.mats.delete(m));
    return m;
  }

  /** Orthogonale Kamera, die den Wagen längs in die Zelle legt: so passt die Auflösung zur Form. */
  private aim(d: THREE.Vector3, out: THREE.Matrix4) {
    const c = this.cam;
    const mid = new THREE.Vector3().addVectors(HULL_MIN, HULL_MAX).multiplyScalar(0.5);
    c.position.copy(mid).addScaledVector(d, 6000);
    // Oben im Bild = quer zum Wagen; bei Licht von der Seite die Hochachse
    const side = new THREE.Vector3(0, 1, 0);
    c.up.copy(Math.abs(d.y) > 0.8 ? new THREE.Vector3(0, 0, 1) : side);
    c.lookAt(mid);
    c.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    const lo = new THREE.Vector3(1e9, 1e9, 1e9);
    const hi = new THREE.Vector3(-1e9, -1e9, -1e9);
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? HULL_MAX.x : HULL_MIN.x, i & 2 ? HULL_MAX.y : HULL_MIN.y, i & 4 ? HULL_MAX.z : HULL_MIN.z).applyMatrix4(c.matrixWorldInverse);
      lo.min(v);
      hi.max(v);
    }
    c.left = lo.x;
    c.right = hi.x;
    c.bottom = lo.y;
    c.top = hi.y;
    c.near = -hi.z - 10;
    c.far = -lo.z + 10;
    c.updateProjectionMatrix();
    c.layers.set(LAYER.cast);
    out.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
  }

  /** Ein Schritt: vier Schattenkarten, Boden, Punkte. Liefert false, wenn der Lauf fertig ist. */
  step(scene: THREE.Scene, store: LightStore): boolean {
    if (store.step >= this.steps) return false;
    const { gl, u } = this;
    const auto = gl.autoClear;
    gl.autoClear = false;
    scene.updateMatrixWorld();
    const four = this.rays[store.step]!;
    const half = this.size / 2;
    const old = scene.overrideMaterial;
    scene.overrideMaterial = this.open ? this.depthCut : this.depth;
    const t = this.map;
    t.scissorTest = false;
    t.viewport.set(0, 0, this.size, this.size);
    gl.setRenderTarget(t);
    gl.clear(false, true, false);
    four.forEach((r, i) => {
      this.aim(r.dir, u.uLightMat.value[i]!);
      t.viewport.set((i & 1) * half, (i >> 1) * half, half, half);
      t.scissor.copy(t.viewport);
      t.scissorTest = true;
      gl.setRenderTarget(t);
      gl.render(scene, this.cam);
      u.uLightDir.value[i]!.copy(r.dir);
      u.uLightRad.value[i]!.set(r.rad.x, r.rad.y, r.rad.z, r.omega * this.steps);
    });
    scene.overrideMaterial = old;
    // freier Boden mit genau den bisher benutzten Lichtern: der Rand der Schattenkarte bleibt unsichtbar
    const now = new THREE.Vector3();
    for (const r of four) if (r.dir.z > 0) now.addScaledVector(r.rad, r.omega * this.steps * r.dir.z);
    const k = 1 / (store.step + 1);
    if (store.step === 0) store.open.copy(now);
    else store.open.lerp(now, k);

    u.uFloor.value = null;
    this.floorMat.blendAlpha = k;
    gl.setRenderTarget(store.floor);
    gl.render(this.floorScene, this.bakeCam0);
    u.uFloor.value = store.floor.texture;
    u.uFloorOpen.value.copy(store.open);
    u.uBakeSize.value.set(store.points.width, store.points.height);
    for (const m of this.mats) m.blendAlpha = k;
    gl.setRenderTarget(store.points);
    gl.render(scene, this.bakeCam);
    store.step++;
    gl.setRenderTarget(null);
    gl.autoClear = auto;
    return store.step < this.steps;
  }
  private readonly bakeCam0 = new THREE.Camera();

  dispose() {
    this.map.dispose();
    this.map.depthTexture?.dispose();
    this.depth.dispose();
    this.depthCut.dispose();
    this.floorMat.dispose();
  }
}
