// Ruhiges, scharfes Bild: Jedes Bild wird um Bruchteile eines Bildpunkts versetzt gerechnet und mit den vorigen
// verrechnet. In Bewegung wandern die vorigen mit der Kamera mit; deshalb darf kleiner gerechnet werden, als
// gezeigt wird, und Türfugen oder Speichenkanten bleiben trotzdem ganze Linien. Im Stand zählen alle Bilder gleich.
import * as THREE from "three";
import { halton } from "../shot";
import { OUT_VERT, TONE_GLSL } from "./shaders";

/** Gewicht des neuen Bilds in Bewegung. */
const FRESH = 0.11;
/** So viele verschiedene Versätze, bevor sie sich wiederholen. */
const PHASES = 24;
/** Ab so vielen Bildern im Stand löst ihr Mittel das mitgewanderte Bild ab. */
const TAKE = [3, 10] as const;

const FOLLOW_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uCol;            // neues Bild, Strahldichte
uniform highp sampler2D uDepth;
uniform sampler2D uOld;            // bisheriges Bild, Anzeigewerte
uniform vec2 uSize;                // genutzter Teil des neuen Bilds, Bildpunkte
uniform vec2 uWhole;               // Größe der Ausgabe
uniform vec2 uShift;               // Versatz der Abtastung, Bildpunkte des neuen Bilds
uniform mat4 uWorld;               // Bild samt Versatz → Welt
uniform mat4 uNow; uniform mat4 uThen;   // Welt → Bild, ohne Versatz: jetzt und beim vorigen Bild
uniform vec3 uFrom;                // Auge
uniform float uExposure;
uniform float uFresh;              // Gewicht des neuen Bilds; 1 = es gibt kein altes
${TONE_GLSL}
vec3 toY(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 toC(vec3 y) { return vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z); }
// Kubisch statt linear: sonst wird das Bild mit jedem Mitwandern weicher
vec3 old(vec2 uv) {
  vec2 p = uv * uWhole, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.0) / uWhole, t12 = (c + w2 / w12) / uWhole, t3 = (c + 2.0) / uWhole;
  vec4 s = vec4(textureLod(uOld, vec2(t12.x, t0.y), 0.0).rgb, 1.0) * (w12.x * w0.y);
  s += vec4(textureLod(uOld, vec2(t0.x, t12.y), 0.0).rgb, 1.0) * (w0.x * w12.y);
  s += vec4(textureLod(uOld, t12, 0.0).rgb, 1.0) * (w12.x * w12.y);
  s += vec4(textureLod(uOld, vec2(t3.x, t12.y), 0.0).rgb, 1.0) * (w3.x * w12.y);
  s += vec4(textureLod(uOld, vec2(t12.x, t3.y), 0.0).rgb, 1.0) * (w12.x * w3.y);
  return max(s.rgb / s.a, 0.0);
}
void main() {
  vec2 x = vUv * uSize, at = x + uShift;
  ivec2 c = ivec2(floor(at)), most = ivec2(uSize) - 1;
  float per = uWhole.x / uSize.x;
  vec3 sum = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0);
  float w = 0.0, wide = 0.0, near = 1.0, best = 0.0;
  ivec2 front = c;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 q = clamp(c + ivec2(i, j), ivec2(0), most);
    vec3 v = toY(tone(texelFetch(uCol, q, 0).rgb * uExposure));
    vec2 d = vec2(c + ivec2(i, j)) + 0.5 - at;
    float k = exp(-2.29 * dot(d, d));
    sum += v * k; w += k;
    // Läuft am Rand des Fensters auf null aus, sonst springen die Grenzen von Block zu Block
    vec2 e = max(1.0 - d * d / 2.25, 0.0);
    float l = e.x * e.x * e.y * e.y;
    m1 += v * l; m2 += v * v * l; wide += l;
    best = max(best, exp(-1.1 * dot(d, d) * per * per));
    float z = texelFetch(uDepth, q, 0).r;
    if (z < near) { near = z; front = q; }
  }
  vec3 now = sum / w;
  if (uFresh >= 1.0) { o = vec4(toC(now), 1.0); return; }
  // Was liegt hier, und wo war es im vorigen Bild?
  vec2 n = (vec2(front) + 0.5) / uSize * 2.0 - 1.0;
  vec4 p = uWorld * vec4(n, near * 2.0 - 1.0, 1.0);
  p /= p.w;
  if (near > 0.99999) {
    vec3 ray = normalize(p.xyz - uFrom);
    p = vec4(uFrom + ray * (ray.z < -1e-3 ? min(uFrom.z / -ray.z, 1.2e5) : 1.2e5), 1.0);
  }
  vec4 a = uNow * p, b = uThen * p;
  vec2 was = vUv + (b.xy / b.w - a.xy / a.w) * 0.5;
  if (any(lessThan(was, vec2(0.0))) || any(greaterThan(was, vec2(1.0)))) { o = vec4(toC(now), 1.0); return; }
  vec3 h = toY(old(was));
  // Altes nur gelten lassen, soweit es zur Nachbarschaft passt: so zieht nichts nach
  m1 /= wide;
  vec3 dev = sqrt(max(m2 / wide - m1 * m1, 0.0)) * REACH + 0.002, r = (h - m1) / dev;
  float far = max(abs(r.x), max(abs(r.y), abs(r.z)));
  if (far > 1.0) h = m1 + (h - m1) / far;
  o = vec4(max(toC(mix(h, now, clamp(uFresh * mix(0.35, 1.0, best), 0.0, 1.0))), 0.0), 1.0);
}`;

const ADD_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uCol;
uniform float uExposure;
${TONE_GLSL}
void main() { o = vec4(clamp(tone(texture(uCol, vUv).rgb * uExposure), 0.0, 1.0), 1.0); }`;

const SHOW_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uA; uniform sampler2D uB;
uniform float uMix;     // Anteil von B
uniform float uCrisp;   // Nachschärfen
uniform vec2 uPx;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 pic(vec2 uv) { return srgb(clamp(mix(textureLod(uA, uv, 0.0).rgb, textureLod(uB, uv, 0.0).rgb, uMix), 0.0, 1.0)); }
void main() {
  vec3 c = pic(vUv);
  if (uCrisp > 0.0) {
    vec3 n = pic(vUv + vec2(0.0, uPx.y)), s = pic(vUv - vec2(0.0, uPx.y)), e = pic(vUv + vec2(uPx.x, 0.0)), w = pic(vUv - vec2(uPx.x, 0.0));
    vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
    // Nur so weit, wie die Nachbarn reichen: keine hellen Säume
    c = clamp(c + (c * 4.0 - n - s - e - w) * uCrisp, lo, hi);
  }
  o = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) => {
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: OUT_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...extra });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  m.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(m);
  return { scene, mat };
};

export class Steady {
  /** Hierhin wird jedes Bild gerechnet. */
  readonly target: THREE.WebGLRenderTarget;
  private readonly kept: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly follow;
  private readonly add;
  private readonly show;
  private readonly cam = new THREE.Camera();
  /** Welcher der beiden Speicher das beste ganze Bild hält. */
  private at = 0;
  private empty = true;
  private phase = 0;
  /** Gleich gewichtete Bilder im Stand. */
  count = 0;
  /** Zuletzt genutzte Größe des neuen Bilds. */
  private size = new THREE.Vector2(4, 4);
  readonly jitter = new THREE.Vector2();
  private readonly world = new THREE.Matrix4();
  private readonly now = new THREE.Matrix4();
  private readonly then = new THREE.Matrix4();
  private part = 1;

  constructor(private gl: THREE.WebGLRenderer) {
    const half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false } as const;
    this.target = new THREE.WebGLRenderTarget(4, 4, { ...half, depthBuffer: true, stencilBuffer: true });
    const d = new THREE.DepthTexture(4, 4, THREE.UnsignedInt248Type);
    d.format = THREE.DepthStencilFormat;
    this.target.depthTexture = d;
    const keep = () => new THREE.WebGLRenderTarget(4, 4, { ...half, depthBuffer: false });
    this.kept = [keep(), keep()];
    const v = <T>(value: T) => ({ value });
    this.follow = pass(FOLLOW_FRAG, {
      uCol: v<THREE.Texture>(this.target.texture),
      uDepth: v<THREE.Texture>(d),
      uOld: v<THREE.Texture | null>(null),
      uSize: v(new THREE.Vector2()),
      uWhole: v(new THREE.Vector2()),
      uShift: v(this.jitter),
      uWorld: v(this.world),
      uNow: v(this.now),
      uThen: v(this.then),
      uFrom: v(new THREE.Vector3()),
      uExposure: v(1),
      uFresh: v(1),
    }, { defines: { REACH: "1.3" } });
    this.add = pass(ADD_FRAG, { uCol: v<THREE.Texture>(this.target.texture), uExposure: v(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor });
    this.show = pass(SHOW_FRAG, { uA: v<THREE.Texture | null>(null), uB: v<THREE.Texture | null>(null), uMix: v(0), uCrisp: v(0), uPx: v(new THREE.Vector2()) });
  }

  set exposure(e: number) {
    this.follow.mat.uniforms.uExposure!.value = this.add.mat.uniforms.uExposure!.value = e;
  }
  get width() {
    return this.target.width;
  }
  get height() {
    return this.target.height;
  }
  setSize(w: number, h: number) {
    for (const t of [this.target, ...this.kept]) t.setSize(w, h);
    this.forget();
  }
  /** Nichts vom Bisherigen weiterverwenden. */
  forget() {
    this.empty = true;
    this.count = 0;
  }

  /** Nächstes Bild vorbereiten: Ausschnitt des Speichers und Versatz. still: im Stand, voll aufgelöst. */
  begin(scale: number, still: boolean) {
    this.part = still ? 1 : scale;
    this.size.set(Math.round(this.width * this.part), Math.round(this.height * this.part));
    const n = still ? this.count : (this.phase = (this.phase % PHASES) + 1);
    this.jitter.set(halton(n + 1, 2) - 0.5, halton(n + 1, 3) - 0.5);
    this.target.viewport.set(0, 0, this.size.x, this.size.y);
  }
  /** Breite und Höhe, in der gerade gerechnet wird. */
  get rendered() {
    return this.size;
  }

  /** Fertiges Bild verrechnen; cam trägt den Versatz, plain ist dieselbe Projektion ohne. */
  end(cam: THREE.PerspectiveCamera, plain: THREE.Matrix4, still: boolean) {
    const { gl } = this;
    this.target.viewport.set(0, 0, this.width, this.height);
    const other = this.kept[1 - this.at]!;
    if (still) {
      // Alle Bilder im Stand zählen gleich. Bis genug beisammen sind, bleibt das bisherige zu sehen
      this.add.mat.blendAlpha = 1 / (this.count + 1);
      gl.setRenderTarget(other);
      gl.render(this.add.scene, this.cam);
      this.count++;
    } else {
      // Endet der Stand, ist sein Mittel der beste Anfang
      if (this.count > (TAKE[0] + TAKE[1]) / 2) this.at = 1 - this.at;
      this.count = 0;
      this.now.multiplyMatrices(plain, cam.matrixWorldInverse);
      this.world.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
      const u = this.follow.mat.uniforms;
      u.uOld!.value = this.kept[this.at]!.texture;
      u.uSize!.value.copy(this.size);
      u.uWhole!.value.set(this.width, this.height);
      u.uFrom!.value.copy(cam.position);
      u.uFresh!.value = this.empty ? 1 : FRESH;
      gl.setRenderTarget(this.kept[1 - this.at]!);
      gl.render(this.follow.scene, this.cam);
      this.at = 1 - this.at;
      this.then.copy(this.now);
      this.empty = false;
    }
  }

  /** Zeigen: auf den Bildschirm oder in ein Ziel. */
  draw(to: THREE.WebGLRenderTarget | null, moving: boolean) {
    const u = this.show.mat.uniforms;
    u.uA!.value = this.kept[this.at]!.texture;
    u.uB!.value = this.kept[1 - this.at]!.texture;
    const t = Math.min(1, Math.max(0, (this.count - TAKE[0]) / (TAKE[1] - TAKE[0])));
    u.uMix!.value = this.empty && this.count ? 1 : t;
    u.uCrisp!.value = moving ? 0.12 : 0;
    u.uPx!.value.set(1 / this.width, 1 / this.height);
    this.gl.setRenderTarget(to);
    this.gl.render(this.show.scene, this.cam);
  }

  dispose() {
    this.target.depthTexture?.dispose();
    for (const t of [this.target, ...this.kept]) t.dispose();
    for (const p of [this.follow, this.add, this.show]) p.mat.dispose();
  }
}
