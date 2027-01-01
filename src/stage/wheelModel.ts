// Rad für die Bühne: Netze aus src/shape, Materialien, Lage am Fahrzeug.
import * as THREE from "three";
import { boltMesh, capMesh, discMesh, faceMesh, FLANGE_TOP, rimMeshes, studMesh, tuckIn, valveMesh, type RimSpec } from "../shape/wheelShape";
import { fitDesign, wheelDesign } from "../shape/wheelDesigns";
import { merge, turned, type Mesh } from "../shape/mesh";
import { flangeRadius } from "../shape/rimNorm";
import { section, tireMeshes, tireShape, type TireSpec } from "../shape/tireShape";
import { FRAG, VERT } from "./shaders";
import type { LightUniforms } from "./shot";
import { SKIN_H, SKIN_RELIEF, SKIN_W, tireSkin } from "./tireSkin";
import { finish, paint, type Paint } from "./finishes";
import { slim, type SlimOptions } from "../shape/slim";

export { FINISHES } from "./finishes";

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

/** Womit die Teile gezeichnet werden: Fotobühne (Licht je Bildpunkt) oder drehbare Bühne (Licht je Netzpunkt). */
export interface PartKit {
  uniforms: Record<string, THREE.IUniform>;
  fragment: string;
  defines: Record<string, unknown>;
  /** Netze ausdünnen (drehbare Bühne): Name des Teils → Vorgaben; null = Teil weglassen. */
  slim?: Record<string, SlimOptions | null>;
}
const photoKit = (u: LightUniforms): PartKit => ({ uniforms: u, fragment: FRAG, defines: {} });

export function material(kit: PartKit, p: Paint, extra: Partial<Record<string, unknown>> = {}): THREE.RawShaderMaterial {
  const own: Record<string, THREE.IUniform> = {
    uTurn: { value: new THREE.Matrix3() },
    uBakeAt: { value: 0 },
    uBase: { value: new THREE.Vector3(...p.base) },
    uMetal: { value: p.metal },
    uRough: { value: p.rough },
    uCoat: { value: p.coat },
    uCoatRough: { value: p.coatRough },
    uFlake: { value: p.flake },
    uOwn: { value: 0 },
    uKind: { value: 0 },
    uSkin: { value: white },
    uSkinMap: { value: new THREE.Vector4(1, 1, 1, 1) },
    uTread: { value: new THREE.Vector4(70, 100, 7, 1) },
    uPhoto: { value: white },
    uPhotoMap: { value: new THREE.Vector4(1, 0, 1, 0) },
  };
  for (const [k, v] of Object.entries(extra)) own[k] = { value: v };
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: kit.fragment, defines: { ...kit.defines }, uniforms: { ...kit.uniforms, ...own }, side: THREE.DoubleSide });
}

/** Mesh, das seine Normalenmatrix (reine Drehung) selbst nachführt. */
function makePart(m: Mesh, mat: THREE.RawShaderMaterial, name: string): THREE.Mesh {
  const o = new THREE.Mesh(geometry(m), mat);
  o.name = name;
  return turning(o, mat);
}

export function turning<T extends THREE.Mesh | THREE.Points>(o: T, mat: THREE.RawShaderMaterial): T {
  o.frustumCulled = false;
  o.onBeforeRender = (_gl, _scene, _cam, _geo, used) => {
    // Schattenlauf mit gemeinsamem Material: jede Form bringt ihre Schnittebene selbst mit
    const u = (used as THREE.RawShaderMaterial).uniforms;
    if (used !== mat && u?.uCut && o.userData.cut) {
      u.uCut.value = o.userData.cut;
      (used as THREE.RawShaderMaterial).uniformsNeedUpdate = true;
    }
    if (mat.uniforms?.uTurn) {
      (mat.uniforms.uTurn.value as THREE.Matrix3).setFromMatrix4(o.matrixWorld);
      mat.uniformsNeedUpdate = true;
    }
  };
  return o;
}

const RUBBER = paint([0.015, 0.015, 0.0155], 0, 0.76, 0, 0);
const IRON = paint([0.055, 0.045, 0.038], 0.3, 0.78, 0, 0);
const SWEPT = paint([0.4, 0.375, 0.33], 0.9, 0.36, 0, 0);
const STEEL = paint([0.17, 0.17, 0.175], 0.6, 0.58, 0, 0);
const CAST = paint([0.2, 0.195, 0.185], 0.3, 0.7, 0, 0);
const CAP = paint([0.02, 0.02, 0.022], 0, 0.3, 0.9, 0, 0.06);
const CHROME = paint([0.7, 0.7, 0.71], 1, 0.22, 0, 0);

/** Nabendeckel ohne Markenzeichen: lackierter Ring um eine satinierte Scheibe. */
let plainCap: THREE.DataTexture | null = null;
export function neutralCap(): THREE.DataTexture {
  if (plainCap) return plainCap;
  const n = 192;
  const px = new Uint8Array(n * n * 4);
  const soft = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2) / (n / 2);
      const metal = 1 - soft(0.6, 0.615, r) + soft(0.655, 0.665, r) * (1 - soft(0.69, 0.7, r));
      const v = 5 + (150 + 8 * Math.sin(r * 210)) * metal;
      px.set([v, v, v * 1.01, 255 * (1 - metal)], (j * n + i) * 4);
    }
  const t = new THREE.DataTexture(px, n, n);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  plainCap = t;
  return t;
}

const rimCache = new Map<string, { face: Mesh; lip: Mesh; barrel: Mesh; back: Mesh; cap: number; bolt: number; lipDepth: number }>();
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
export function buildWheel(s: WheelSpec, u: LightUniforms, capTexture?: THREE.Texture | null, kit: PartKit = photoKit(u)): THREE.Group {
  const design = wheelDesign(s.design);
  const { rimInch: inch, rimJ: J } = s.tire;
  const mount = (J * 25.4) / 2 + FLANGE_TOP - s.et;
  const rim = remember(rimCache, [design.id, inch, J, mount.toFixed(1), s.detail].join("|"), () => {
    const f = fitDesign(design, inch, mount);
    const bed: RimSpec = { inch, J, lip: design.lip, lipDepth: f.lipDepth };
    const r = rimMeshes(bed, Math.round(60 + 120 * s.detail));
    return { face: tuckIn(faceMesh({ ...f.face, spacing: 4.2 / Math.max(0.35, s.detail) }), bed), ...r, cap: f.cap, bolt: f.bolt, lipDepth: f.lipDepth };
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
  const part = (m: Mesh, mat: THREE.RawShaderMaterial, name: string) => {
    const o = kit.slim?.[name];
    return makePart(o ? slim(m, o) : m, mat, name);
  };
  const at = (o: THREE.Object3D, z: number, x = 0, y = 0) => {
    o.position.set(x, y, z);
    g.add(o);
    return o;
  };
  at(part(rim.face, material(kit, look.face), "face"), out);
  // Das Bett ist lackiert wie der Stern; hinter der Lippe liegt Schmutz
  const f = look.face;
  at(part(rim.barrel, material(kit, { ...f, base: f.base.map((v) => v * 0.92) as Paint["base"] }, { uKind: 6, uTread: new THREE.Vector4(0.17, 0.16, 0.135, design.lip === "step" ? 1 : 0.5), uPhotoMap: new THREE.Vector4(flangeRadius(inch), 0, 0, 0) }), "barrel"), out);
  at(part(rim.lip, material(kit, look.lip ?? look.face), "lip"), out);
  at(part(rim.back, material(kit, look.lip ?? look.face), "back"), out);
  const cap = capMesh();
  const face = design.badge && capTexture ? capTexture : neutralCap();
  at(part(cap.disc, material(kit, CAP, { uKind: 3, uPhoto: face, uPhotoMap: new THREE.Vector4(1 / 68, 0, 1, 1) }), "cap"), out - rim.cap);
  at(part(cap.ring, material(kit, CHROME), "ring"), out - rim.cap);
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
  if (!design.covered) at(part(bolts, material(kit, STEEL), "bolts"), out - rim.bolt);
  if (design.studs) {
    const { count, inset } = design.studs;
    const stud = studMesh();
    const r0 = flangeRadius(inch) - inset;
    const all = merge(
      Array.from({ length: count }, (_, i) => {
        const a = (Math.PI * 2 * (i + 0.5)) / count;
        const m = turned(stud, i);
        for (let k = 0; k < m.pos.length; k += 3) {
          m.pos[k]! += r0 * Math.cos(a);
          m.pos[k + 1]! += r0 * Math.sin(a);
        }
        return m;
      }),
    );
    at(part(all, material(kit, CHROME), "studs"), out - rim.lipDepth);
  }
  if (design.valve !== undefined && design.lip === "step") {
    const v = part(valveMesh(), material(kit, RUBBER), "valve");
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
  at(part(tire.outer, material(kit, RUBBER, { uKind: 1, uSkin: skin, uSkinMap: new THREE.Vector4(1 / tire.arc, SKIN_RELIEF, 1 / SKIN_W, 1 / SKIN_H) }), "tireOuter"), mid);
  at(part(tire.tread, material(kit, RUBBER, { uKind: 2, uTread: new THREE.Vector4(68, tire.treadHalf, 7, 1) }), "tireTread"), mid);
  if (kit.slim?.tireInner !== null) at(part(tire.inner, material(kit, RUBBER), "tireInner"), mid);
  const disc = discMesh(s.discRadius);
  at(part(disc.iron, material(kit, IRON), "iron"), s.spacer * 0);
  at(part(disc.swept, material(kit, SWEPT, { uKind: 4 }), "swept"), 0);
  at(part(caliper(s.discRadius, s.caliperDeg), material(kit, CAST), "caliper"), 0);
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
