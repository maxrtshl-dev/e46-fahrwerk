// Shader der drehbaren Bühne: Licht je Netzpunkt, Boden, Scheiben, Bildausgabe.
import { FRAG } from "../shaders";
import { GRAIN_TILE } from "./place";
import { SCENERY_GLSL } from "./scenery";

/** Umgebung nachschlagen, mit Standort (unter einer Lichtdecke wandern Spiegelungen über den Lack) und Unschärfe. */
const SKY_GLSL = /* glsl */ `
uniform sampler2D uSky;
uniform vec4 uSkyAt;      // Höhe der Lichtdecke (negativ: Umkreis der Bäume), Mitte x, Bezugshöhe, Bildpunkte je rad
uniform vec3 uFloorTint;  // Rückstrahlgrad des Bodens / π
vec3 sky(vec3 d, float blur) {
  vec2 uv = vec2(atan(-d.y, d.x) * 0.15915494 + 0.5, asin(clamp(d.z, -1.0, 1.0)) * 0.31830989 + 0.5);
  return textureLod(uSky, uv, log2(max(1.0, blur * uSkyAt.w))).rgb;
}
vec3 room(vec3 p, vec3 d, float blur) {
  if (uSkyAt.x < 0.0) {
    vec3 o = p - vec3(uSkyAt.y, 0.0, uSkyAt.z);
    float b = dot(o, d);
    d = normalize(o + d * (sqrt(max(b * b - dot(o, o) + uSkyAt.x * uSkyAt.x, 0.0)) - b));
  } else if (d.z > 1e-3) d = normalize(p + d * ((uSkyAt.x - p.z) / d.z) - vec3(uSkyAt.y, 0.0, uSkyAt.z));
  return sky(d, blur);
}`;

/** Boden in der Spiegelung: gleiche Schatten wie der sichtbare Boden, weiter weg verläuft er in den Raum. */
const SURROUND_GLSL = /* glsl */ `
${SKY_GLSL}
uniform sampler2D uFloor;
uniform vec4 uFloorBox;   // x0, y0, 1/Länge, 1/Breite
uniform vec3 uFloorOpen;  // Beleuchtung ohne Wagen
vec3 floorE(vec2 q, float lod) {
  vec2 uv = (q - uFloorBox.xy) * uFloorBox.zw;
  vec2 e = min(uv, 1.0 - uv);
  float k = smoothstep(0.0, 0.08, min(e.x, e.y));
  return mix(uFloorOpen, textureLod(uFloor, clamp(uv, 0.0, 1.0), lod).rgb, k);
}
float floorShade(vec3 p, vec3 d, float soft, float rough) {
  if (d.z >= soft) return 1.0;
  float t = max(p.z, 5.0) / max(-d.z, 0.06);
  float lod = log2(1.0 + rough * t * 0.12);
  float s = dot(floorE(p.xy + d.xy * t, lod), vec3(0.333)) / dot(uFloorOpen, vec3(0.333));
  return mix(s, 1.0, smoothstep(-soft, soft, d.z));
}
${SCENERY_GLSL}
/** Boden und Landschaft in der Spiegelung, aus den Fotos. Für den Boden genügen dort Mittelwerte. */
vec3 outside(vec3 p, vec3 d, float blur) {
  vec3 g = vec3(0.0);
  float cover = 0.0;
  if (d.z < -0.004) {
    float t = max(p.z, 2.0) / -d.z;
    vec2 q = p.xy + d.xy * t, m = q * 1e-3, b = banks(m.x);
    float left = m.y - b.y, w = max(b.x - m.y, left);
    cover = reachOf(q) * (1.0 - smoothstep(3.0, 3.7, left));
    if (cover > 0.0) {
      float low = 1.0 + d.z;
      g = plain(m, w, max(blur, 0.012) * t * 1e-3 / max(-d.z, 0.1)) * floorE(q, log2(1.0 + blur * t * 0.12)) / uFloorOpen;
      g += sky(vec3(d.xy, -d.z), 0.08) * (SHEEN * low * low * low * (1.0 - 0.7 * step(0.0, w)));
    }
    if (cover > 0.995) return g;
  }
  vec3 s = seen(p, d);
  return mix(lift(photo(s, blur), s.z), g, cover);
}
vec3 surround(vec3 p, vec3 d, float blur) {
  if (uPanoAt.x > 0.5) return outside(p, d, blur);
  vec3 up = room(p, vec3(d.xy, max(d.z, 0.0)), blur);
  float h = 0.004 + blur * 0.6;
  if (d.z > h) return up;
  float t = max(p.z, 2.0) / max(-d.z, 0.004);
  vec3 g = floorE(p.xy + d.xy * t, log2(1.0 + blur * t * 0.12)) * uFloorTint;
  vec3 far = room(p, vec3(d.xy, 0.0), 0.0);
  g = mix(g, far, smoothstep(3500.0, 16000.0, t));
  return mix(g, up, smoothstep(-h, h, d.z));
}`;

export const CAR_FRAG = FRAG.replace("SURROUND", SURROUND_GLSL);

/** Je Netzpunkt ein Bildpunkt im Lichtspeicher. */
export const BAKE_VERT = /* glsl */ `
in vec3 position;
in vec3 normal;
uniform mat4 modelMatrix;
uniform mat3 uTurn;
uniform int uBakeAt;
uniform vec2 uBakeSize;
flat out vec3 vP;
flat out vec3 vN;
void main() {
  vP = (modelMatrix * vec4(position, 1.0)).xyz;
  vN = normalize(uTurn * normal);
  int id = gl_VertexID + uBakeAt;
  int w = int(uBakeSize.x);
  gl_Position = vec4((vec2(float(id % w), float(id / w)) + 0.5) / uBakeSize * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
}`;

/** Schattenwerfer bei geöffnetem Wagen: Was vor der Schnittebene liegt, wirft keinen Schatten. */
export const CUT_DEPTH_VERT = /* glsl */ `
in vec3 position;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
out vec3 vWorld;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
export const CUT_DEPTH_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorld;
uniform vec4 uCut;
out vec4 o;
void main() { if (dot(uCut.xyz, vWorld) > uCut.w) discard; o = vec4(1.0); }`;

const LIGHT_GLSL = /* glsl */ `
#define LIGHTS 4
uniform vec3 uLightDir[LIGHTS];
uniform vec4 uLightRad[LIGHTS];   // Strahldichte, Raumwinkel
uniform mat4 uLightMat[LIGHTS];
uniform highp sampler2D uShadow;
float free(int i, vec3 p) {
  vec3 s = (uLightMat[i] * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) return 1.0;
  vec2 cell = vec2(float(i & 1), float(i >> 1)) * 0.5;
  return step(s.z, texture(uShadow, cell + clamp(s.xy, 0.001, 0.999) * 0.5).r);
}`;

export const BAKE_FRAG = /* glsl */ `
precision highp float;
flat in vec3 vP;
flat in vec3 vN;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
${LIGHT_GLSL}
${SURROUND_GLSL}
uniform vec2 uBias;
void main() {
  o0 = vec4(0.0); o1 = vec4(0.0); o2 = vec4(0.0);
  for (int i = 0; i < LIGHTS; i++) {
    vec3 L = uLightDir[i];
    float c = dot(vN, L);
    float s = free(i, vP + vN * uBias.x + L * uBias.y);
    vec3 rad = uLightRad[i].rgb;
    float w = uLightRad[i].a;
    if (L.z < 0.0) rad = floorE(vP.xy + L.xy * (max(vP.z, 0.0) / max(-L.z, 0.03)), 1.0) * uFloorTint;
    rad *= w;
    float k = max(c, 0.0);
    o0 += vec4(rad * (k * s), w * k * s);
    o1 += vec4(L * (dot(rad, vec3(0.333)) * s), w * k);
    o2 += vec4(L * (w * s * step(0.0, c)), 0.0);
  }
}`;

export const FLOOR_VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Beleuchtung des Bodens, von oben gesehen. */
export const FLOOR_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 o;
${LIGHT_GLSL}
uniform vec4 uFloorBox;
void main() {
  vec3 p = vec3(uFloorBox.xy + vUv / uFloorBox.zw, 0.0);
  vec3 e = vec3(0.0);
  for (int i = 0; i < LIGHTS; i++) {
    vec3 L = uLightDir[i];
    if (L.z <= 0.0) continue;
    e += uLightRad[i].rgb * (uLightRad[i].a * L.z * free(i, p + L * 2.0));
  }
  o = vec4(e, 1.0);
}`;

/** Sichtbarer Boden und Hintergrund in einem: ein großes Bild, je Bildpunkt der Sehstrahl. */
export const BACK_VERT = /* glsl */ `
in vec3 position;
uniform mat4 uUnproject;
out vec3 vRay;
void main() {
  vec4 a = uUnproject * vec4(position.xy, 1.0, 1.0);
  vec4 b = uUnproject * vec4(position.xy, -1.0, 1.0);
  vRay = a.xyz / a.w - b.xyz / b.w;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;
export const BACK_FRAG = /* glsl */ `
precision highp float;
in vec3 vRay;
out vec4 o;
uniform vec3 uEye;
uniform vec3 uBackLow; uniform vec3 uBackHigh;
uniform vec4 uBack;        // 1 = Verlauf statt Umgebung, Unschärfe (rad), Drehung der Proben, 1 = Spiegelbild vorhanden
uniform vec3 uRim; uniform float uReach;
uniform vec3 uGround;      // Körnung, Film, Rauheit des Films
uniform sampler2D uGrain;
uniform sampler2D uMirror; uniform mat4 uMirrorMat;
uniform float uMirrorPx;   // Bildpunkte des Spiegelbilds je rad
uniform mediump samplerCube uEnv; uniform float uEnvLod;
${SURROUND_GLSL}
vec3 farOff(vec3 d) {
  if (uBack.x > 0.5) return mix(uBackLow, uBackHigh, smoothstep(-0.04, 0.5, d.z));
  // Weit hinter der Schärfe: Zerstreuungskreis statt Weichzeichner
  vec3 a = normalize(vec3(-d.y, d.x, 0.0)), b = cross(d, a), s = vec3(0.0);
  for (int i = 0; i < 14; i++) {
    float w = float(i) * 2.39996 + uBack.z, r = sqrt((float(i) + 0.5) / 14.0) * uBack.y;
    vec3 q = d + (a * cos(w) + b * sin(w)) * r;
    s += sky(normalize(vec3(q.xy, max(q.z, 0.0))), uBack.y * 0.55);
  }
  return s / 14.0;
}
float soft(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  #define H(o) fract(sin(dot(i + o, vec2(127.1, 311.7))) * 43758.5453)
  return mix(mix(H(vec2(0, 0)), H(vec2(1, 0)), f.x), mix(H(vec2(0, 1)), H(vec2(1, 1)), f.x), f.y);
}
/** Spiegelbild im feuchten Film; h = Neigung der Körnung. */
vec3 mirrored(vec2 q, vec2 h, float t, float nv) {
  vec4 m = uMirrorMat * vec4(q, 0.0, 1.0);
  vec2 uv = m.xy / m.w * 0.5 + 0.5 + h * 0.012;
  float far = max(textureLod(uMirror, uv, 4.5).a, 4.0) / nv;
  float wide = uGround.z * far / (t + far) * uMirrorPx * 0.8;
  float side = max(wide * clamp(1.6 * nv, 0.2, 1.0), 1.0);
  vec2 px = 1.0 / vec2(textureSize(uMirror, 0));
  vec3 r = vec3(0.0);
  float sum = 0.0;
  for (int i = -4; i <= 4; i++) {
    float k = float(i) / 4.0, w = exp(-2.2 * k * k);
    r += textureLod(uMirror, uv + vec2(0.0, k * wide * px.y), log2(max(side, wide * 0.24))).rgb * w;
    sum += w;
  }
  return r / sum;
}
/** Landschaft und Straße aus den Fotos. */
vec3 yonder(vec3 d) {
  // Kleiner Zerstreuungskreis: je Bild der Glättung ein anderer Punkt darin
  vec3 a = normalize(vec3(-d.y, d.x, 0.0)), b = cross(d, a);
  float w = uBack.z * 17.0, r = uBack.y * sqrt(fract(uBack.z * 1.618));
  vec3 s = seen(uEye, normalize(d + (a * cos(w) + b * sin(w)) * r));
  vec3 c = photo(s, uBack.y * 0.9);
  // Im Spiegelbild zählt die wirkliche Helligkeit des Himmels
  return uBack.w > 0.5 ? c : lift(c, s.z);
}
vec3 photoBack(vec3 d, vec2 q, float t, vec2 gx, vec2 gy) {
  if (d.z > -1e-3 || uEye.z <= 0.0) return yonder(d);
  vec2 m = q * 1e-3, e = banks(m.x);
  float left = m.y - e.y, w = max(e.x - m.y, left), cover = reachOf(q);
  // Links fällt das Bankett nach einem Streifen Gras zum Tal hin ab; weiter vorn und hinten wird der Streifen breiter
  float away = abs(m.x + 1.36), brink = max(3.5, 0.6 * away - 1.0 - e.y);
  if (left > brink - 1.0 - 0.05 * away) brink += (0.5 + 0.05 * away) * (grainy(vec2(m.x * 0.9, 2.0)) - 0.5) + 0.3 * (grainy(vec2(m.x * 3.1, 9.0)) - 0.5) + 0.2 * (grainy(vec2(m.x * 11.0, 5.0)) - 0.5);
  if (left > brink) {
    const float fall = 0.5;
    float y0 = (e.y + brink) * 1e3, den = -(d.z + fall * d.y);
    if (den < 1e-3) return yonder(d);
    t = (uEye.z + fall * (uEye.y - y0)) / den;
    q = uEye.xy + d.xy * t;
    m = q * 1e-3;
    w = brink + (m.y - y0 * 1e-3) * 1.118;
    cover = 1.0 - smoothstep(12000.0, 20000.0, t);
  }
  if (cover <= 0.0) return yonder(d);
  float nv = max(-d.z, 0.02), low = 1.0 - nv;
  vec3 c = terrain(m, w, step(e.x - m.y, left), gx * 1e-3, gy * 1e-3) * floorE(q, 0.0) / uFloorOpen;
  if (uBack.w > 0.5) c += mirrored(q, vec2(0.0), t, nv) * uGround.y * low * low * low * (1.0 - 0.7 * smoothstep(-0.03, 0.03, w));
  return cover > 0.995 ? c : mix(yonder(d), c, cover);
}
void main() {
  vec3 d = normalize(vRay);
  float t = uEye.z / max(-d.z, 2e-4);
  vec2 q = uEye.xy + d.xy * t;
  vec2 gx = clamp(dFdx(q), -4000.0, 4000.0), gy = clamp(dFdy(q), -4000.0, 4000.0);
  if (uPanoAt.x > 0.5) {
    o = vec4(photoBack(d, q, t, gx, gy), 4000.0);
    return;
  }
  vec4 g = texture(uGrain, q / ${GRAIN_TILE.toFixed(1)});
  vec4 g2 = texture(uGrain, vec2(q.y, -q.x) / ${(GRAIN_TILE * 1.73).toFixed(1)} + 0.31);
  float blur = uBack.x > 0.5 ? 0.0 : uBack.y;
  if (d.z >= blur) {
    o = vec4(farOff(d), 4000.0);
    return;
  }
  vec3 E = floorE(q, 0.0);
  float shade = dot(E, vec3(0.333)) / dot(uFloorOpen, vec3(0.333));
  // Flecken: abgefahrene, hellere Spuren und feuchte Stellen
  // Weit weg laufen sie zu Streifen zusammen: dort zählt nur noch der Mittelwert
  float clear = 1.0 - smoothstep(7000.0, 21000.0, t);
  float big = mix(0.5, soft(q / 1900.0) * 0.6 + soft(q / 640.0 + 7.0) * 0.4, clear);
  float damp = mix(0.4, smoothstep(0.36, 0.72, soft(q / 2600.0 + 3.0) * 0.6 + soft(q / 830.0 + 11.0) * 0.4), clear);
  float tone = mix(1.0, (g.r * 0.72 + g2.r * 0.28) * 5.06, 0.92);
  vec3 c = E * uFloorTint * mix(1.0, tone * (0.78 + 0.44 * big) * mix(1.1, 0.84, damp), uGround.x);
  vec3 tilt = vec3((g.gb - 0.5) * -2.2 * uGround.x, 0.0);
  float film = uGround.y * mix(1.0, 0.35 + 0.65 * damp, uGround.x);
  float nv = max(-d.z, 0.02);
  // Trockener Splitt: matter Schein gegen den Himmel
  if (uGround.x > 0.0) {
    vec3 R = reflect(d, normalize(vec3(tilt.xy, 1.0)));
    R = normalize(vec3(R.xy, max(R.z, 0.0) + 0.22));
    c += textureLod(uEnv, vec3(R.x, R.z, -R.y), uEnvLod * 0.78).rgb * (0.012 + 0.075 * pow(1.0 - nv, 4.0)) * shade;
  }
  // Film: Spiegelbild des Wagens, mit dem Abstand vom Boden immer weicher
  // Streifend verdecken sich die Steine gegenseitig, der Film spiegelt dort weniger als glattes Wasser
  float f = (0.03 + 0.97 * pow(1.0 - nv, 5.0)) * mix(1.0, smoothstep(0.0, 0.2, nv) * 0.85 + 0.15, uGround.x);
  vec3 r;
  if (uBack.w > 0.5) r = mirrored(q, tilt.xy, t, nv);
  else {
    vec3 R = reflect(d, vec3(0.0, 0.0, 1.0));
    r = room(vec3(q, 0.0), R, uGround.z) * shade;
  }
  c += r * f * film;
  if (uBack.x > 0.5) {
    // Hohlkehle: der Boden läuft weich in die Wand
    float far = length((q - vec2(-1362.0, 0.0)) * vec2(0.8, 1.0));
    c = mix(c, farOff(d), smoothstep(uReach * 0.48, uReach * 1.67, far));
  } else {
    // Kante des Platzes und Horizont liegen weit hinter der Schärfe: im Winkel verschliffen
    vec2 e = uEye.xy - vec2(-1362.0, 0.0), dir = normalize(d.xy);
    float b0 = dot(e, dir), s = -b0 + sqrt(max(b0 * b0 - dot(e, e) + uReach * uReach, 0.0));
    float edge = atan(uEye.z / s), dip = -asin(clamp(d.z, -1.0, 1.0));
    c = mix(uRim, c, smoothstep(-blur, blur, dip - edge));
    c = mix(c, farOff(d), smoothstep(-blur, blur, d.z));
  }
  o = vec4(c, 4000.0);
}`;

/** Scheiben und Streuscheiben: Spiegelung plus Tönung, wird über das Bild gemischt. */
export const GLASS_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorld; in vec3 vNormal; in vec3 vObj;
in vec4 vE; in vec4 vD; in vec3 vG;
in float vNear;
out vec4 o;
uniform vec3 uEye;
uniform vec4 uGlass;   // Farbe der Tönung, Deckung bei senkrechtem Blick
uniform float uGloss;
#ifdef CUT
uniform vec4 uCut;
#endif
${SURROUND_GLSL}
void main() {
#ifdef CUT
  if (dot(uCut.xyz, vWorld) > uCut.w) discard;
#endif
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEye - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  float nv = max(dot(N, V), 0.02);
  float f = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  f = min(1.0, f * 1.9);          // Vorder- und Rückfläche
  vec3 R = reflect(-V, N);
  float open = clamp(vE.a / max(vD.a, 1e-4), 0.0, 1.0);
  float ca = sqrt(1.0 - open);
  float so = mix(smoothstep(ca - 0.2, ca + 0.2, dot(R, normalize(vG + N * 1e-3))), 1.0, smoothstep(0.62, 0.94, open));
  // Glas spiegelt scharf; die Unschärfe folgt nur daraus, wie viel Umgebung in einen Bildpunkt fällt
  float wide = uPanoAt.x > 0.5 ? 0.35 * length(fwidth(R)) : 0.015;
  vec3 r = surround(vWorld, R, wide) * f * uGloss * mix(0.08, 1.0, so);
  // Schräg gesehen ist der Weg durch die Tönung länger
  float a = 1.0 - pow(1.0 - uGlass.a, 1.0 / max(nv, 0.35));
  a = max(a, f * uGloss * 0.9);
  o = vec4(r + uGlass.rgb * a, a);
}`;

export const OUT_VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Tonwerte: neutral bis knapp unter Weiß, nur die Lichter laufen weich aus. */
export const OUT_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uCol;
uniform float uExposure;
uniform float uPart;   // genutzter Teil des Bildspeichers
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 tone(vec3 c) {
  // nach Khronos „PBR Neutral“: Farben bleiben, Spitzen werden gestaucht
  // Der dunkle Fuß wirkt auf die Helligkeit, nicht auf jeden Kanal: sonst werden Schatten bunt
  float x = max(max(c.r, max(c.g, c.b)), 1e-6);
  float p = x < 0.08 ? 6.25 * x * x : x - 0.04;
  c *= p / x;
  const float s = 0.76;
  if (p < s) return c;
  float d = 1.0 - s;
  float np = 1.0 - d * d / (p + d - s);
  c *= np / p;
  return mix(c, vec3(np), 1.0 - 1.0 / (0.15 * (p - np) + 1.0));
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 c = texture(uCol, vUv * uPart).rgb;
  c = srgb(clamp(tone(c * uExposure), 0.0, 1.0));
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  o = vec4(c, 1.0);
}`;
