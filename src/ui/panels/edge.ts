import type { AxleKey } from "../../app/stageState";
import type { E46Data } from "../../core/data";
import { isApprox } from "../../core/data";
import { rimEdgesWithHorn } from "../../core/tire";
import { HORN_WIDTH_DEFAULT } from "../../core/thresholds";
import type { WheelSetup } from "../../app/store";
import { flangeRadius } from "../../shape/rimNorm";

export interface FenderEdge {
  /** Seitlich ab Radanlagefläche, mm. */
  value: number;
  /** Selbst gemessen; sonst aus den Fotos berechnet. */
  known: boolean;
  /** Unsicherheit ± in mm. */
  tolerance: number;
}

/** Seitliche Lage der Radlaufkante. */
export function edgeOf(d: E46Data, a: AxleKey): FenderEdge | null {
  const v = a === "front" ? d.fitment.fenderLateralFront : d.fitment.fenderLateralRear;
  if (v.value === null) return null;
  const known = !isApprox(v.confidence);
  return { value: v.value, known, tolerance: known ? 0 : (v.tolerance ?? 7) };
}

/** Oberste Stelle des äußeren Felgenhorns, seitlich ab Radanlagefläche. */
function hornTop(w: WheelSetup, camberDeg: number): number {
  const inch = Number(/R\s*(\d{2})/.exec(w.tire)?.[1] ?? 17);
  const horn = rimEdgesWithHorn({ widthJ: w.widthJ, et: w.et, spacer: w.spacer, hornWidth: HORN_WIDTH_DEFAULT }).outer;
  return horn + flangeRadius(inch) * Math.sin((camberDeg * Math.PI) / 180);
}

/** Wie weit das Felgenhorn oben hinter der Kotflügelkante steht; negativ = steht darüber hinaus. */
export const flush = (edge: number, w: WheelSetup, camberDeg: number): number => edge - hornTop(w, camberDeg);

/** Umkehrung: aus dem Abstand Felgenhorn → Kotflügelkante am montierten Rad die Lage der Kante. */
export const edgeFromHorn = (gap: number, w: WheelSetup, camberDeg: number): number => gap + hornTop(w, camberDeg);
