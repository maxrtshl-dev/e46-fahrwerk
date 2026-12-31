// Radhaus-Rechnung für den eingestellten Stand: kleinster Abstand zum Kotflügel, Kontakt beim Einfedern, Radabdeckung.
import { archAt, archGap, contactTravel, coverage, freeTravel, planeAngle, type ArchCut, type ArchGap, type ArchPose, type Contact, type Cover, type Profile } from "../core/arch";
import type { E46Data } from "../core/data";
import { req } from "../core/data";
import { frontGeometryFromData, solveFront } from "../core/frontMcPherson";
import { rearGeometryFromData, solveRear } from "../core/rearAxle";
import { wheelTravel } from "../core/rideHeight";
import { ARCHES } from "../db/arch";
import { section, tireShape, type TireSpec } from "../shape/tireShape";
import { parseTireSize, sectionWidthOnRim } from "../core/tire";
import { parseDegMin } from "../core/units";
import { norm } from "../db/tires";
import type { CarStageState, Side } from "../stage/car/stage";
import type { Computed } from "./compute";
import { sectionWidth, tireSpec, type AxleKey } from "./stageState";
import { baseData, type Setup } from "./store";

/** Betriebsmaß: Reifen dürfen im Betrieb bis 4 % breiter sein als das Nennmaß. */
export const OPERATING_WIDTH = 1.04;
/** So weit wird der Einfederweg höchstens durchgespielt, mm. */
export const TRAVEL_MAX = 90;

export interface ArchCheck {
  /** Lage im Radhaus, wie sie gerade eingestellt ist (mit Federn und Wanken). */
  pose: ArchPose;
  gap: ArchGap;
  /** Einfederweg ab dem Stand ohne Belastung. */
  contact: Contact;
  /** Kontakt an den Grenzen der Kantenlage: ungünstig und günstig. */
  contactRange: [number | null, number | null];
  cover: Cover;
  /** So viel weiter außen als bei der Kombination ab Werk auf Serienhöhe steht der Reifen, mm (− = weiter innen). */
  beyondStock: number;
  /** Unsicherheit der seitlichen Lage der Kante, ± mm. */
  tolerance: number;
  /** Bördelkante ist noch eine Annahme. */
  flangeGuess: boolean;
}

const cache = new Map<string, Profile>();
/** Reifenprofil um die Felgenmitte, ohne Rillen, auf das Nötige ausgedünnt. */
export function tireProfile(spec: TireSpec): Profile {
  const key = JSON.stringify(spec);
  let p = cache.get(key);
  if (!p) {
    const s = section(tireShape(spec), 0).filter((q) => q.v > -1 || q.part === "tread");
    const half = s.filter((q) => q.part === "outer" && q.a > 0);
    const out: [number, number][] = [];
    // Abweichung höchstens 0,15 mm: dichte Punkte nur, wo die Flanke krumm ist
    const pts = half.map((q): [number, number] => [q.a, q.r]);
    const keep = (i: number, j: number) => {
      const [a, b] = [pts[i]!, pts[j]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let worst = 0;
      let at = -1;
      for (let k = i + 1; k < j; k++) {
        const d = Math.abs((pts[k]![0] - a[0]) * (b[1] - a[1]) - (pts[k]![1] - a[1]) * (b[0] - a[0])) / l;
        if (d > worst) [worst, at] = [d, k];
      }
      if (worst > 0.15) {
        keep(i, at);
        keep(at, j);
      } else out.push(b);
    };
    out.push(pts[0]!);
    keep(0, pts.length - 1);
    // Krone: höchster Punkt in der Mitte
    const crown = Math.max(...s.map((q) => q.r));
    p = [...out, [out[out.length - 1]![0] * 0.5, crown - 0.3], [0, crown], [-out[out.length - 1]![0] * 0.5, crown - 0.3], ...out.map(([a, r]): [number, number] => [-a, r]).reverse()];
    if (cache.size > 40) cache.clear();
    cache.set(key, p);
  }
  return p;
}

/** Breiteste Stelle außen: Lage ab Radanlagefläche und Halbmesser. */
const widest = (p: Profile, width: number, shift: number): [number, number] => [shift + width / 2, p.reduce((b, q) => (q[0] > b[0] ? q : b))[1]];

/**
 * Radabdeckung der Kombination ab Werk auf Serienhöhe. Die ist von BMW freigegeben, also ausreichend –
 * dagegen lässt sich jede andere Kombination auf den Millimeter vergleichen, ohne die Kante genau zu kennen.
 */
function stockCover(axle: AxleKey, edge: number): number {
  const w = baseData.wheels.current[axle];
  const t = parseTireSize(w.tire);
  const rimJ = w.widthJ ?? 8;
  const profile = tireProfile({ widthMm: t.widthMm, aspect: t.aspect, rimInch: t.rimInch, rimJ, measuringJ: norm(w.tire)?.measuringJ ?? rimJ });
  const camberDeg = parseDegMin(baseData.factoryAlignment[axle].camber).value;
  return coverage(ARCHES[axle], widest(profile, sectionWidthOnRim(t, rimJ) * OPERATING_WIDTH, w.spacer - (w.et ?? 0)), { height: 0, edge, camberDeg, flange: 0 }).margin;
}

const moved = (p: Profile, by: number): Profile => p.map(([a, r]) => [a + by, r] as const);

/** Alles, was die Rechnungen am Radlauf einer Achse gemeinsam brauchen. */
interface Base {
  profile: Profile;
  edge: number;
  tolerance: number;
  flangeGuess: boolean;
  /** Lage im Radhaus nach t mm Einfedern ab dem Stand; dy verschiebt die Kante. */
  pose: (t: number, dy?: number) => ArchPose;
  /** Einfederweg je Seite in der eingestellten Belastung, ab dem Stand. */
  load: Record<Side, number>;
}

function setup(d: E46Data, s: Setup, c: Computed, axle: AxleKey): Base | null {
  const front = axle === "front";
  const h = front ? s.heightFront : s.heightRear;
  const edgeVal = front ? d.fitment.fenderLateralFront : d.fitment.fenderLateralRear;
  const flangeVal = front ? d.fitment.flangeFront : d.fitment.flangeRear;
  const spec = tireSpec(s, axle);
  if (h === null || !spec || edgeVal.value === null) return null;
  const w = s.wheels[axle];
  const edge = edgeVal.value;
  const flange = flangeVal.value ?? 0;
  let kin: (t: number) => { camberDeg: number; out: number };
  let load: Record<Side, number>;
  if (front) {
    const g = frontGeometryFromData(d);
    const at = (t: number) => solveFront(g, { travel: c.lowering + t, strutTopShiftInward: c.strutShift, staticRadius: w.staticRadius });
    const y0 = at(0).wheelCenter.y;
    kin = (t) => {
      const r = at(t);
      return { camberDeg: r.camberBodyDeg, out: r.wheelCenter.y - y0 };
    };
    load = { right: (c.axle?.right.travel ?? c.lowering) - c.lowering, left: (c.axle?.left.travel ?? c.lowering) - c.lowering };
  } else {
    const g = rearGeometryFromData(d);
    const low = req(d.vehicle.stockHeightRear) - h;
    const at = (t: number) => solveRear(g, low + t, { camberOffsetDeg: s.camberOffsetRearDeg, staticRadius: w.staticRadius });
    const y0 = at(0).wheelCenter.y;
    kin = (t) => {
      const r = at(t);
      return { camberDeg: r.camberBodyDeg, out: r.wheelCenter.y - y0 };
    };
    const side = (outer: boolean) => wheelTravel({ lowering: low, bump: s.bump, rollDeg: s.roll, track: req(d.vehicle.trackRear), outer }) - low;
    load = { right: side(true), left: side(false) };
  }
  return {
    profile: moved(tireProfile(spec), w.spacer - w.et),
    edge,
    tolerance: edgeVal.tolerance ?? 0,
    flangeGuess: flangeVal.confidence === "Annahme",
    pose: (t, dy = 0) => {
      const k = kin(t);
      return { height: h - t, edge: edge + dy - k.out, camberDeg: k.camberDeg, flange };
    },
    load,
  };
}

export function archCheck(d: E46Data, s: Setup, c: Computed, axle: AxleKey): ArchCheck | null {
  const field = ARCHES[axle];
  try {
    const b = setup(d, s, c, axle);
    if (!b) return null;
    const { profile, pose, tolerance: tol } = b;
    // eingestellte Belastung: das weiter einfedernde Rad
    const now = pose(Math.max(b.load.right, b.load.left));
    const contact = contactTravel(field, profile, (t) => pose(t), TRAVEL_MAX, 9);
    const reach = (dy: number) => freeTravel(field, profile, (t) => pose(t, dy), TRAVEL_MAX, 9);
    const w = s.wheels[axle];
    const cover = coverage(field, widest(profile, (sectionWidth(s, axle) ?? tireSpec(s, axle)!.widthMm) * OPERATING_WIDTH, w.spacer - w.et), pose(0));
    return {
      pose: now,
      gap: archGap(field, profile, now),
      contact,
      contactRange: tol ? [reach(-tol), reach(tol)] : [contact.travel, contact.travel],
      cover,
      beyondStock: stockCover(axle, b.edge) - cover.margin,
      tolerance: tol,
      flangeGuess: b.flangeGuess,
    };
  } catch {
    return null; // außerhalb des Fahrwerksmodells
  }
}

/** Lage aller vier Räder zur Karosserie in der eingestellten Belastung, für die drehbare Bühne. */
export function wheelPoses(d: E46Data, s: Setup, c: Computed): CarStageState["poses"] | null {
  const axle = (a: AxleKey) => {
    const b = setup(d, s, c, a);
    return b && { right: b.pose(b.load.right), left: b.pose(b.load.left) };
  };
  try {
    const [front, rear] = [axle("front"), axle("rear")];
    return front && rear && { front, rear };
  } catch {
    return null;
  }
}

/** Bereich, den der Schnitt am Radlauf abfährt; reicht über den Bereich der Radabdeckung hinaus. */
export const CUT_FROM = 55;
export const CUT_TO = 145;

export interface ArchView {
  pose: ArchPose;
  at: ArchCut;
  /** Abstand rund um den Radlauf, für das Farbband. */
  strip: { deg: number; gap: number }[];
  /** Engste Stelle im abgefahrenen Bereich. */
  tight: { deg: number; gap: number };
  tolerance: number;
}

/** Schnitt an einer Stelle des Radlaufs; deg = null: an der engsten. */
export function archView(d: E46Data, s: Setup, c: Computed, axle: AxleKey, side: Side, deg: number | null): ArchView | null {
  const field = ARCHES[axle];
  try {
    const b = setup(d, s, c, axle);
    if (!b) return null;
    const pose = b.pose(b.load[side]);
    const strip: ArchView["strip"] = [];
    for (let a = CUT_FROM; a <= CUT_TO; a += 5) strip.push({ deg: a, gap: archAt(field, b.profile, pose, a).gap.gap });
    const g = archGap(field, b.profile, pose, CUT_FROM, CUT_TO);
    const tight = { deg: Math.min(CUT_TO, Math.max(CUT_FROM, planeAngle(g.body, pose.camberDeg))), gap: g.gap };
    return { pose, at: archAt(field, b.profile, pose, deg ?? tight.deg), strip, tight, tolerance: b.tolerance };
  } catch {
    return null;
  }
}
