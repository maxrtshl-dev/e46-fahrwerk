// Radläufe des vermessenen Karosseriemodells. Erzeugt von werkzeug/karosserie (wagen5.py), nicht von Hand ändern.
import raw from "./radhaus.json";
import type { ArchField } from "../core/arch";

export type P2 = [number, number];
export interface ArchModel extends ArchField {
  /** Schnitt in der Ebene x = Radmitte: y ab Fahrzeugmitte (rechts negativ), z über der Fahrbahn des Modells. */
  schnitt: {
    /** Umriss der Karosserie als geschlossene Fläche. */
    flaeche: P2[];
    /** Kotflügel rechts: Ende der Bördelkante → Kante → Haube bzw. Fensterlinie. */
    haut: P2[];
    /** Radhausschale rechts, von der Kante nach innen. Angenommen, nicht gemessen. */
    schale: P2[];
  };
}

export const ARCHES = raw as unknown as Record<"front" | "rear", ArchModel>;
