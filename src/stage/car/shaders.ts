// Shader der drehbaren Bühne: Licht je Netzpunkt, Boden, Scheiben, Bildausgabe.
import { FRAG } from "../shaders";
import { FLOOR_ALBEDO, ROOM_GLSL } from "./room";

/** Boden in der Spiegelung: gleiche Schatten wie der sichtbare Boden, weiter weg verläuft er in den Raum. */
const SURROUND_GLSL = /* glsl */ `
${ROOM_GLSL}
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
vec3 surround(vec3 p, vec3 d, float blur) {
  vec3 up = room(p, vec3(d.xy, max(d.z, 0.0)), blur);
  float h = 0.004 + blur * 0.6;
  if (d.z > h) return up;
  float t = max(p.z, 2.0) / max(-d.z, 0.004);
  vec3 g = floorE(p.xy + d.xy * t, log2(1.0 + blur * t * 0.12)) * ${(FLOOR_ALBEDO / Math.PI).toFixed(5)};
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
    if (L.z < 0.0) rad = floorE(vP.xy + L.xy * (max(vP.z, 0.0) / max(-L.z, 0.03)), 1.0) * ${(FLOOR_ALBEDO / Math.PI).toFixed(5)};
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
uniform vec3 uBackLow; uniform vec3 uBackHigh; uniform float uFloorTone;
${SURROUND_GLSL}
void main() {
  vec3 d = normalize(vRay);
  vec3 wall = mix(uBackLow, uBackHigh, smoothstep(-0.04, 0.5, d.z));
  vec3 c = wall;
  if (d.z < -0.0005) {
    float t = uEye.z / -d.z;
    vec2 q = uEye.xy + d.xy * t;
    vec3 f = floorE(q, 0.0) / uFloorOpen * uFloorTone;
    float r = length((q - vec2(-1362.0, 0.0)) * vec2(0.8, 1.0));
    c = mix(f, wall, smoothstep(2600.0, 9000.0, r) );
  }
  o = vec4(c, 1.0);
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
  vec3 r = surround(vWorld, R, 0.015) * f * uGloss * mix(0.08, 1.0, so);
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
  float x = min(c.r, min(c.g, c.b));
  float off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= off;
  float p = max(c.r, max(c.g, c.b));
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
