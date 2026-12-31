// Radlauf rund um das Rad: kleinster Abstand Reifen ↔ Kotflügel, Kontakt beim Einfedern, Radabdeckung.
//
// Der Reifen ist ein Drehkörper. Zu jedem Punkt am Blech liegt die nächste Stelle des Reifens deshalb
// in der Ebene durch Radachse und Blechpunkt: Der räumliche Abstand wird dort zum ebenen Abstand
// zwischen Blechpunkt (seitlich, Halbmesser) und Reifenprofil. Gerechnet wird rund um den Radlauf,
// nicht nur oben – bei Tieferlegung liegt die engste Stelle oft schräg davor oder dahinter.
//
// System des Rads: x nach vorn, y nach außen ab Radanlagefläche, z nach oben ab Radmitte. Alles mm.
//
// Vereinfachungen (dokumentiert): keine Lenkung, keine Längsneigung der Karosserie (< 1°), Reifen
// oben unbelastet. Die Form der Ausstellung stammt aus dem vermessenen Karosseriemodell, ihre
// seitliche Lage oben aus dem gemessenen Maß der Radlaufkante.
import { toRad } from "./units";

export interface ArchField {
  /** Radmitte des Karosseriemodells: x, z. */
  mitte: [number, number];
  /** Winkel um die Radmitte, Grad: 0 = vorn, 90 = oben, 180 = hinten. */
  winkel: number[];
  /** Halbmesser der Radlaufkante je Winkel. */
  radius: number[];
  /** Abstände von der Kante radial ins Blech hinein; erster Wert 0. */
  rho: number[];
  /** Seitliche Lage der Außenhaut ab Fahrzeugmitte, je Winkel und Abstand. */
  aussen: number[][];
}

export type Vec3 = [number, number, number];
/** Reifenprofil von der äußeren Flanke über die Lauffläche zur inneren: seitlich ab Radanlagefläche, Halbmesser. */
export type Profile = readonly (readonly [number, number])[];

export interface ArchPose {
  /** Radmitte → Radlaufkante oben. */
  height: number;
  /** Radlaufkante oben, seitlich ab Radanlagefläche. */
  edge: number;
  /** Sturz zur Karosserie, − = oben nach innen. */
  camberDeg: number;
  /** Bördelkante: Breite nach innen. */
  flange: number;
}

export type ArchPart = "kante" | "boerdel" | "innen";

export interface ArchGap {
  /** Luft in mm; negativ = so tief überschneiden sich Reifen und Blech. */
  gap: number;
  /** Winkel am Radlauf, Grad. */
  angle: number;
  part: ArchPart;
  body: Vec3;
  tire: Vec3;
}

/** Blechstärke Kotflügel. */
const SHEET = 1;

/** Index des Winkels, der der Senkrechten am nächsten liegt. */
const topIndex = (f: ArchField) => f.winkel.reduce((b, a, i) => (Math.abs(a - 90) < Math.abs(f.winkel[b]! - 90) ? i : b), 0);

interface Seg {
  d: number;
  /** nächste Punkte auf erster und zweiter Strecke */
  p: [number, number];
  q: [number, number];
}

function closestSeg(a: readonly [number, number], b: readonly [number, number], c: readonly [number, number], e: readonly [number, number]): Seg {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const vx = e[0] - c[0];
  const vy = e[1] - c[1];
  const wx = a[0] - c[0];
  const wy = a[1] - c[1];
  const A = ux * ux + uy * uy;
  const B = ux * vx + uy * vy;
  const C = vx * vx + vy * vy;
  const D = ux * wx + uy * wy;
  const E = vx * wx + vy * wy;
  const det = A * C - B * B;
  const cl = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  let s = det > 1e-9 ? cl((B * E - C * D) / det) : 0;
  let t = C > 1e-9 ? (B * s + E) / C : 0;
  if (t < 0 || t > 1) {
    t = cl(t);
    s = A > 1e-9 ? cl((B * t - D) / A) : 0;
  }
  const p: [number, number] = [a[0] + ux * s, a[1] + uy * s];
  const q: [number, number] = [c[0] + vx * t, c[1] + vy * t];
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), p, q };
}

/** Kürzeste Verbindung von der Strecke a–b zum Profil. */
function nearest(a: readonly [number, number], b: readonly [number, number], profile: Profile): Seg {
  let best = closestSeg(a, b, profile[0]!, profile[1]!);
  for (let m = 1; m < profile.length - 1; m++) {
    const s = closestSeg(a, b, profile[m]!, profile[m + 1]!);
    if (s.d < best.d) best = s;
  }
  return best;
}

function inside(p: readonly [number, number], poly: Profile): boolean {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i]!, poly[j]!];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) on = !on;
  }
  return on;
}

/** Punkte am Blech zu einem Winkel: Bördelkante innen → Kante → Innenseite der Ausstellung nach oben. */
function sheet(f: ArchField, i: number, top: number, pose: ArchPose): { p: Vec3; part: ArchPart }[] {
  const a = toRad(f.winkel[i]!);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const z0 = pose.height - f.radius[top]!;
  const at = (rho: number, y: number): Vec3 => {
    const r = f.radius[i]! + rho;
    return [r * c, y - f.aussen[top]![0]! + pose.edge, r * s + z0];
  };
  const y = f.aussen[i]!;
  const fl = Math.max(0, pose.flange);
  const out: { p: Vec3; part: ArchPart }[] = [{ p: at(0, y[0]!), part: "kante" }];
  if (fl > 0) out.unshift({ p: at(0, y[0]! - fl), part: "boerdel" });
  f.rho.forEach((rho, j) => {
    if (j) out.push({ p: at(rho, y[j]! - SHEET), part: "innen" });
  });
  return out;
}

/** Blechpunkt in der Ebene durch die Radachse: Lage entlang der Achse und Halbmesser. */
const meridian = (p: Vec3, cg: number, sg: number): [number, number] => [p[1] * cg - p[2] * sg, Math.hypot(p[0], p[1] * sg + p[2] * cg)];

/** Winkel der Ebene durch die Radachse, in der ein Punkt liegt: 0 = vorn, 90 = oben. */
export function planeAngle(p: Vec3, camberDeg: number): number {
  const g = toRad(camberDeg);
  return (Math.atan2(p[1] * Math.sin(g) + p[2] * Math.cos(g), p[0]) * 180) / Math.PI;
}

/** Aus der Ebene durch die Radachse zurück in den Raum. q: seitlich entlang der Achse, Halbmesser. */
export function fromPlane(deg: number, camberDeg: number, q: readonly [number, number]): Vec3 {
  const [w, g] = [toRad(deg), toRad(camberDeg)];
  const up = Math.sin(w) * q[1];
  return [Math.cos(w) * q[1], q[0] * Math.cos(g) + up * Math.sin(g), -q[0] * Math.sin(g) + up * Math.cos(g)];
}

/** Berührt der Reifen das Blech? Nur die Frage ja oder nein, dafür schnell. */
export function touches(f: ArchField, profile: Profile, pose: ArchPose, from = 0, to = 180): boolean {
  const top = topIndex(f);
  const g = toRad(pose.camberDeg);
  const [cg, sg] = [Math.cos(g), Math.sin(g)];
  const reach = Math.max(...profile.map((q) => q[1]));
  for (let i = 0; i < f.winkel.length; i++) {
    if (f.winkel[i]! < from || f.winkel[i]! > to) continue;
    const pts = sheet(f, i, top, pose).map(({ p }) => meridian(p, cg, sg));
    for (let k = 0; k < pts.length; k++) {
      if (pts[k]![1] < reach && inside(pts[k]!, profile)) return true;
      const n = pts[k + 1];
      if (!n) continue;
      const m: [number, number] = [(pts[k]![0] + n[0]) / 2, (pts[k]![1] + n[1]) / 2];
      if (m[1] < reach && inside(m, profile)) return true;
    }
  }
  return false;
}

/** Kleinster Abstand zwischen Reifen und Kotflügel. from/to begrenzen den Bereich am Radlauf. */
export function archGap(f: ArchField, profile: Profile, pose: ArchPose, from = 0, to = 180): ArchGap {
  const top = topIndex(f);
  const g = toRad(pose.camberDeg);
  const [cg, sg] = [Math.cos(g), Math.sin(g)];
  let best = null as ArchGap | null;
  let deepest = 0;
  const reach = Math.max(...profile.map((q) => q[1]));
  for (let i = 0; i < f.winkel.length; i++) {
    const angle = f.winkel[i]!;
    if (angle < from || angle > to) continue;
    const pts = sheet(f, i, top, pose);
    // in die Ebene durch Radachse und Blechpunkt: seitlich entlang der Achse, Halbmesser
    const flat = pts.map(({ p }) => meridian(p, cg, sg));
    // schon radial weiter weg als die bisher engste Stelle
    if (best && Math.min(...flat.map((q) => q[1])) - reach > best.gap) continue;
    const back = (k: number, q: readonly [number, number]): Vec3 => fromPlane(planeAngle(pts[k]!.p, pose.camberDeg), pose.camberDeg, q);
    // Punkte, die im Reifen stecken: der tiefste zählt
    let hit = false;
    flat.forEach((p, k) => {
      if (!inside(p, profile)) return;
      hit = true;
      const s = nearest(p, p, profile);
      if (s.d > deepest) {
        deepest = s.d;
        best = { gap: -s.d, angle, part: pts[k]!.part, body: pts[k]!.p, tire: back(k, s.q) };
      }
    });
    if (hit || deepest > 0) continue;
    for (let k = 0; k < flat.length - 1; k++) {
      const [a, b] = [flat[k]!, flat[k + 1]!];
      const s = nearest(a, b, profile);
      if (best && s.d >= best.gap) continue;
      const h = Math.min(1, Math.hypot(s.p[0] - a[0], s.p[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1));
      const [p, q] = [pts[k]!.p, pts[k + 1]!.p];
      best = {
        gap: s.d,
        angle,
        part: pts[h > 0.5 ? k + 1 : k]!.part,
        body: [p[0] + (q[0] - p[0]) * h, p[1] + (q[1] - p[1]) * h, p[2] + (q[2] - p[2]) * h],
        tire: back(k, s.q),
      };
    }
  }
  if (!best) throw new Error("Radlauf: keine Punkte im gewählten Bereich");
  return best;
}

export interface ArchCut {
  /** Kürzester Abstand in dieser Ebene. */
  gap: ArchGap;
  /** So weit liegt die breiteste Stelle des Reifens innerhalb der Radlaufkante; negativ = steht über. */
  side: number;
  /** So weit liegt die Kante radial über der Lauffläche; negativ = der Reifen taucht hinter die Kante. */
  over: number;
  /** Radlaufkante in der Ebene: seitlich, Halbmesser. */
  edge: [number, number];
  /** Breiteste Stelle des Reifens außen und Scheitel der Lauffläche. */
  widest: [number, number];
  crown: number;
}

/** Radlauf in genau einer Ebene durch die Radachse. Zwischen den Stützstellen wird gemittelt. */
export function archAt(f: ArchField, profile: Profile, pose: ArchPose, deg: number): ArchCut {
  const top = topIndex(f);
  const g = toRad(pose.camberDeg);
  const [cg, sg] = [Math.cos(g), Math.sin(g)];
  const n = f.winkel.length;
  const at = f.winkel.map((_, i) => planeAngle(sheet(f, i, top, { ...pose, flange: 0 })[0]!.p, pose.camberDeg));
  let i = 0;
  while (i < n - 2 && at[i + 1]! < deg) i++;
  const t = Math.min(1, Math.max(0, (deg - at[i]!) / (at[i + 1]! - at[i]!)));
  const mix = (a: number, b: number) => a + (b - a) * t;
  const angle = mix(f.winkel[i]!, f.winkel[i + 1]!);
  // erste Zeile hält den Bezug oben, zweite ist die gesuchte Stelle
  const one: ArchField = {
    ...f,
    winkel: [90, angle],
    radius: [f.radius[top]!, mix(f.radius[i]!, f.radius[i + 1]!)],
    aussen: [f.aussen[top]!, f.aussen[i]!.map((y, k) => mix(y, f.aussen[i + 1]![k]!))],
  };
  const gap = archGap(one, profile, pose, angle - 1e-6, angle + 1e-6);
  const edge = meridian(sheet(one, 1, 0, { ...pose, flange: 0 })[0]!.p, cg, sg);
  const wide = profile.reduce((b, q) => (q[0] > b[0] ? q : b));
  const crown = Math.max(...profile.map((q) => q[1]));
  return { gap: { ...gap, angle: deg }, side: edge[0] - wide[0], over: edge[1] - crown, edge, widest: [wide[0], wide[1]], crown };
}

export interface Contact {
  /** Einfederweg bis zum Kontakt, mm; null = bis `max` frei. */
  travel: number | null;
  max: number;
  /** Stelle beim Kontakt, sonst die engste bei `max`. */
  at: ArchGap;
}

/** Bereich am Radlauf, in dem ein einfederndes Rad das Blech treffen kann. */
const CONTACT_FROM = 35;
const CONTACT_TO = 160;

/** Einfederweg bis zur ersten Berührung; null = bis max frei. */
export function freeTravel(f: ArchField, profile: Profile, pose: (travel: number) => ArchPose, max = 90, step = 6): number | null {
  const hit = (t: number) => touches(f, profile, pose(t), CONTACT_FROM, CONTACT_TO);
  if (hit(0)) return 0;
  for (let t = step; t < max + step; t += step) {
    const end = Math.min(t, max);
    if (!hit(end)) continue;
    let [lo, hi] = [t - step, end];
    for (let i = 0; i < 6; i++) {
      const m = (lo + hi) / 2;
      if (hit(m)) hi = m;
      else lo = m;
    }
    return hi;
  }
  return null;
}

/** Wie weit das Rad einfedern kann, bis der Reifen das Blech berührt, und wo. */
export function contactTravel(f: ArchField, profile: Profile, pose: (travel: number) => ArchPose, max = 90, step = 6): Contact {
  const travel = freeTravel(f, profile, pose, max, step);
  return { travel, max, at: archGap(f, profile, pose(travel ?? max), CONTACT_FROM, CONTACT_TO) };
}

export interface Cover {
  /** So weit deckt das Blech den Reifen seitlich ab; negativ = Reifen steht über. */
  margin: number;
  angle: number;
}

/** Bereich der Radabdeckung: 30° vor bis 50° hinter der Senkrechten durch die Radmitte. */
export const COVER_FROM = 60;
export const COVER_TO = 140;

/** Radabdeckung: kleinster seitlicher Überstand der Kante über die breiteste Stelle des Reifens. */
export function coverage(f: ArchField, widest: readonly [number, number], pose: ArchPose): Cover {
  const top = topIndex(f);
  const g = toRad(pose.camberDeg);
  let best: Cover | null = null;
  for (let i = 0; i < f.winkel.length; i++) {
    const angle = f.winkel[i]!;
    if (angle < COVER_FROM || angle > COVER_TO) continue;
    const edge = f.aussen[i]![0]! - f.aussen[top]![0]! + pose.edge;
    const tire = widest[0] * Math.cos(g) + widest[1] * Math.sin(toRad(angle)) * Math.sin(g);
    if (!best || edge - tire < best.margin) best = { margin: edge - tire, angle };
  }
  if (!best) throw new Error("Radlauf: Bereich der Radabdeckung fehlt");
  return best;
}

/** Stelle am Radlauf in Worten. */
export function whereOnArch(angle: number): string {
  if (angle < 55) return "vorn am Radlauf";
  if (angle < 80) return "schräg vorn oben";
  if (angle <= 100) return "oben";
  if (angle <= 125) return "schräg hinten oben";
  return "hinten am Radlauf";
}
