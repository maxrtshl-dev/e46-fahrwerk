// Übersetzt den Fahrwerksstand in das, was die Bühne zeichnet.
import type { E46Data } from "../core/data";
import { req } from "../core/data";
import { measuringRimJ, parseTireSize, sectionWidthOnRim } from "../core/tire";
import { modelById, norm, sizeLabel, sizeKey } from "../db/tires";
import type { TireSpec } from "../shape/tireShape";
import type { StageState, StageWheel } from "../stage/photoStage";
import type { CarStageState } from "../stage/car/stage";
import type { Computed } from "./compute";
import type { Setup } from "./store";

export type AxleKey = "front" | "rear";

/** Bremsscheiben des 328Ci: VA Ø 300, HA Ø 294 mm – nur Darstellung. */
const DISC = { front: 150, rear: 147 } as const;
/** Bremssattel: vorn hinter der Achse, hinten davor (Winkel ab Fahrtrichtung vorn). */
const CALIPER = { front: 165, rear: 15 } as const;

/** Sturz zur Fahrbahn, statisch, in Grad. */
export function camber(c: Computed, axle: AxleKey): number | null {
  if (axle === "front") return c.staticAxle?.left.camberRoadDeg ?? null;
  return c.rear?.static.camberBodyDeg ?? null;
}

/** Breite des Reifens auf der gewählten Felge: Datenblatt, sonst Nennmaß; beides auf die Felge umgerechnet. */
export function sectionWidth(s: Setup, axle: AxleKey): number | null {
  const w = s.wheels[axle];
  try {
    const t = parseTireSize(w.tire);
    const m = modelById(s.tireModel[axle], w.tire);
    const base = sectionWidthOnRim(t, w.widthJ);
    return m?.width ? base + (m.width - t.widthMm) : base;
  } catch {
    return null;
  }
}

/** Reifen auf der eingestellten Felge, wie ihn die Formrechnung braucht. */
export function tireSpec(s: Setup, axle: AxleKey): TireSpec | null {
  const w = s.wheels[axle];
  try {
    const t = parseTireSize(w.tire);
    const model = modelById(s.tireModel[axle], w.tire);
    return { widthMm: t.widthMm, aspect: t.aspect, rimInch: t.rimInch, rimJ: w.widthJ, measuringJ: norm(w.tire)?.measuringJ ?? measuringRimJ(t), sectionWidth: model?.width ?? undefined };
  } catch {
    return null;
  }
}

function wheel(s: Setup, c: Computed, axle: AxleKey): StageWheel | null {
  const w = s.wheels[axle];
  const tire = tireSpec(s, axle);
  if (!tire) return null;
  const model = modelById(s.tireModel[axle], w.tire);
  return {
    design: s.design,
    finish: s.finish,
    tire,
    tireText: { size: sizeLabel(sizeKey(w.tire)), name: model ? model.model : "Sport" },
    et: w.et,
    spacer: w.spacer,
    staticRadius: w.staticRadius,
    // auf Zehntelgrad: feiner sieht es niemand, spart aber Neubauten
    camberDeg: Math.round((camber(c, axle) ?? 0) * 10) / 10,
    discRadius: DISC[axle],
    caliperDeg: CALIPER[axle],
  };
}

export function stageState(d: E46Data, s: Setup, c: Computed): StageState | null {
  const front = wheel(s, c, "front");
  const rear = wheel(s, c, "rear");
  if (!front || !rear) return null;
  return { front, rear, heightFront: s.heightFront, heightRear: s.heightRear ?? req(d.vehicle.stockHeightRear) };
}

/** Für die drehbare Bühne kommt die seitliche Lage der Radlaufkante dazu: sie bestimmt, wie weit das Rad heraussteht. */
export function carState(d: E46Data, s: StageState, poses: CarStageState["poses"] | null = null): CarStageState {
  return { ...s, fenderFront: d.fitment.fenderLateralFront.value ?? 84, fenderRear: d.fitment.fenderLateralRear.value ?? 85, poses: poses ?? undefined };
}
