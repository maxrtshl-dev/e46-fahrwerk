// Drehbare Bühne: der ganze Wagen aus dem vermessenen Modell, mit gerechneten Rädern.
import * as THREE from "three";
import { paint, type Paint } from "../finishes";
import { outward, wheelMatrix } from "../photoCamera";
import { VERT } from "../shaders";
import { halton, lightUniforms } from "../shot";
import type { StageState, StageWheel } from "../photoStage";
import { buildWheel, disposeWheel, material, neutralCap, spinRim, turning, type PartKit } from "../wheelModel";
import type { Axle, BodyModel } from "./body";
import { BodyCut, cutPlane, disposeCaps, FILL, NO_CUT, radial, wheelCaps, type CutSpec, type LineUniforms, type Side } from "./cut";
import { bindStore, LAYER, LightRig, LightStore, storeUniforms } from "./light";
import type { Detail } from "./orbit";
import { asphaltMap, bindPlace, placeData, PLACES, placeUniforms, type Place, type PlaceId } from "./place";
import type { Scenery } from "./scenery";
import { BACK_FRAG, BACK_VERT, CAR_FRAG, GLASS_FRAG, OUT_FRAG, OUT_VERT } from "./shaders";

export type { CutSpec, Side } from "./cut";
export const AXLES: Axle[] = ["front", "rear"];
export const FORWARD = new THREE.Vector3(1, 0, 0);
const SIDES: Side[] = ["right", "left"];
const sign = (s: Side): -1 | 1 => (s === "right" ? -1 : 1);

/** Seitliche Lage der Radlaufkante ab Radanlagefläche, mm. */
export interface CarStageState extends StageState {
  fenderFront: number;
  fenderRear: number;
  /** Lage je Rad zur Karosserie unter Last (Federn, Wanken); fehlt sie, gilt der Stand. */
  poses?: Record<Axle, Record<Side, WheelPlace>>;
}

export interface WheelPlace {
  /** Radmitte → Radlaufkante oben. */
  height: number;
  /** Radlaufkante oben, seitlich ab Radanlagefläche. */
  edge: number;
  /** Sturz zur Karosserie. */
  camberDeg: number;
}

export interface OrbitView {
  /** Azimut in Grad: 0 = von vorn, −90 = rechte Seite, 180 = von hinten. */
  az: number;
  el: number;
  distance: number;
  target: [number, number, number];
  /** Bildwinkel senkrecht, Grad. */
  fov: number;
  /** Verschiebung der Bildmitte in Bruchteilen der Bildgröße (Platz für Bedienflächen). */
  shift: [number, number];
}

const LACK = paint([0.52, 0.528, 0.54], 0.82, 0.42, 1, 0.035, 0.02);
const P = (r: number, g: number, b: number, metal: number, rough: number, coat = 0, flake = 0, cr = 0.05): Paint => paint([r, g, b], metal, rough, coat, flake, cr);
/** Plaketten sind matter als die Nabenkappe, sonst spiegelt auf der Haube nur der Himmel. */
const BADGE = P(0.02, 0.02, 0.022, 0, 0.5, 0.22, 0, 0.3);
/** Oberflächen der Karosserieteile. */
const SURFACE: Record<string, { paint: Paint; kind?: number; tread?: THREE.Vector4; map?: THREE.Vector4 }> = {
  lack: { paint: LACK },
  schwarz: { paint: P(0.014, 0.014, 0.015, 0, 0.5) },
  schwarzglas: { paint: P(0.006, 0.006, 0.007, 0, 0.3, 1, 0, 0.02) },
  gummi: { paint: P(0.013, 0.013, 0.014, 0, 0.72) },
  gitter: { paint: P(0.05, 0.051, 0.054, 0, 0.5) },
  chrom: { paint: P(0.78, 0.785, 0.79, 1, 0.09) },
  silber: { paint: P(0.42, 0.425, 0.43, 0.9, 0.34) },
  // Scheinwerfer: Kunststoff zwischen den Lampen, Trichter zur Linse, Fernlichtschale in Streifen, geriffelter Blinker
  gehaeuse: { paint: P(0.022, 0.0225, 0.024, 0, 0.35, 0.7, 0, 0.1) },
  reflektor: { paint: P(0.7, 0.71, 0.72, 1, 0.14) },
  trichter: { paint: P(0.5, 0.505, 0.51, 1, 0.24) },
  nebelspiegel: { paint: P(0.6, 0.605, 0.61, 1, 0.16), kind: 10 },
  fernschale: { paint: P(0.62, 0.63, 0.64, 1, 0.1), kind: 8, tread: new THREE.Vector4(19, -0.3, 31, -0.2) },
  blinkerglas: { paint: P(0.6, 0.605, 0.61, 0.9, 0.2, 1, 0, 0.03), kind: 8, tread: new THREE.Vector4(11, 0.22, 4.6, 0.24), map: new THREE.Vector4(394, -725, 576, 22) },
  // Plaketten auf Haube und Klappe: Bild aus dem eigenen Foto, sonst ohne Zeichen
  plakette_v: { paint: BADGE, kind: 9 },
  plakette_h: { paint: BADGE, kind: 9 },
  spiegelglas: { paint: P(0.72, 0.75, 0.77, 1, 0.03) },
  weiss: { paint: P(0.62, 0.62, 0.6, 0, 0.45, 0.3) },
  rueckrot: { paint: P(0.4, 0.006, 0.011, 0.82, 0.3, 1, 0, 0.02), kind: 7 },
  rueckklar: { paint: P(0.66, 0.66, 0.67, 0.85, 0.26, 1, 0, 0.02), kind: 7 },
  // Innen kommt nur an, was die getönten Scheiben durchlassen
  innen: { paint: P(0.009, 0.009, 0.0095, 0, 0.75) },
  leder: { paint: P(0.009, 0.0089, 0.0088, 0, 0.5) },
  himmel: { paint: P(0.05, 0.049, 0.047, 0, 0.9) },
  unten: { paint: P(0.012, 0.012, 0.012, 0, 0.9) },
  radhaus: { paint: P(0.011, 0.011, 0.012, 0, 0.88) },
};
/** Reflektorschalen der Rückleuchten, mm: Lage der Klappenfuge und Breite innen/außen, Unterkante und Höhe je Reihe. */
const LAMP = { along: new THREE.Vector4(2065.2, 70, 94, 0), rows: new THREE.Vector4(638, 66, 0, 0) };
/** Durchsichtige Teile: Tönung (linear), Deckung bei senkrechtem Blick, Glanz. */
const GLASS: Record<string, [number, number, number, number, number]> = {
  glas: [0.004, 0.005, 0.0048, 0.32, 1],
  linse: [0.02, 0.021, 0.022, 0.25, 1],
  klar: [0.02, 0.0205, 0.021, 0.05, 0.8],
};

/** Ton der Flächen, auf die man durch den Schnitt von innen schaut. */
const INSIDE = { body: FILL, wheel: [0.012, 0.012, 0.013] } as const;
/** Innenflächen der Karosserie, die im Schnitt als gefüllt gelten. */
const FILLED = new Set(["unten"]);

interface WheelUnit {
  axle: Axle;
  side: Side;
  group: THREE.Group;
  /** Schnittebene im Bild und im Schattenlauf. */
  cut: { value: THREE.Vector4 };
  light: THREE.Vector4;
  /** Gefüllte Schnittflächen, solange der Wagen offen ist. */
  caps: THREE.Group | null;
  capKey: string;
  line: LineUniforms;
}
/** Vier Räder mit ihrem Platz im Lichtspeicher. */
interface WheelSet {
  key: string;
  units: WheelUnit[];
  from: number;
  count: number;
}

export interface CarStageOptions {
  /** Schritte des Lichtlaufs (je vier Lichter). */
  steps?: number;
  /** Kantenlänge einer Schattenkarte. */
  shadow?: number;
  floor?: number;
  samples?: number;
  /** Feinheit der Räder, 1 = wie in der Fotobühne. */
  detail?: number;
  /** Ab so vielen Schritten wird ein neuer Stand gezeigt. */
  showAfter?: number;
  /** Bilder für die Kantenglättung im Stand. */
  still?: number;
  /** Größe des Spiegelbilds im Boden, Bruchteil des Bildes; 0 = ohne. */
  mirror?: number;
  place?: PlaceId;
  /** Echte Umgebung aus Fotos für „Draußen“. */
  scenery?: Scenery | null;
}

/** Radteile für die Bühne ausdünnen; das Innere des Reifens sieht hier niemand. */
const SLIM: PartKit["slim"] = {
  face: { error: 0.2, normal: 0.035, wave: 60 },
  barrel: { error: 0.25, normal: 0.05, wave: 90 },
  lip: { error: 0.15, normal: 0.035, wave: 90 },
  back: { error: 0.4, normal: 0.08, wave: 120 },
  bolts: { error: 0.2, normal: 0.12, wave: 40 },
  tireOuter: { error: 0.3, normal: 0.04, wave: 90, uv: [0.004, 0.4] },
  tireTread: { error: 0.3, normal: 0.05, wave: 90, uv: [0.004, 0.4] },
  tireInner: null,
};

const wheelKey = (w: StageWheel) => JSON.stringify([w, null]);

export class CarStage {
  private readonly scene = new THREE.Scene();
  private readonly body = new THREE.Group();
  private readonly cam = new THREE.PerspectiveCamera(28, 1, 200, 40000);
  private readonly store = storeUniforms();
  private readonly at = placeUniforms();
  private readonly shared;
  private readonly rig: LightRig;
  private readonly kit: PartKit;
  private env: THREE.WebGLRenderTarget | null = null;
  private readonly grain = asphaltMap();
  /** Der Wagen von unten durch den Boden gesehen: sein Spiegelbild. */
  private mirror: THREE.WebGLRenderTarget | null = null;
  private readonly mirrorCam = new THREE.PerspectiveCamera();
  site: PlaceId;
  private spot: Place = PLACES.draussen;
  private shown: LightStore | null = null;
  private work: LightStore | null = null;
  private wheels: WheelSet | null = null;
  private next: WheelSet | null = null;
  private state: CarStageState | null = null;
  private relight = false;
  private cap: THREE.Texture | null = null;
  private badges: THREE.RawShaderMaterial[] = [];
  private hdr: THREE.WebGLRenderTarget;
  private acc: THREE.WebGLRenderTarget;
  private stillN = 0;
  private drawn = false;
  private readonly back: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  private readonly out: { scene: THREE.Scene; mat: THREE.RawShaderMaterial };
  private readonly mix: { scene: THREE.Scene; mat: THREE.RawShaderMaterial };
  private readonly quadCam = new THREE.Camera();
  private readonly projection = new THREE.Matrix4();
  private readonly o: Required<CarStageOptions>;
  private view: OrbitView = { az: -40, el: 10, distance: 7000, target: [-1362, 0, 520], fov: 26, shift: [0, 0] };
  /** Etwas hat sich geändert, das ein neues Bild braucht. */
  dirty = true;
  /** Bildpunkte des Speichers je Bildschirmpunkt; hält feine Linien gleich breit. */
  pixel = 1;
  private cut: CutSpec | null = null;
  private slide = 0;
  /** Lage der Ebene beim letzten Umriss. */
  private cutAt = -1;
  /** Schnitt, für den das Licht gerechnet wird; beim Schließen schon wieder keiner. */
  lightCut: CutSpec | null = null;
  private readonly bodyCut = { value: NO_CUT() };
  private readonly bodyLight = NO_CUT();
  private readonly line: LineUniforms = { uN: { value: new THREE.Vector3(1, 0, 0) }, uPx: { value: new THREE.Vector2(0.001, 0.6) } };
  private readonly section = new BodyCut(this.line);
  /** Auflösung in Bewegung, Bruchteil der vollen; im Stand immer voll. */
  scale = 1;
  private lowRes = false;

  constructor(
    private gl: THREE.WebGLRenderer,
    readonly model: BodyModel,
    o: CarStageOptions = {},
  ) {
    this.o = { steps: 40, shadow: 1024, floor: 896, samples: 4, detail: 0.55, showAfter: 8, still: 16, mirror: 0.36, place: "draussen", scenery: null, ...o };
    this.site = this.o.place;
    this.shared = { ...lightUniforms(), ...this.store, ...this.at };
    this.kit = { uniforms: this.shared, fragment: CAR_FRAG, defines: { BAKED: 1 }, slim: SLIM };
    const cells = this.enter(this.site);
    this.rig = new LightRig(gl, this.o.steps, this.o.shadow, cells, this.at);
    this.scene.add(this.body);
    this.body.matrixAutoUpdate = false;
    this.makeBody();
    this.scene.add(this.section.group);

    const quad = new THREE.PlaneGeometry(2, 2);
    this.back = new THREE.Mesh(
      quad,
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: BACK_VERT,
        fragmentShader: BACK_FRAG,
        uniforms: {
          ...this.shared,
          uUnproject: { value: new THREE.Matrix4() },
          uBackLow: { value: new THREE.Vector3() },
          uBackHigh: { value: new THREE.Vector3() },
          uBack: { value: new THREE.Vector4() },
          uRim: { value: new THREE.Vector3() },
          uReach: { value: 1 },
          uGround: { value: new THREE.Vector3() },
          uGrain: { value: this.grain },
          uMirror: { value: null as THREE.Texture | null },
          uMirrorMat: { value: new THREE.Matrix4() },
          uMirrorPx: { value: 1 },
        },
        // Nach allem Undurchsichtigen, vor den Scheiben: so rechnet niemand Landschaft hinter dem Wagen
        depthWrite: false,
      }),
    );
    this.back.frustumCulled = false;
    this.back.renderOrder = 5;
    this.scene.add(this.back);

    const full = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) => {
      const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: OUT_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...extra });
      const m = new THREE.Mesh(quad, mat);
      m.frustumCulled = false;
      const scene = new THREE.Scene();
      scene.add(m);
      return { scene, mat };
    };
    this.out = full(OUT_FRAG, { uCol: { value: null }, uExposure: { value: 1.0 }, uPart: { value: 1 } });
    this.mix = full(`precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uCol; void main() { o = vec4(texture(uCol, vUv).rgb, 1.0); }`, { uCol: { value: null } }, {
      blending: THREE.CustomBlending,
      blendSrc: THREE.ConstantAlphaFactor,
      blendDst: THREE.OneMinusConstantAlphaFactor,
    });
    const rt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false } as const;
    this.hdr = new THREE.WebGLRenderTarget(4, 4, { ...rt, samples: this.o.samples, depthBuffer: true, stencilBuffer: true });
    this.acc = new THREE.WebGLRenderTarget(4, 4, { ...rt, depthBuffer: false });
    if (this.o.mirror > 0) this.mirror = new THREE.WebGLRenderTarget(4, 4, { ...rt, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: true, stencilBuffer: true });
    this.dress();
  }

  /** Umgebung aufbauen: scharfe Karte, geglättete Karte für raue Flächen, Zellen für die Lichtproben. */
  private enter(id: PlaceId): Float32Array {
    const real = id === "draussen" ? this.o.scenery : null;
    const p = (this.spot = real?.place ?? PLACES[id]);
    const d = placeData(p);
    const pm = new THREE.PMREMGenerator(this.gl);
    this.env?.dispose();
    this.env = pm.fromEquirectangular(d.map);
    pm.dispose();
    this.at.uSky.value?.dispose();
    bindPlace(this.at, p, d, real);
    this.shared.uEnv.value = this.env.texture;
    this.shared.uEnvLod.value = Math.log2(this.env.width) - 3;
    return d.cells;
  }
  /** Boden und Hintergrund passend zum Ort. */
  private dress() {
    const p = this.spot;
    const u = this.back.material.uniforms;
    u.uBackLow!.value.set(...(p.backdrop?.[0] ?? [0, 0, 0]));
    u.uBackHigh!.value.set(...(p.backdrop?.[1] ?? [0, 0, 0]));
    u.uBack!.value.set(p.backdrop ? 1 : 0, p.bokeh, 0, 0);
    u.uRim!.value.set(...p.rim);
    u.uReach!.value = p.reach;
    u.uGround!.value.set(p.ground.grain, p.ground.film, p.ground.rough);
    this.out.mat.uniforms.uExposure!.value = p.exposure;
  }
  setPlace(id: PlaceId) {
    if (id === this.site) return;
    this.site = id;
    this.rig.setSky(this.enter(id));
    this.dress();
    this.relight = this.dirty = true;
  }

  private geometry(ab: number, n: number): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", this.model.position);
    g.setAttribute("normal", this.model.normal);
    g.setAttribute("near", this.model.near);
    g.setIndex(this.model.index);
    g.setDrawRange(ab, n);
    return g;
  }

  private makeBody() {
    const cutU = { uCut: this.bodyCut };
    const kit: PartKit = { ...this.kit, uniforms: { ...this.shared, ...cutU }, defines: { BAKED: 1, NEAR: 1 } };
    let opaque = 0;
    for (const g of this.model.groups) {
      const glass = GLASS[g.stoff];
      let mat: THREE.RawShaderMaterial;
      if (glass) {
        mat = new THREE.RawShaderMaterial({
          glslVersion: THREE.GLSL3,
          vertexShader: VERT,
          fragmentShader: GLASS_FRAG,
          defines: { BAKED: 1, NEAR: 1 },
          uniforms: { ...this.shared, ...cutU, uTurn: { value: new THREE.Matrix3() }, uBakeAt: { value: 0 }, uGlass: { value: new THREE.Vector4(...(glass.slice(0, 4) as [number, number, number, number])) }, uGloss: { value: glass[4] } },
          transparent: true,
          depthWrite: false,
          blending: THREE.CustomBlending,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneMinusSrcAlphaFactor,
        });
      } else {
        const s = SURFACE[g.stoff] ?? SURFACE.schwarz!;
        mat = material(kit, s.paint, {
          uKind: s.kind ?? 0,
          uOwn: g.stoff === "lack" ? 1 : 0,
          uCutTone: new THREE.Vector4(...INSIDE.body, FILLED.has(g.stoff) ? 1 : 0),
          ...(s.kind === 7 && { uTread: LAMP.along, uPhotoMap: LAMP.rows }),
          ...(s.tread && { uTread: s.tread }),
          ...(s.map && { uPhotoMap: s.map }),
          ...(s.kind === 9 && { ...this.badgeFrame(g.ab, g.n), uPhoto: this.cap ?? neutralCap() }),
        });
        if (s.kind === 9) this.badges.push(mat);
        mat.side = g.stoff === "gitter" ? THREE.DoubleSide : THREE.FrontSide;
        opaque = Math.max(opaque, g.ab + g.n);
      }
      const m = turning(new THREE.Mesh(this.geometry(g.ab, g.n), mat), mat);
      m.name = g.stoff;
      if (glass) m.renderOrder = 10;
      this.body.add(m);
    }
    // Schattenwerfer: alles Undurchsichtige in einem Zug
    const cast = new THREE.Mesh(this.geometry(0, opaque), new THREE.MeshBasicMaterial());
    cast.layers.set(LAYER.cast);
    turning(cast, cast.material as unknown as THREE.RawShaderMaterial);
    cast.userData.cut = this.bodyLight;
    this.body.add(cast);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute("position", this.model.position);
    pg.setAttribute("normal", this.model.normal);
    const pm = this.rig.pointMaterial(0);
    const pts = turning(new THREE.Points(pg, pm), pm);
    pts.layers.set(LAYER.bake);
    this.body.add(pts);
  }

  /** Mitte, Hochrichtung und Maßstab einer Plakette aus ihrem Netz. */
  private badgeFrame(ab: number, n: number) {
    const { position: p, normal: q, index } = this.model;
    const [at, up] = [new THREE.Vector3(), new THREE.Vector3()];
    let r = 0;
    for (let i = ab; i < ab + n; i++) {
      const v = index.getX(i);
      at.add(new THREE.Vector3().fromBufferAttribute(p, v));
      up.add(new THREE.Vector3().fromBufferAttribute(q, v));
    }
    at.divideScalar(n);
    for (let i = ab; i < ab + n; i++) r = Math.max(r, new THREE.Vector3().fromBufferAttribute(p, index.getX(i)).distanceTo(at));
    const l = Math.hypot(up.x, up.z) * Math.sign(up.x);
    return { uTread: new THREE.Vector4(at.x, at.z, -up.z / l, up.x / l), uPhotoMap: new THREE.Vector4(1 / (2 * r), Math.sign(up.x), 1, 1) };
  }

  setCap(t: THREE.Texture | null) {
    this.cap = t;
    for (const m of this.badges) m.uniforms.uPhoto!.value = t ?? neutralCap();
    if (this.state) {
      const s = this.state;
      this.state = null;
      if (this.wheels) this.wheels.key = "";
      this.setState(s);
    }
  }

  /** quick: nur Lage übernehmen (während des Ziehens), Räder und Licht bleiben vorerst. */
  setState(s: CarStageState, quick = false) {
    this.state = s;
    this.place();
    this.dirty = true;
    if (quick) return;
    const key = wheelKey(s.front) + wheelKey(s.rear);
    if (this.wheels?.key !== key && this.next?.key !== key) {
      this.drop(this.next);
      this.next = this.makeWheels(s, key);
      this.place();
    } else if (this.wheels?.key === key && this.next) {
      this.drop(this.next);
      this.next = null;
    }
    this.relight = true;
  }

  /** Welche Schnitte gerade im Bild sind. slide: Ebene steht noch so viele mm vor ihrer Endlage. */
  setCut(c: CutSpec | null, slide = 0, light: CutSpec | null = c) {
    const same = (a: CutSpec | null, b: CutSpec | null) => a === b || (!!a && !!b && a.axle === b.axle && a.side === b.side && a.angle === b.angle);
    const [was, lit] = [this.cut, this.lightCut];
    this.cut = c;
    this.slide = slide;
    this.lightCut = light;
    if (!was !== !c) this.openUp(!!c);
    this.placeCut(!same(was, c));
    if (!same(lit, light)) this.relight = true;
    this.dirty = true;
  }
  /** So weit muss die Ebene fahren, bis sie ganz vor dem Wagen steht. */
  cutReach(c: CutSpec): number {
    if (!this.state) return 0;
    const p = cutPlane(this.hub(c.axle, c.side), this.axis(c.axle, c.side), c, new THREE.Vector4());
    let far = 0;
    for (const x of [-3730, 775]) for (const y of [-880, 880]) for (const z of [0, 1390]) far = Math.max(far, x * p.x + y * p.y + z * p.z - p.w);
    return far;
  }

  /** Zeigt der Schnitt zur Kamera? 1 = genau darauf, 0 = von der Kante, negativ = von hinten. */
  facing(az: number, el: number): number {
    const n = this.bodyCut.value;
    const [a, e] = [(az * Math.PI) / 180, (el * Math.PI) / 180];
    return this.cut ? n.x * Math.cos(e) * Math.cos(a) + n.y * Math.cos(e) * Math.sin(a) + n.z * Math.sin(e) : 0;
  }

  /** Blick auf den Schnitt: Ausschnitt um Reifenschulter und Radlauf, fast senkrecht auf die Ebene. */
  cutView(c: CutSpec): { az: number; el: number; detail: Detail } {
    const [h, out] = [this.hub(c.axle, c.side), this.axis(c.axle, c.side)];
    const r = radial(out, c.angle);
    const p = cutPlane(h, out, c, new THREE.Vector4());
    const at = (a: number, d: number): [number, number, number] => h.clone().addScaledVector(out, a).addScaledVector(r, d).toArray();
    const tilt = (Math.asin(Math.max(-1, Math.min(1, p.z))) * 180) / Math.PI;
    return {
      az: sign(c.side) * 14,
      el: Math.min(58, Math.max(3, tilt * 0.9 + 4)),
      detail: { center: at(6, 300), box: [at(-172, 185), at(-172, 418), at(188, 185), at(188, 418)] },
    };
  }

  private openUp(on: boolean) {
    const each = (o: THREE.Object3D) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.RawShaderMaterial;
      if (!m.uniforms?.uCut) return;
      if (on) m.defines.CUT = 1;
      else delete m.defines.CUT;
      // Außenhaut ist sonst einseitig: im Schnitt braucht es auch ihre Rückseite
      if (m.uniforms.uKind && o.parent === this.body) m.side = on || o.name === "gitter" ? THREE.DoubleSide : THREE.FrontSide;
      m.needsUpdate = true;
    };
    this.body.traverse(each);
    for (const w of [this.wheels, this.next]) for (const u of w?.units ?? []) u.group.traverse(each);
    this.section.group.visible = on;
  }

  private axis(axle: Axle, side: Side): THREE.Vector3 {
    const lean = (this.roll * 180) / Math.PI;
    return outward(sign(side), this.pose(axle, side).camberDeg + (side === "right" ? lean : -lean), 0);
  }

  /** Ebenen an die Radachse legen, Schnittkanten und Schnittflächen nachziehen. */
  private placeCut(rebuild = true) {
    if (!this.state) return;
    const planes = (c: CutSpec | null, slide: number, body: THREE.Vector4, unit: (u: WheelUnit) => THREE.Vector4) => {
      if (c) cutPlane(this.hub(c.axle, c.side), this.axis(c.axle, c.side), c, body).w += slide;
      else body.set(0, 0, 0, 1);
      for (const w of [this.wheels, this.next])
        for (const u of w?.units ?? []) {
          if (c && u.axle === c.axle) cutPlane(this.hub(u.axle, u.side), this.axis(u.axle, u.side), { ...c, side: u.side }, unit(u)).w += slide;
          else unit(u).copy(body);
        }
    };
    planes(this.lightCut, 0, this.bodyLight, (u) => u.light);
    planes(this.cut, this.slide, this.bodyCut.value, (u) => u.cut.value);
    const c = this.cut;
    if (!c) {
      for (const w of [this.wheels, this.next]) for (const u of w?.units ?? []) this.dropCaps(u);
      return;
    }
    const p = this.bodyCut.value;
    this.line.uN.value.set(p.x, p.y, p.z);
    if (rebuild || this.slide !== this.cutAt) this.section.update(this.model, this.body.matrix, p, this.hub(c.axle, c.side), radial(this.axis(c.axle, c.side), c.angle));
    this.cutAt = this.slide;
    for (const u of this.wheels?.units ?? []) {
      if (u.axle !== c.axle) {
        this.dropCaps(u);
        continue;
      }
      const w = this.state[u.axle];
      const key = JSON.stringify([w.design, w.tire, w.et, w.spacer, w.staticRadius, w.discRadius, c.angle]);
      if (u.capKey !== key) {
        this.dropCaps(u);
        u.caps = wheelCaps(w, { ...c, side: u.side }, u.line);
        u.caps.matrixAutoUpdate = false;
        u.capKey = key;
        this.scene.add(u.caps);
      }
      const q = u.cut.value;
      u.line.uN.value.set(q.x, q.y, q.z);
      u.caps!.matrix.copy(u.group.matrix);
      u.caps!.matrixWorldNeedsUpdate = true;
      u.caps!.visible = Math.abs(this.slide) < 0.5;
    }
  }
  private dropCaps(u: WheelUnit) {
    if (u.caps) {
      this.scene.remove(u.caps);
      disposeCaps(u.caps);
    }
    u.caps = null;
    u.capKey = "";
  }

  private drop(w: WheelSet | null) {
    if (!w) return;
    for (const u of w.units) {
      this.dropCaps(u);
      this.scene.remove(u.group);
      u.group.traverse((o) => {
        if (o instanceof THREE.Points) (o.material as THREE.Material).dispose();
      });
      disposeWheel(u.group);
    }
  }

  private makeWheels(s: CarStageState, key: string): WheelSet {
    const from = this.model.count;
    let at = from;
    const units: WheelUnit[] = [];
    for (const axle of AXLES)
      for (const side of SIDES) {
        const cut = { value: NO_CUT() };
        const light = NO_CUT();
        const kit: PartKit = { ...this.kit, uniforms: { ...this.shared, uCut: cut, uCutTone: { value: new THREE.Vector4(...INSIDE.wheel, 0) } }, defines: this.cut ? { BAKED: 1, CUT: 1 } : { BAKED: 1 } };
        const g = buildWheel({ ...s[axle], detail: this.o.detail }, this.shared, this.cap, kit);
        g.matrixAutoUpdate = false;
        spinRim(g, axle === "front" ? 0.18 : -0.34);
        const parts: THREE.Mesh[] = [];
        g.traverse((o) => {
          if (o instanceof THREE.Mesh) parts.push(o);
        });
        for (const m of parts) {
          (m.material as THREE.RawShaderMaterial).uniforms.uBakeAt!.value = at;
          const pg = new THREE.BufferGeometry();
          pg.setAttribute("position", (m.geometry as THREE.BufferGeometry).getAttribute("position"));
          pg.setAttribute("normal", (m.geometry as THREE.BufferGeometry).getAttribute("normal"));
          const pm = this.rig.pointMaterial(at);
          const pts = turning(new THREE.Points(pg, pm), pm);
          m.add(pts);
          m.userData.cut = light;
          at += pg.getAttribute("position").count;
        }
        this.scene.add(g);
        units.push({ axle, side, group: g, cut, light, caps: null, capKey: "", line: { uN: { value: new THREE.Vector3() }, uPx: this.line.uPx } });
      }
    const set: WheelSet = { key, units, from, count: at - from };
    this.role(set, false, true);
    return set;
  }

  /** Wer ist sichtbar, wer wirft Schatten und bekommt Licht gerechnet? */
  private role(w: WheelSet, view: boolean, light: boolean) {
    for (const u of w.units)
      u.group.traverse((o) => {
        if (o instanceof THREE.Points) o.layers.mask = light ? 1 << LAYER.bake : 0;
        else if (o instanceof THREE.Mesh) o.layers.mask = (view ? 1 << LAYER.view : 0) | (light ? 1 << LAYER.cast : 0);
      });
  }

  /** Höhe der Radlaufkante über der Radmitte im Modell und ihre seitliche Lage. */
  private archTop(axle: Axle): { y: number; z: number } {
    const a = this.model.arch[axle];
    let best = a.kante[0]!;
    for (const p of a.kante) if (Math.abs(p[0] - a.mitte[0]) < Math.abs(best[0] - a.mitte[0]) && p[2] > a.mitte[1]) best = p;
    return { y: best[1], z: best[2] };
  }

  /** Karosserie auf Höhe stellen, Räder an die Nabe. */
  private place() {
    const s = this.state;
    if (!s) return;
    // Radmitten im System der Karosserie: Ihre Verbindung je Achse liegt in der Welt waagerecht
    const seat = (axle: Axle) => {
      const top = this.archTop(axle);
      const out = Math.abs(top.y);
      const [a, b] = [this.pose(axle, "right"), this.pose(axle, "left")];
      const [yr, zr, yl, zl] = [a.edge - out, top.z - a.height, out - b.edge, top.z - b.height];
      return { y: (yr + yl) / 2, z: (zr + zl) / 2, half: Math.hypot(yl - yr, zl - zr) / 2, roll: Math.atan2(zr - zl, yl - yr) };
    };
    const [f, r] = [seat("front"), seat("rear")];
    this.half = { front: f.half, rear: r.half };
    this.roll = (f.roll + r.roll) / 2;
    const base = this.model.arch.front.mitte[0] - this.model.arch.rear.mitte[0];
    const up = (r.y - f.y) * Math.sin(this.roll) + (r.z - f.z) * Math.cos(this.roll);
    const pitch = Math.asin((s.rear.staticRadius - s.front.staticRadius) / Math.hypot(base, up)) - Math.atan2(up, base);
    this.body.matrix
      .makeTranslation(0, 0, s.front.staticRadius)
      .multiply(new THREE.Matrix4().makeRotationY(pitch))
      .multiply(new THREE.Matrix4().makeRotationX(this.roll))
      .multiply(new THREE.Matrix4().makeTranslation(0, -f.y, -f.z));
    for (const w of [this.wheels, this.next])
      for (const u of w?.units ?? []) {
        u.group.matrix.copy(wheelMatrix(this.hub(u.axle, u.side), this.axis(u.axle, u.side)));
        u.group.matrixWorldNeedsUpdate = true;
      }
    this.body.matrixWorldNeedsUpdate = true;
    if (this.cut || this.lightCut) this.placeCut();
  }

  private pose(axle: Axle, side: Side): WheelPlace {
    const s = this.state!;
    if (s.poses) return s.poses[axle][side];
    return axle === "front" ? { height: s.heightFront, edge: s.fenderFront, camberDeg: s.front.camberDeg } : { height: s.heightRear, edge: s.fenderRear, camberDeg: s.rear.camberDeg };
  }
  /** Halbe Spur an den Radanlageflächen und Wankwinkel (rad, + = nach rechts geneigt). */
  private half: Record<Axle, number> = { front: 0, rear: 0 };
  private roll = 0;

  /** Mitte der Radanlagefläche. */
  private hub(axle: Axle, side: Side): THREE.Vector3 {
    return new THREE.Vector3(this.model.arch[axle].mitte[0], sign(side) * this.half[axle], this.state![axle].staticRadius);
  }

  /** Punkt aus der Radhaus-Rechnung (x nach vorn, y nach außen ab Radanlagefläche, z ab Radmitte) in der Welt. */
  fromHub(axle: Axle, side: Side, v: readonly [number, number, number]): THREE.Vector3 {
    return new THREE.Vector3(v[0], sign(side) * v[1], v[2]).applyAxisAngle(FORWARD, this.roll).add(this.hub(axle, side));
  }

  /** Radmitte in der Ebene des Felgenhorns außen. */
  wheelCenter(axle: Axle, side: Side): THREE.Vector3 {
    const s = this.state!;
    const w = s[axle];
    const out = (w.tire.rimJ * 25.4) / 2 + 12.5 - w.et + w.spacer;
    return this.hub(axle, side).addScaledVector(this.axis(axle, side), out);
  }

  /** Radlaufkante an der Stelle a (Grad, 90 = oben) in der Welt. */
  archPoint(axle: Axle, side: Side, deg = 90): THREE.Vector3 {
    const a = this.model.arch[axle];
    let best = a.kante[0]!;
    let gap = 1e9;
    for (const p of a.kante) {
      const d = Math.abs(((Math.atan2(p[2] - a.mitte[1], p[0] - a.mitte[0]) * 180) / Math.PI - deg + 540) % 360 - 180);
      if (d < gap) [gap, best] = [d, p];
    }
    return new THREE.Vector3(best[0], side === "right" ? best[1] : -best[1], best[2]).applyMatrix4(this.body.matrix);
  }

  setSize(w: number, h: number) {
    if (this.hdr.width === w && this.hdr.height === h) return;
    this.hdr.setSize(w, h);
    this.acc.setSize(w, h);
    this.mirror?.setSize(Math.max(8, Math.round(w * this.o.mirror)), Math.max(8, Math.round(h * this.o.mirror)));
    this.dirty = true;
  }
  get width() {
    return this.hdr.width;
  }
  get height() {
    return this.hdr.height;
  }

  setView(v: OrbitView) {
    this.view = v;
    this.dirty = true;
  }

  private aim(jx = 0, jy = 0) {
    const v = this.view;
    const c = this.cam;
    const [a, e] = [(v.az * Math.PI) / 180, (v.el * Math.PI) / 180];
    const t = new THREE.Vector3(...v.target);
    c.up.set(0, 0, 1);
    c.position.set(t.x + v.distance * Math.cos(e) * Math.cos(a), t.y + v.distance * Math.cos(e) * Math.sin(a), Math.max(40, t.z + v.distance * Math.sin(e)));
    c.lookAt(t);
    c.fov = v.fov;
    c.aspect = this.width / this.height;
    c.near = Math.max(30, v.distance * 0.04);
    c.far = 30000;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
    this.projection.makeTranslation(2 * v.shift[0] + (2 * jx) / this.width, 2 * v.shift[1] + (2 * jy) / this.height, 0).multiply(c.projectionMatrix);
    c.projectionMatrix.copy(this.projection);
    c.projectionMatrixInverse.copy(this.projection).invert();
    c.layers.set(LAYER.view);
    this.line.uPx.value.set((2 * Math.tan((v.fov * Math.PI) / 360)) / this.height, 0.55 * this.pixel);
    this.shared.uEye.value.copy(c.position);
    (this.back.material.uniforms.uUnproject!.value as THREE.Matrix4).copy(c.matrixWorld).multiply(c.projectionMatrixInverse);
  }

  /** Spiegelbild im Boden: dieselbe Kamera, an der Bodenebene gespiegelt, sieht den echten Wagen von unten. */
  private reflect() {
    const m = this.mirror;
    const u = this.back.material.uniforms as Record<string, THREE.IUniform>;
    if (!m) return;
    const { gl, view: v, mirrorCam: c } = this;
    const p = this.cam.position;
    c.up.set(0, 0, 1);
    c.position.set(p.x, p.y, -p.z);
    c.lookAt(v.target[0], v.target[1], -v.target[2]);
    c.fov = v.fov;
    c.aspect = this.width / this.height;
    c.near = this.cam.near;
    c.far = this.cam.far;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
    c.projectionMatrix.premultiply(new THREE.Matrix4().makeTranslation(2 * v.shift[0], -2 * v.shift[1], 0));
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.layers.set(LAYER.view);
    const back = (u.uUnproject!.value as THREE.Matrix4).clone();
    u.uUnproject!.value.copy(c.matrixWorld).multiply(c.projectionMatrixInverse);
    u.uMirror!.value = null;
    (u.uBack!.value as THREE.Vector4).w = 0;
    this.shared.uEye.value.copy(c.position);
    gl.setRenderTarget(m);
    gl.clear(true, true, true);
    gl.render(this.scene, c);
    this.shared.uEye.value.copy(p);
    u.uUnproject!.value.copy(back);
    u.uMirror!.value = m.texture;
    u.uMirrorMat!.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    u.uMirrorPx!.value = m.height / 2 / Math.tan((v.fov * Math.PI) / 360);
    (u.uBack!.value as THREE.Vector4).w = 1;
  }

  /** Bildpunkt (0…1, y nach unten) und Entfernung; hinter der Kamera negativ. */
  project(p: THREE.Vector3): [number, number, number] {
    this.aim();
    const q = p.clone().applyMatrix4(this.cam.matrixWorldInverse);
    const depth = -q.z;
    q.applyMatrix4(this.cam.projectionMatrix);
    return [q.x * 0.5 + 0.5, 0.5 - q.y * 0.5, depth];
  }
  get eye(): THREE.Vector3 {
    this.aim();
    return this.cam.position;
  }

  private startLight() {
    this.relight = false;
    const set = this.next ?? this.wheels;
    if (!set) return;
    const need = set.from + set.count;
    // Der gezeigte Speicher bleibt unangetastet, bis der neue weit genug ist
    let store = this.work && this.work !== this.shown ? this.work : null;
    if (store && store.capacity < need) {
      store.dispose();
      store = null;
    }
    store ??= this.spare && this.spare.capacity >= need ? this.spare : new LightStore(need, this.o.floor);
    if (store === this.spare) this.spare = null;
    store.step = 0;
    this.work = store;
    if (this.next && this.wheels) this.role(this.wheels, true, false);
    if (this.next) this.role(this.next, false, true);
    else if (this.wheels) this.role(this.wheels, true, true);
  }
  private spare: LightStore | null = null;

  private showWork() {
    if (!this.work || this.shown === this.work) return;
    this.spare?.dispose();
    this.spare = this.shown;
    this.shown = this.work;
    if (this.next) {
      this.drop(this.wheels);
      this.wheels = this.next;
      this.next = null;
      this.role(this.wheels, true, true);
      if (this.cut) this.placeCut(false);
    }
  }

  get visible() {
    return this.shown !== null;
  }
  /** Fertig gerechnet und geglättet. */
  get settled() {
    return !!this.work && this.work.step >= this.o.steps && !this.relight && this.stillN >= this.o.still;
  }

  /**
   * Ein Bild. moving: die Ansicht dreht sich gerade – dann zählt Tempo.
   * Liefert true, solange noch etwas zu verfeinern ist.
   */
  frame(moving = false, target: THREE.WebGLRenderTarget | null = null): boolean {
    if (!this.state) return false;
    const { gl } = this;
    if (this.relight) {
      this.rig.open = !!this.lightCut;
      this.startLight();
    }
    let lit = false;
    if (this.work && this.work.step < this.o.steps) {
      this.rig.step(this.scene, this.work);
      lit = true;
      if (this.work.step >= Math.min(this.o.showAfter, this.o.steps)) this.showWork();
      if (this.shown === this.work) this.dirty = true;
    }
    if (!this.shown) return true;
    bindStore(this.store, this.shown);
    const auto = gl.autoClear;
    gl.autoClear = false;
    const first = this.dirty || !this.drawn || (this.lowRes && !moving);
    if (first) this.stillN = 0;
    if (moving && this.scale < 1) {
      // In Bewegung zählt Tempo: kleineres Bild, ohne Glättung über mehrere Bilder
      const [w, h] = [Math.round(this.width * this.scale), Math.round(this.height * this.scale)];
      this.aim();
      this.scene.updateMatrixWorld();
      this.reflect();
      this.hdr.viewport.set(0, 0, w, h);
      gl.setRenderTarget(this.hdr);
      gl.clear(true, true, true);
      gl.render(this.scene, this.cam);
      this.hdr.viewport.set(0, 0, this.width, this.height);
      this.lowRes = this.drawn = true;
      this.dirty = false;
    } else if (first || this.stillN < this.o.still) {
      this.lowRes = false;
      const n = this.stillN;
      this.aim(n ? halton(n, 2) - 0.5 : 0, n ? halton(n, 3) - 0.5 : 0);
      this.scene.updateMatrixWorld();
      if (!n) this.reflect();
      (this.back.material.uniforms.uBack!.value as THREE.Vector4).z = n * 0.37;
      gl.setRenderTarget(this.hdr);
      gl.clear(true, true, true);
      gl.render(this.scene, this.cam);
      this.mix.mat.uniforms.uCol!.value = this.hdr.texture;
      this.mix.mat.blendAlpha = 1 / (n + 1);
      gl.setRenderTarget(this.acc);
      gl.render(this.mix.scene, this.quadCam);
      this.stillN = n + 1;
      this.dirty = false;
      this.drawn = true;
    }
    this.out.mat.uniforms.uCol!.value = this.lowRes ? this.hdr.texture : this.acc.texture;
    this.out.mat.uniforms.uPart!.value = this.lowRes ? this.scale : 1;
    gl.setRenderTarget(target);
    gl.render(this.out.scene, this.quadCam);
    gl.autoClear = auto;
    return lit || this.relight || (!moving && this.stillN < this.o.still);
  }

  dispose() {
    this.drop(this.wheels);
    this.drop(this.next);
    for (const s of new Set([this.shown, this.work, this.spare])) s?.dispose();
    this.rig.dispose();
    this.section.dispose();
    this.hdr.dispose();
    this.acc.dispose();
    this.env?.dispose();
    this.at.uSky.value?.dispose();
    this.grain.dispose();
    this.mirror?.dispose();
    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        (o.geometry as THREE.BufferGeometry).dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    this.back.material.dispose();
    this.out.mat.dispose();
    this.mix.mat.dispose();
  }
}
