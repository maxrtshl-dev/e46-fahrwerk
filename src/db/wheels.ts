// Felgen: Design, Maße, Herkunft. Maße nur mit Quelle; wo keine steht, bleiben die eigenen.
import { hasDesign } from "../shape/wheelDesigns";

export interface RimDims {
  J: number;
  et: number;
}
export interface WheelEntry {
  id: string;
  name: string;
  maker: string;
  /** Oberfläche ab Werk. */
  finish: string;
  sizes: { inch: number; front: RimDims; rear: RimDims }[];
  /** Wie genau das Design ist. */
  shape: "vermessen" | "nachgebaut" | "Bauart";
  source: string;
  note?: string;
}

const LIST: WheelEntry[] = [
  {
    id: "styling68",
    name: "Styling 68",
    maker: "BMW M",
    finish: "silber",
    sizes: [{ inch: 17, front: { J: 7.5, et: 41 }, rear: { J: 8.5, et: 50 } }],
    shape: "vermessen",
    source: "Form aus deinen Fotos vermessen, rund ±2 mm. Maße: Angabe Max.",
  },
];

export const WHEELS: WheelEntry[] = LIST.filter((w) => hasDesign(w.id));
export const wheelById = (id: string): WheelEntry | null => WHEELS.find((w) => w.id === id) ?? null;
