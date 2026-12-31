// Gespeicherte Varianten: Fahrwerk und Räder unter einem Namen, im Browser abgelegt.
import type { Setup } from "./store";
import { wheelById } from "../db/wheels";

export type VariantSetup = Pick<Setup, "preset" | "heightFront" | "heightRear" | "camberCorrDeg" | "camberOffsetRearDeg" | "wheels" | "wheelSet" | "wheelStyle" | "design" | "finish" | "tireModel">;

export interface Variant {
  id: string;
  name: string;
  setup: VariantSetup;
}

export const variantSetup = (s: Setup): VariantSetup => ({
  preset: s.preset,
  heightFront: s.heightFront,
  heightRear: s.heightRear,
  camberCorrDeg: s.camberCorrDeg,
  camberOffsetRearDeg: s.camberOffsetRearDeg,
  wheels: s.wheels,
  wheelSet: s.wheelSet,
  wheelStyle: s.wheelStyle,
  design: s.design,
  finish: s.finish,
  tireModel: s.tireModel,
});

/** Kurzbeschreibung: Räder und Höhe. */
export function describe(v: VariantSetup): { name: string; detail: string } {
  const f = v.wheels.front;
  const r = v.wheels.rear;
  const J = (x: number) => String(x).replace(".", ",");
  const wheel = wheelById(v.design)?.name ?? "Eigene Felge";
  const size = f.widthJ === r.widthJ ? `${J(f.widthJ)}J` : `${J(f.widthJ)}J / ${J(r.widthJ)}J`;
  return { name: `${wheel} · ${size}`, detail: `${f.tire}${r.tire === f.tire ? "" : ` / ${r.tire}`} · ${v.heightFront} / ${v.heightRear ?? "–"} mm` };
}
