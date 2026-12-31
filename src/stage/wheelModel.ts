// Rad für die Bühne: Netze aus src/shape, Materialien, Lage am Fahrzeug.
import * as THREE from "three";
import { boltMesh, capMesh, discMesh, faceMesh, FLANGE_TOP, rimMeshes, valveMesh } from "../shape/wheelShape";
import { DESIGNS, fitDesign } from "../shape/wheelDesigns";
import { merge, turned, type Mesh } from "../shape/mesh";
import { flangeRadius } from "../shape/rimNorm";
import { section, tireMeshes, tireShape, type TireSpec } from "../shape/tireShape";
import { FRAG, VERT } from "./shaders";
import type { LightUniforms } from "./shot";
import { SKIN_H, SKIN_RELIEF, SKIN_W, tireSkin } from "./tireSkin";

export interface Paint {
  base: [number, number, number];
  metal: number;
  rough: number;
  coat: number;
  coatRough: number;
  flake: number;
}

export interface Finish {
  id: string;
  label: string;
  /** Farbfeld für die Auswahl. */
  swatch: string;
  face: Paint;
  /** Lippe, wenn sie anders aussieht (poliert, glanzgedreht). */
  lip?: Paint;
}

const paint = (base: [number, number, number], metal: number, rough: number, coat: number, flake = 0.02, coatRough = 0.12): Paint => ({ base, metal, rough, coat, coatRough, flake });
const polished = paint([0.86, 0.87, 0.88], 1, 0.16, 0, 0, 0.1);

export const FINISHES: Finish[] = [
  { id: "silber", label: "Silber", swatch: "#b9bcc0", face: paint([0.6, 0.605, 0.615], 0.85, 0.44, 0.8) },
  { id: "hyper", label: "Hypersilber", swatch: "#8d9196", face: paint([0.42, 0.425, 0.44], 0.95, 0.34, 0.9) },
  { id: "anthrazit", label: "Anthrazit", swatch: "#4a4d52", face: paint([0.12, 0.123, 0.13], 0.8, 0.42, 0.9) },
  { id: "schwarz", label: "Schwarz glänzend", swatch: "#15161a", face: paint([0.012, 0.012, 0.013], 0, 0.4, 1, 0, 0.05) },
  { id: "schwarzmatt", label: "Schwarz matt", swatch: "#26272a", face: paint([0.022, 0.022, 0.023], 0, 0.62, 0.12, 0, 0.5) },
  { id: "bronze", label: "Bronze", swatch: "#7a5a3a", face: paint([0.33, 0.2, 0.105], 0.9, 0.42, 0.7) },
  { id: "gold", label: "Gold", swatch: "#b8923e", face: paint([0.68, 0.46, 0.14], 0.9, 0.4, 0.8) },
  { id: "weiss", label: "Weiß", swatch: "#eceded", face: paint([0.72, 0.72, 0.71], 0, 0.45, 1, 0, 0.06) },
  { id: "silberpoliert", label: "Silber, Lippe poliert", swatch: "linear-gradient(135deg,#b9bcc0 55%,#fff 55%)", face: paint([0.6, 0.605, 0.615], 0.85, 0.44, 0.8), lip: polished },
  { id: "schwarzpoliert", label: "Schwarz, Lippe poliert", swatch: "linear-gradient(135deg,#17181c 55%,#eee 55%)", face: paint([0.012, 0.012, 0.013], 0, 0.4, 1, 0, 0.05), lip: polished },
];

export const finish = (id: string): Finish => FINISHES.find((f) => f.id === id) ?? FINISHES[0]!;

export interface WheelSpec {
  design: string;
  finish: string;
  tire: TireSpec;
  tireText: { size: string; name: string };
  /** Einpresstiefe und Spurplatte in mm. */
  et: number;
  spacer: number;
  staticRadius: number;
  camberDeg: number;
  discRadius: number;
  /** Lage des Bremssattels: Winkel im Radsystem, Grad (0 = vorn, 90 = oben). */
  caliperDeg: number;
  /** 1 = volle Feinheit; kleiner = gröber für kleine Darstellungen. */
  detail: number;
}

const geometry = (m: Mesh): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.nor, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(m.uv, 2));
  g.setIndex(new THREE.BufferAttribute(m.idx, 1));
  return g;
};

const white = (() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})();

function material(u: LightUniforms, p: Paint, extra: Partial<Record<string, unknown>> = {}): THREE.RawShaderMaterial {
  const own: Record<string, THREE.IUniform> = {
    uTurn: { value: new THREE.Matrix3() },
    uBase: { value: new THREE.Vector3(...p.base) },
    uMetal: { value: p.metal },
    uRough: { value: p.rough },
    uCoat: { value: p.coat },
    uCoatRough: { value: p.coatRough },
    uFlake: { value: p.flake },
    uKind: { value: 0 },
    uSkin: { value: white },
    uSkinMap: { value: new THREE.Vector4(1, 1, 1, 1) },
    uTread: { value: new THREE.Vector4(70, 100, 7, 1) },
    uPhoto: { value: white },
    uPhotoMap: { value: new THREE.Vector4(1, 0, 1, 0) },
  };
  for (const [k, v] of Object.entries(extra)) own[k] = { value: v };
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...u, ...own }, side: THREE.DoubleSide });
}

/** Mesh, das seine Normalenmatrix (reine Drehung) selbst nachführt. */
function part(m: Mesh, mat: THREE.RawShaderMaterial, name: string): THREE.Mesh {
  const o = new THREE.Mesh(geometry(m), mat);
  o.name = name;
  o.frustumCulled = false;
  o.onBeforeRender = () => {
    if (mat.uniforms.uTurn) {
      (mat.uniforms.uTurn.value as THREE.Matrix3).setFromMatrix4(o.matrixWorld);
      mat.uniformsNeedUpdate = true;
    }
  };
  return o;
}

const RUBBER = paint([0.015, 0.015, 0.0155], 0, 0.76, 0, 0);
const IRON = paint([0.1, 0.085, 0.075], 0.35, 0.72, 0, 0);
const SWEPT = paint([0.42, 0.41, 0.4], 0.9, 0.36, 0, 0);
const STEEL = paint([0.075, 0.075, 0.08], 0.7, 0.45, 0.1, 0);
const CAST = paint([0.2, 0.195, 0.185], 0.3, 0.7, 0, 0);
const CAP = paint([0.02, 0.02, 0.022], 0, 0.3, 0.9, 0, 0.06);
const CHROME = paint([0.7, 0.7, 0.71], 1, 0.22, 0, 0);

const rimCache = new Map<string, { face: Mesh; lip: Mesh; barrel: Mesh; back: Mesh; cap: number; bolt: number }>();
const tireCache = new Map<string, { outer: Mesh; tread: Mesh; inner: Mesh; arc: number; radius: number; treadHalf: number }>();
const remember = <T,>(c: Map<string, T>, k: string, make: () => T, max = 10): T => {
  let v = c.get(k);
  if (!v) {
    v = make();
    c.set(k, v);
    if (c.size > max) c.delete(c.keys().next().value!);
  }
  return v;
};

/** Bremssattel: gerundeter Block über der Scheibe, dunkel hinter den Speichen. */
function caliper(radius: number, deg: number): Mesh {
  const list: Mesh[] = [];
  const seg = 14;
  const span = 0.36;
  const a0 = (deg * Math.PI) / 180;
  const b: number[] = [];
  const rows: [number, number][] = [
    [radius - 58, -30],
    [radius - 52, -22],
    [radius - 8, -20],
    [radius + 6, -26],
    [radius + 9, -40],
    [radius + 9, -70],
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  for (let j = 0; j <= seg; j++) {
    const t = a0 - span + (2 * span * j) / seg;
    const taper = 1 - 0.1 * Math.pow(Math.abs((2 * j) / seg - 1), 3);
    rows.forEach(([r, z], i) => {
      const p = rows[Math.max(0, i - 1)]!;
      const q = rows[Math.min(rows.length - 1, i + 1)]!;
      const dr = q[0] - p[0];
      const dz = q[1] - p[1];
      pos.push(r * taper * Math.cos(t), r * taper * Math.sin(t), z - (1 - taper) * 60);
      const l = Math.hypot(dr, dz) || 1;
      nor.push((-dz / l) * Math.cos(t), (-dz / l) * Math.sin(t), dr / l);
    });
  }
  const n = rows.length;
  for (let j = 0; j < seg; j++) for (let i = 0; i < n - 1; i++) b.push(j * n + i, (j + 1) * n + i, (j + 1) * n + i + 1, j * n + i, (j + 1) * n + i + 1, j * n + i + 1);
  list.push({ pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array((pos.length / 3) * 2), idx: new Uint32Array(b) });
  return merge(list);
}

/**
 * Rad als Gruppe. Ursprung: Radachse in der Radanlagefläche der Nabe; z zeigt nach außen.
 * Bremse bleibt am Fahrzeug, Felge und Reifen wandern mit Einpresstiefe und Platte.
 */
export function buildWheel(s: WheelSpec, u: LightUniforms, capTexture?: THREE.Texture | null): THREE.Group {
  const design = DESIGNS[s.design] ?? DESIGNS.styling68!;
  const { rimInch: inch, rimJ: J } = s.tire;
  const mount = (J * 25.4) / 2 + FLANGE_TOP - s.et;
  const rim = remember(rimCache, [design.id, inch, J, mount.toFixed(1), s.detail].join("|"), () => {
    const f = fitDesign(design, inch, mount);
    const r = rimMeshes({ inch, J, lip: design.lip }, Math.round(60 + 120 * s.detail));
    return { face: faceMesh({ ...f.face, spacing: 4.2 / Math.max(0.35, s.detail) }), ...r, cap: f.cap, bolt: f.bolt };
  });
  const tire = remember(tireCache, JSON.stringify([s.tire, s.staticRadius, s.camberDeg.toFixed(1), s.detail]), () => {
    const shape = tireShape(s.tire);
    const m = tireMeshes(shape, { staticRadius: s.staticRadius, camberDeg: s.camberDeg, segments: Math.round(90 + 130 * s.detail) });
    const wall = section(shape, 0).filter((p) => p.part === "outer");
    return { ...m, arc: Math.max(...wall.map((p) => p.v)), radius: (shape.flange + shape.outerRadius) / 2, treadHalf: shape.treadHalf };
  });
  const look = finish(s.finish);
  const g = new THREE.Group();
  const out = mount + s.spacer;
  const at = (o: THREE.Object3D, z: number, x = 0, y = 0) => {
    o.position.set(x, y, z);
    g.add(o);
    return o;
  };
  at(part(rim.face, material(u, look.face), "face"), out);
  // Im Bett sitzt Bremsstaub: gleiche Farbe, aber dunkler und stumpfer
  const f = look.face;
  at(part(rim.barrel, material(u, { ...f, base: f.base.map((v) => v * 0.5) as Paint["base"], rough: Math.min(0.8, f.rough + 0.12), coat: f.coat * 0.45 }), "barrel"), out);
  at(part(rim.lip, material(u, look.lip ?? look.face), "lip"), out);
  at(part(rim.back, material(u, look.lip ?? look.face), "back"), out);
  const cap = capMesh();
  at(part(cap.disc, material(u, CAP, capTexture ? { uKind: 3, uPhoto: capTexture, uPhotoMap: new THREE.Vector4(1 / 68, 0, 1, 1) } : {}), "cap"), out - rim.cap);
  at(part(cap.ring, material(u, CHROME), "ring"), out - rim.cap);
  const bolt = boltMesh();
  const bolts = merge(
    Array.from({ length: 5 }, (_, i) => {
      const a = ((90 - design.boltAngle - 72 * i) * Math.PI) / 180;
      const m = turned(bolt, 0.3 * i);
      for (let k = 0; k < m.pos.length; k += 3) {
        m.pos[k]! += 60 * Math.cos(a);
        m.pos[k + 1]! += 60 * Math.sin(a);
      }
      return m;
    }),
  );
  at(part(bolts, material(u, STEEL), "bolts"), out - rim.bolt);
  if (design.valve !== undefined && design.lip === "step") {
    const v = part(valveMesh(), material(u, RUBBER), "valve");
    const a = ((90 - design.valve) * Math.PI) / 180;
    const r = flangeRadius(inch) - 33;
    // Schaft zeigt schräg nach außen und zur Achse
    v.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-Math.cos(a) * 0.5, -Math.sin(a) * 0.5, 0.87).normalize());
    const hold = new THREE.Group();
    hold.name = "valveHold";
    hold.add(v);
    at(hold, out);
    v.position.set(r * Math.cos(a), r * Math.sin(a), -24);
  }
  const mid = out - (J * 25.4) / 2 - FLANGE_TOP;
  const skin = tireSkin({ size: s.tireText.size, name: s.tireText.name, arc: Math.round(tire.arc), radius: Math.round(tire.radius), blocks: 68 });
  at(part(tire.outer, material(u, RUBBER, { uKind: 1, uSkin: skin, uSkinMap: new THREE.Vector4(1 / tire.arc, SKIN_RELIEF, 1 / SKIN_W, 1 / SKIN_H) }), "tireOuter"), mid);
  at(part(tire.tread, material(u, RUBBER, { uKind: 2, uTread: new THREE.Vector4(68, tire.treadHalf, 7, 1) }), "tireTread"), mid);
  at(part(tire.inner, material(u, RUBBER), "tireInner"), mid);
  const disc = discMesh(s.discRadius);
  at(part(disc.iron, material(u, IRON), "iron"), s.spacer * 0);
  at(part(disc.swept, material(u, SWEPT, { uKind: 4 }), "swept"), 0);
  at(part(caliper(s.discRadius, s.caliperDeg), material(u, CAST), "caliper"), 0);
  return g;
}

/** Drehung des Rads im Betrachtersinn; Reifen und Bremse bleiben stehen (Aufstand). */
export function spinRim(g: THREE.Group, rad: number) {
  for (const o of g.children) if (!["iron", "swept", "caliper", "tireOuter", "tireTread", "tireInner"].includes(o.name)) o.rotation.z = rad;
}

export function disposeWheel(g: THREE.Group) {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
}
