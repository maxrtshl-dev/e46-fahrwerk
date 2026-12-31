// Kamera und Radlage eines vermessenen Fotos.
import * as THREE from "three";
import type { ShotView } from "./shot";

export interface WheelPose {
  /** Mitte der äußeren Hornebene des Rads, das auf dem Foto montiert ist (Fahrzeugsystem, mm). */
  center: [number, number, number];
  steerDeg: number;
  /** Sturz zur Fahrbahn, − = oben nach innen. */
  camberDeg: number;
  /** Drehwinkel der Felge, Grad. */
  spinDeg: number;
  /** Montiertes Rad: Abstand Hornebene → Radanlagefläche. */
  mount: number;
}

export interface PhotoCalibration {
  size: [number, number];
  f: number;
  /** Fahrzeug → Kamera (x rechts, y unten, z nach vorn), zeilenweise. */
  R: number[];
  C: [number, number, number];
  /** Welche Fahrzeugseite zu sehen ist: −1 rechts, +1 links. */
  side: -1 | 1;
  front: WheelPose;
  rear: WheelPose;
}

export function photoView(c: PhotoCalibration, crop: { x: number; y: number; w: number; h: number }): ShotView {
  const R = c.R;
  const view = new THREE.Matrix4().set(R[0]!, R[1]!, R[2]!, 0, -R[3]!, -R[4]!, -R[5]!, 0, -R[6]!, -R[7]!, -R[8]!, 0, 0, 0, 0, 1);
  view.multiply(new THREE.Matrix4().makeTranslation(-c.C[0], -c.C[1], -c.C[2]));
  const cx = c.size[0] / 2;
  const cy = c.size[1] / 2;
  const near = 500;
  const far = 14000;
  const projection = new THREE.Matrix4().set(
    (2 * c.f) / crop.w, 0, -((2 * (cx - crop.x)) / crop.w - 1), 0,
    0, (2 * c.f) / crop.h, -(1 - (2 * (cy - crop.y)) / crop.h), 0,
    0, 0, -(far + near) / (far - near), (-2 * far * near) / (far - near),
    0, 0, -1, 0,
  );
  return { projection, view, eye: new THREE.Vector3(...c.C) };
}

export function project(c: PhotoCalibration, x: number, y: number, z: number): [number, number, number] {
  const R = c.R;
  const [a, b, d] = [x - c.C[0], y - c.C[1], z - c.C[2]];
  const X = R[0]! * a + R[1]! * b + R[2]! * d;
  const Y = R[3]! * a + R[4]! * b + R[5]! * d;
  const Z = R[6]! * a + R[7]! * b + R[8]! * d;
  return [(X / Z) * c.f + c.size[0] / 2, (Y / Z) * c.f + c.size[1] / 2, Z];
}

/** Radachse nach außen aus Lenkwinkel und Sturz. */
export function outward(side: -1 | 1, camberDeg: number, steerDeg: number): THREE.Vector3 {
  const g = (camberDeg * Math.PI) / 180;
  const l = (steerDeg * Math.PI) / 180;
  const n = new THREE.Vector3(0, side * Math.cos(g), -Math.sin(g));
  return n.applyAxisAngle(new THREE.Vector3(0, 0, 1), l);
}

/** Matrix des Radsystems (Ursprung: Radanlagefläche) im Fahrzeugsystem. */
export function wheelMatrix(hub: THREE.Vector3, out: THREE.Vector3): THREE.Matrix4 {
  const up = new THREE.Vector3(0, 0, 1).addScaledVector(out, -out.z).normalize();
  const x = new THREE.Vector3().crossVectors(up, out);
  return new THREE.Matrix4().makeBasis(x, up, out).setPosition(hub);
}
