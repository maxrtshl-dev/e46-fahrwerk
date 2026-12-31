import type { AxleKey } from "../../app/stageState";
import type { E46Data } from "../../core/data";

/** Seitliche Lage der Radlaufkante für die Zeichnung: gemessen, sonst aus dem Foto geschätzt. */
const GUESS: Record<AxleKey, number> = { front: 84, rear: 86 };

export function edgeOf(d: E46Data, a: AxleKey): { value: number; known: boolean } {
  const v = (a === "front" ? d.fitment.fenderLateralFront : d.fitment.fenderLateralRear).value;
  return v === null ? { value: GUESS[a], known: false } : { value: v, known: true };
}
