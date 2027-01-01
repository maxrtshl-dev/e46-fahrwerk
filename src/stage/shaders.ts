// Ein Material für alles am Rad. Das Licht kommt aus gerichteten Proben mit Schattenkarten,
// die über viele Bilder gemittelt werden – so entstehen weiche Schatten und Verdeckung aus
// echter Geometrie statt aus einem Trick.
// Mit BAKED liegt das Licht schon je Netzpunkt vor (drehbare Bühne, siehe car/bake.ts);
// das Material selbst ist in beiden Fällen dasselbe.

export const VERT = /* glsl */ `
in vec3 position;
in vec3 normal;
in vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform mat3 uTurn;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vObj;
out vec2 vUv;
out vec3 vTan;
#ifdef BAKED
uniform sampler2D uBake0; uniform sampler2D uBake1; uniform sampler2D uBake2; uniform int uBakeAt;
out vec4 vE; out vec4 vD; out vec3 vG;
#endif
#ifdef NEAR
in float near;
out float vNear;
#endif
void main() {
#ifdef BAKED
  int id = gl_VertexID + uBakeAt;
  int bw = textureSize(uBake0, 0).x;
  ivec2 at = ivec2(id % bw, id / bw);
  vE = texelFetch(uBake0, at, 0); vD = texelFetch(uBake1, at, 0); vG = texelFetch(uBake2, at, 0).xyz;
#endif
#ifdef NEAR
  vNear = near;
#endif
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = uTurn * normal;
  vObj = position;
  vUv = uv;
  float r = max(length(position.xy), 1e-3);
  vTan = uTurn * vec3(-position.y / r, position.x / r, 0.0);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const FRAG = /* glsl */ `
precision highp float;
precision highp samplerCube;
#define LIGHTS 4
#define PI 3.14159265
in vec3 vWorld;
in vec3 vNormal;
in vec3 vObj;
in vec2 vUv;
in vec3 vTan;
#ifdef BAKED
in vec4 vE; in vec4 vD; in vec3 vG;
layout(location = 0) out vec4 oCol;
#else
layout(location = 0) out vec4 oLit;
layout(location = 1) out vec4 oCoat;
layout(location = 2) out vec4 oInfo;
#endif
#ifdef NEAR
in float vNear;
#endif

uniform vec3 uEye;
uniform vec3 uLightDir[LIGHTS];
uniform vec3 uLightPow[LIGHTS];
uniform mat4 uLightMat[LIGHTS];
uniform sampler2D uShadow;
uniform float uShadowTexel;
uniform samplerCube uEnv;
uniform float uEnvLod;

uniform vec3 uBase;      // Farbe (bei Metall: Reflexionsgrad)
uniform float uMetal;
uniform float uRough;
uniform float uCoat;     // Klarlack 0…1
uniform float uCoatRough;
uniform float uOwn;      // Verdeckte Spiegelung: 0 fast schwarz, 1 wieder dieselbe Fläche (Lack in Einzügen)
uniform float uFlake;
uniform int uKind;       // 0 glatt, 1 Reifenflanke, 2 Lauffläche, 3 Deckel, 4 Bremsscheibe, 5 Fotofläche, 6 Felgenbett, 7 Rückleuchte, 8 Streuoptik, 9 Plakette, 10 Nebelspiegel
uniform sampler2D uSkin;
uniform vec4 uSkinMap;   // Flanke: 1/Bogenlänge, Höhe in mm, Texel u, Texel v
uniform vec4 uTread;     // Lauffläche: Teilung, halbe Breite, Tiefe, Drehsinn; Felgenbett: Schmutzfarbe, Menge
uniform sampler2D uPhoto;
uniform vec4 uPhotoMap;  // 1/(2R), Kamerafaktor, Kontrast, Anteil
#ifdef CUT
uniform vec4 uCut;       // Schnittebene: Normale zur weggenommenen Seite, Abstand
uniform vec4 uCutTone;   // Ton der Flächen, auf die man durch den Schnitt von innen schaut; w = 1: auch Vorderseiten
#endif
uniform vec4 uCar;       // Seitenebene y, Abschattung unter dem Wagen, aktiv, Seite (+1 links, −1 rechts)
uniform vec4 uArch;      // Radlaufmitte x, z, Radius, aktiv

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }

float shadowAt(int i, vec3 p) {
  vec4 q = uLightMat[i] * vec4(p, 1.0);
  vec3 s = q.xyz * 0.5 + 0.5;
  if (s.x < 0.002 || s.x > 0.998 || s.y < 0.002 || s.y > 0.998) return 1.0;
  vec2 cell = vec2(float(i & 1), float(i >> 1)) * 0.5;
  vec2 uv = cell + s.xy * 0.5;
  // vier Nachbarn weich gemischt: spart Treppen auf flachen Schatten
  vec2 f = uv / uShadowTexel - 0.5;
  vec2 b = floor(f); f -= b;
  vec2 lo = cell + uShadowTexel * 0.75; vec2 hi = cell + 0.5 - uShadowTexel * 0.75;
  #define TAP(o) step(s.z, texture(uShadow, clamp((b + o + 0.5) * uShadowTexel, lo, hi)).r)
  return mix(mix(TAP(vec2(0, 0)), TAP(vec2(1, 0)), f.x), mix(TAP(vec2(0, 1)), TAP(vec2(1, 1)), f.x), f.y);
}

/** Licht von unten kommt von der Fahrbahn – und die liegt unter dem Wagen im Dunkeln.
    soft = Breite des Übergangs am Horizont: raue Flächen sehen dort beides zugleich. */
float groundShade(vec3 p, vec3 l, float soft) {
  if (l.z >= soft || uCar.z < 0.5) return 1.0;
  float y = (p.y + l.y * p.z / max(-l.z, 0.05)) * uCar.w;
  float s = mix(uCar.y, 1.0, smoothstep(uCar.x - 260.0, uCar.x + 620.0, y));
  return mix(s, 1.0, smoothstep(-soft, soft, l.z));
}

vec3 envAt(vec3 d, float rough) { return textureLod(uEnv, vec3(d.x, d.z, -d.y), uEnvLod * rough * (2.0 - rough)).rgb; }

#ifdef BAKED
SURROUND
#endif

void main() {
#ifdef CUT
  if (dot(uCut.xyz, vWorld) > uCut.w) discard;
#endif
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEye - vWorld);
#ifdef CUT
  if (!gl_FrontFacing || uCutTone.w > 0.5) {
    // Ein gleichmäßiger Ton wirkt wie eine gefüllte Schnittfläche
    oCol = vec4(uCutTone.rgb, 1.0);
    return;
  }
#endif
  vec3 geo = N;
  if (dot(N, V) < 0.0 && uKind != 1 && uKind != 2) { N = -N; geo = N; }
  vec3 base = uBase;
  float rough = uRough;
  float metal = uMetal;
  float coat = uCoat;
  float cavity = 1.0;

  if (uKind == 1) {
    // Flanke: Schrift, Rippen und Ringe als Höhenkarte
    vec3 T = normalize(vTan - N * dot(vTan, N));
    vec3 B = cross(T, N);
    vec2 q = vec2(fract(-vUv.x / 6.2831853), clamp(vUv.y * uSkinMap.x, 0.0, 1.0));
    vec2 w = vec2(max(uSkinMap.z, 0.5 * fwidth(vUv.x) / 6.2831853), max(uSkinMap.w, 0.5 * fwidth(vUv.y) * uSkinMap.x));
    w.x = min(w.x, 0.01);
    float hu = texture(uSkin, q + vec2(w.x, 0.0)).r - texture(uSkin, q - vec2(w.x, 0.0)).r;
    float hv = texture(uSkin, q + vec2(0.0, w.y)).r - texture(uSkin, q - vec2(0.0, w.y)).r;
    float r = length(vObj.xy);
    vec2 g = vec2(-hu / (2.0 * w.x * 6.2831853 * r), hv * uSkinMap.x / (2.0 * w.y)) * uSkinMap.y;
    N = normalize(N - T * g.x - B * g.y);
    float h = texture(uSkin, q).r;
    cavity = mix(0.72, 1.06, smoothstep(0.1, 0.75, h));
    rough = mix(rough + 0.06, rough - 0.05, h);
    base *= 0.93 + 0.14 * hash(floor(vObj.xy * 0.35));
  } else if (uKind == 2) {
    // Lauffläche: Querrillen je Schulter und Mittelrippe, Lamellen dazwischen
    float a = vUv.y / uTread.y;
    float s = abs(a);
    float lane = step(0.66, s) + 2.0 * step(s, 0.24);
    float skew = lane > 1.5 ? a * 1.6 : (s - 0.66) * 1.1 * sign(a);
    float t = vUv.x * uTread.x / 6.2831853 * (lane > 1.5 ? 1.0 : 1.0) + skew * uTread.w + (lane < 0.5 ? 0.5 : 0.0);
    float f = abs(fract(t) - 0.5);
    float aa = fwidth(t) + 1e-4;
    float cut = 1.0 - smoothstep(0.045, 0.045 + aa + 0.02, f);
    float sipe = 1.0 - smoothstep(0.008, 0.008 + aa + 0.01, abs(fract(t + 0.5) - 0.5));
    if (lane > 1.5) cut *= 0.75;
    cavity = 1.0 - 0.86 * max(cut, sipe * 0.55);
    rough = 0.82;
  } else if (uKind == 3 || uKind == 9) {
    // Alpha trägt den Metallanteil: 1 = Lack, 0 = blankes Metall.
    // Plaketten der Karosserie (9) haben keine Bildkoordinaten: uTread = Mitte x, z und Richtung nach oben,
    // uPhotoMap.y = 1 vorn, −1 hinten
    vec2 at = uKind == 3 ? vUv : vec2(uPhotoMap.y * vObj.y, dot(vObj.xz - uTread.xy, uTread.zw));
    vec4 tex = texture(uPhoto, at * uPhotoMap.x + 0.5);
    base = mix(uBase, tex.rgb, uPhotoMap.w);
    metal = mix(uMetal, 1.0 - tex.a, uPhotoMap.w);
    rough = mix(uRough, 0.36, metal);
    coat = uCoat * (1.0 - 0.6 * metal);
  } else if (uKind == 4) {
    float r = length(vObj.xy);
    float ring = hash(vec2(floor(r * 1.7), 3.0));
    base *= 0.85 + 0.25 * ring;
    rough += 0.1 * ring;
  } else if (uKind == 6) {
    // Felgenbett: in der Kehle hinter der Lippe sammelt sich Schmutz (Grenze im Foto bei 32 mm), am Bettende wieder
    float z = -vObj.z;
    float in_ = uPhotoMap.x - length(vObj.xy);
    float dirt = smoothstep(7.0, 14.0, z) * (1.0 - 0.94 * smoothstep(30.5, 33.0, z)) + smoothstep(41.6, 42.8, in_) * (1.0 - smoothstep(48.0, 49.0, in_)) * step(z, 62.0) + 0.6 * smoothstep(60.0, 86.0, z);
    dirt = min(dirt, 1.0);
    base *= mix(vec3(1.0), uTread.xyz, dirt * uTread.w);
    // Staubfilm auf dem ganzen Bett: streut das Licht, wo blanker Lack ins dunkle Radhaus spiegeln würde
    metal *= 1.0 - (0.8 + 0.1 * dirt) * uTread.w;
    rough = mix(rough, 0.72, (0.4 + 0.6 * dirt) * uTread.w);
    coat *= 1.0 - (0.45 + 0.4 * dirt) * uTread.w;
  } else if (uKind == 5) {
    // Produktfoto auf der Sichtseite: Lage aus der Aufnahme mit endlichem Abstand
    float k = uPhotoMap.x / (1.0 - vObj.z * uPhotoMap.y);
    vec3 tex = texture(uPhoto, vObj.xy * k + 0.5).rgb;
    base = mix(uBase, tex, uPhotoMap.w);
  }
  if (uKind == 7) {
    // Rückleuchte: glatte Deckscheibe mit feinen Rippen, dahinter Reflektorschalen mit ihren Stegen.
    // Der Blick trifft sie versetzt, deshalb wandern sie beim Drehen unter dem Glas.
    vec3 T = normalize(vec3(-N.y, N.x, 0.0)) * (vObj.y < 0.0 ? 1.0 : -1.0);
    vec3 q = vObj - V * (22.0 / max(dot(N, V), 0.45));
    vec2 along = 0.72 * abs(vec2(vObj.y, q.y)) + 0.69 * vec2(vObj.x, q.x) + uTread.x; // 0 an der Klappenfuge
    vec2 bowl = vec2(fract(along.y / (along.y < 0.0 ? uTread.y : uTread.z)) - 0.5, fract((q.z - uPhotoMap.x) / uPhotoMap.y) - 0.5);
    float fine = 1.0 / (1.0 + 1.2 * fwidth(along.x) + 1.2 * fwidth(vObj.z));
    N = normalize(N - T * (bowl.x * 0.9 + 0.17 * fine * sin(along.x * 1.6)) - vec3(0.0, 0.0, bowl.y * 0.9 + 0.08 * fine * sin(vObj.z * 1.05)));
    vec2 rim = smoothstep(vec2(0.5), vec2(0.465), abs(bowl));
    base *= mix(0.5, 1.0, rim.x * rim.y) * (1.0 - 0.6 * smoothstep(2.4, 1.0, abs(vObj.z - uPhotoMap.x - 2.0 * uPhotoMap.y)));
  }
  if (uKind == 8) {
    // Streuoptik im Scheinwerfer: Wülste (Ausschlag > 0) oder ebene Facetten (< 0) auf der Schale.
    // Was feiner als das Bildraster wird, geht in Rauheit über.
    vec2 q = vec2(0.878 * abs(vObj.y) - 0.479 * vObj.x, vObj.z);
    vec3 T = normalize(vec3(-N.y, N.x, 0.0) + vec3(1e-5, 0.0, 0.0)) * (vObj.y < 0.0 ? 1.0 : -1.0);
    vec2 fine = smoothstep(vec2(0.2), vec2(0.75), fwidth(q) / uTread.xz);
    vec2 w = (fract(q / uTread.xz) - 0.5) * 2.0 * uTread.yw * (1.0 - fine);
    if (uPhotoMap.w > 0.0) {
      // Blinker: große schräge Hohlspiegel, jeder mit einem hellen Streifen Himmel, an der Stoßkante ein Glanzstrich
      float e = fract((q.x - 0.42 * (q.y - 540.0) - 361.0) / 83.5);
      w.y += 1.15 * (e - 0.46) * (1.0 - smoothstep(0.9, 1.0, e)) + 0.5 * smoothstep(0.045, 0.015, e);
      w.x += 0.5 * (e - 0.5);
    }
    N = normalize(N - T * w.x + vec3(0.0, 0.0, w.y));
    rough = mix(rough, min(rough + 0.3, 0.75), max(fine.x * step(0.05, abs(uTread.y)), fine.y * step(0.05, abs(uTread.w))));
    if (uPhotoMap.w > 0.0) {
      // Die orange Birne spiegelt sich in der Schale: Abstand des Blickstrahls von ihrem scheinbaren Ort
      float m = vObj.y < 0.0 ? 1.0 : -1.0;
      float d = length(cross(uPhotoMap.xyz - vec3(vObj.x, vObj.y * m, vObj.z), vec3(V.x, V.y * m, V.z)));
      base *= mix(vec3(1.0), vec3(0.95, 0.42, 0.12), 0.7 * smoothstep(uPhotoMap.w, uPhotoMap.w * 0.5, d));
    }
  }
  // Spiegel der Nebelleuchte: nur von vorn hell, schräg zeigt er sein eigenes schwarzes Gehäuse
  if (uKind == 10) base *= mix(0.05, 1.0, smoothstep(0.62, 0.9, V.x));
  if (uFlake > 0.0) {
#ifdef NEAR
    vec2 c = floor(vec2(vObj.x + vObj.y * 0.37, vObj.z + vObj.y * 0.61) * 2.2);
#else
    vec2 c = floor(vObj.xy * 3.0);
#endif
    vec3 j = vec3(hash(c), hash(c + 17.0), hash(c + 31.0)) - 0.5;
    float fade = 1.0 / (1.0 + 3.0 * fwidth(vObj.x) + 3.0 * fwidth(vObj.y));
    N = normalize(N + j * uFlake * fade);
  }

#ifdef BAKED
  if (uKind == 1 || uKind == 2) base *= 1.9;
#endif
  float nv = max(dot(N, V), 0.02);
  float a = max(rough * rough, 0.012);
  vec3 f0 = mix(vec3(0.04), base, metal);
  vec3 dif = base * (1.0 - metal) / PI;
  vec3 R = reflect(-V, geo);
  vec3 lit = vec3(0.0);
#ifdef BAKED
  float near = 1.0;
#ifdef NEAR
  near = vNear;
#endif
  // Licht am Punkt; Abweichung der Normalen (Schrift, Rippen, Profil) über den mittleren Lichtvektor
  float open = clamp(vE.a / max(vD.a, 1e-4), 0.0, 1.0);
  float l0 = max(dot(vE.rgb, vec3(0.333)), 1e-4);
  vec3 E = vE.rgb * clamp(1.0 + dot(vD.xyz, N - geo) / l0, 0.2, 2.2);
  lit = dif * E * cavity * near;
  // Spiegelung nur, soweit die Richtung frei ist: offener Kegel um die mittlere freie Richtung
  float ca = sqrt(clamp(1.0 - open, 0.0, 1.0));
  float cw = 0.16 + 0.5 * rough;
  float so = mix(smoothstep(ca - cw, ca + cw, dot(R, normalize(vG + geo * 1e-3))), 1.0, smoothstep(0.62, 0.94, open));
  so *= smoothstep(0.0, 0.6, near);
#else
  float lobe = mix(14.0, 2.0, rough);
  float seen = 0.0;
  float want = 0.0;
  vec3 P = vWorld + geo * 1.2;
  for (int i = 0; i < LIGHTS; i++) {
    vec3 L = uLightDir[i];
    float g = groundShade(vWorld, L, 0.03);
    float s = shadowAt(i, P + L * 0.8) * g;
    float nl = dot(N, L);
    // Verdeckung der Spiegelkeule: Lichtproben, gewichtet mit ihrer Nähe zur Spiegelrichtung
    float w = pow(max(dot(R, L), 0.0), lobe) * dot(uLightPow[i], vec3(0.333));
    seen += w * s;
    want += w;
    if (nl <= 0.0 || dot(geo, L) <= 0.0) continue;
    lit += dif * uLightPow[i] * (nl * s * cavity);
  }
#endif
  // Glanz des Grundlacks aus der gefilterten Umgebung (Split-Sum nach Karis/Lazarov)
  vec4 k0 = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(k0.x * k0.x, exp2(-9.28 * nv)) * k0.x + k0.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + k0.zw;
  vec3 Rn = reflect(-V, N);
  Rn = normalize(mix(Rn, N, a * a));
#ifdef BAKED
  vec3 gloss = envAt(Rn, rough) * (f0 * ab.x + ab.y) * floorShade(vWorld, Rn, 0.04 + 0.55 * rough, rough) * cavity;
#else
  vec3 gloss = envAt(Rn, rough) * (f0 * ab.x + ab.y) * groundShade(vWorld, Rn, 0.04 + 0.55 * rough) * cavity;
#endif
  // Klarlack: scharfe Spiegelung, die Verdeckung kommt aus den Lichtproben dazu
  float fc = (0.04 + 0.96 * pow(1.0 - max(dot(geo, V), 0.0), 5.0)) * coat;
#ifdef BAKED
  float cr = max(uCoatRough, 0.0025 * length(fwidth(geo)) * 90.0);
  vec3 mirror = surround(vWorld, R, cr) * fc + gloss * (1.0 - fc);
  lit *= 1.0 - fc;
  // Was die Spiegelung verdeckt, ist selbst beleuchtet: ein Rest bleibt
  float m = max(so, ((so * 0.92 - 1.62) * so + 1.7) * so);
  // Verdeckte Spiegelung auf Lack trifft meist wieder Lack (Einzüge der Öffnungen, Kehlen), beleuchtet wie der Punkt selbst;
  // nach oben hin eher das dunkle Loch dahinter
  vec3 own = mix(mirror * 0.06, base * vE.rgb * (smoothstep(0.0, 0.35, near) / (PI * max(open, 0.3))) * (f0 * ab.x + ab.y) * mix(1.0, 0.35, smoothstep(-0.2, 0.4, R.z)), uOwn);
  vec3 c = lit + mirror * m + own * (1.0 - m);
  if (uKind == 1 || uKind == 2) {
    // Gummi: Der dunkle Fuß der Ausgabekurve ließe von der Flanke nur Schwarz übrig. Hier wird er zum größeren Teil aufgehoben.
    float x = max(max(c.r, max(c.g, c.b)), 1e-5);
    c *= mix(1.0, (x < 0.04 ? sqrt(x / 6.25) : x + 0.04) / x, 0.6);
  }
  // Alpha trägt die Höhe über dem Boden: das Spiegelbild wird damit nach oben hin weicher
  oCol = vec4(c, max(vWorld.z, 0.0));
#else
  vec3 mirror = envAt(R, uCoatRough) * fc * groundShade(vWorld, R, 0.05) + gloss * (1.0 - fc);
  lit *= 1.0 - fc;

  // Anteil vor der Karosserie: Punkte außerhalb der Seitenebene verdeckt der Kotflügel nicht
  float front = 0.0;
  if (uArch.w > 0.5) {
    vec3 d = vWorld - uEye;
    float t = (uCar.x * uCar.w - uEye.y) / d.y;
    front = t > 1.0 ? 1.0 : 0.0;
  }
  oLit = vec4(lit, 1.0);
  oCoat = vec4(mirror, 1.0);
  oInfo = vec4(seen, want, front, 1.0);
#endif
}`;

export const DEPTH_VERT = /* glsl */ `
in vec3 position;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;

export const DEPTH_FRAG = /* glsl */ `
precision mediump float;
out vec4 o;
void main() { o = vec4(1.0); }`;

export const QUAD_VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Laufendes Mittel: neu = alt + (Bild − alt)/n. Braucht keine additive Mischung in Fließkomma. */
export const MEAN_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D uOld0; uniform sampler2D uOld1; uniform sampler2D uOld2;
uniform sampler2D uNew0; uniform sampler2D uNew1; uniform sampler2D uNew2;
uniform float uK;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
void main() {
  o0 = mix(texture(uOld0, vUv), texture(uNew0, vUv), uK);
  o1 = mix(texture(uOld1, vUv), texture(uNew1, vUv), uK);
  o2 = mix(texture(uOld2, vUv), texture(uNew2, vUv), uK);
}`;

/** Zusammenführen: linear, vormultipliziert; Alpha = Deckung. Zweiter Ausgang: Anteil vor der Karosserie. */
export const RESOLVE_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D u0; uniform sampler2D u1; uniform sampler2D u2;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
void main() {
  vec4 a = texture(u0, vUv);
  vec4 b = texture(u1, vUv);
  vec4 c = texture(u2, vUv);
  float v = c.g > 1e-6 ? c.r / c.g : 1.0;
  // Mehrfach gespiegeltes Licht zwischen hellen Flächen: hebt verdeckte Stellen an (nach Jimenez 2016, Reflexion um 0,6)
  float m = max(v, ((v * 0.92 - 1.62) * v + 1.7) * v);
  o0 = vec4(a.rgb + b.rgb * mix(0.05, 1.0, m), a.a);
  o1 = vec4(a.a > 1e-4 ? c.b / a.a : 0.0, v, 0.0, 1.0);
}`;
