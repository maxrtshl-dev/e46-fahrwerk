// Schnittbild von Rad und Reifen als SVG-Pfade.
// Koordinaten: x = seitlich ab Felgenmitte (+ außen), y = nach unten ab Radachse.
import { rimSection, tireSection, type P } from "../shape/sectionShapes";
import type { TireShape } from "../shape/tireShape";

const n1 = (v: number) => v.toFixed(1);
const line = (p: P[], up: 1 | -1) => p.map((q, i) => `${i ? "L" : "M"}${n1(q[0])} ${n1(-up * q[1])}`).join("");

export interface TirePaths {
  /** Gummi als geschlossene Fläche mit Innenraum. */
  rubber: string;
  /** Gürtellagen unter der Lauffläche. */
  belts: string;
  /** Außenkontur ohne Innenseite. */
  outline: string;
  /** Kernreiter innen und außen: Mittelpunkte. */
  beads: P[];
}

/** up = 1: oberer Schnitt, −1: Aufstand. */
export function tirePaths(shape: TireShape, deflection: number, up: 1 | -1): TirePaths {
  const s = tireSection(shape, deflection);
  return {
    rubber: `${line([...s.outer, ...[...s.inside].reverse()], up)}Z`,
    belts: s.belts.map((b) => line(b, up)).join(""),
    outline: line(s.outer, up),
    beads: s.beads.map((b): P => [b[0], -up * b[1]]),
  };
}

export interface RimPaths {
  /** Felgenbett als geschlossene Fläche. */
  bed: string;
  /** Scheibe von der Nabe bis zum Bett. */
  disc: string;
}

export function rimPaths(design: string, inch: number, J: number, et: number, up: 1 | -1): RimPaths {
  const s = rimSection(design, inch, J, et);
  return { bed: `${line(s.bed, up)}Z`, disc: `${line(s.disc, up)}Z` };
}
