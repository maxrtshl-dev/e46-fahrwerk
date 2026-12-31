// Oberflächen der Felgen: Grundfarbe (linear), Metallanteil, Rauheit, Klarlack.
export interface Paint {
  base: [number, number, number];
  metal: number;
  rough: number;
  coat: number;
  coatRough: number;
  flake: number;
}

export interface Finish {
  id: string;
  label: string;
  /** Farbfeld für die Auswahl. */
  swatch: string;
  face: Paint;
  /** Lippe, wenn sie anders aussieht (poliert, glanzgedreht). */
  lip?: Paint;
}

export const paint = (base: [number, number, number], metal: number, rough: number, coat: number, flake = 0.02, coatRough = 0.12): Paint => ({ base, metal, rough, coat, coatRough, flake });
const polished = paint([0.86, 0.87, 0.88], 1, 0.16, 0, 0, 0.1);

export const FINISHES: Finish[] = [
  { id: "silber", label: "Silber", swatch: "#b9bcc0", face: paint([0.6, 0.605, 0.615], 0.85, 0.44, 0.8) },
  { id: "hyper", label: "Hypersilber", swatch: "#8d9196", face: paint([0.42, 0.425, 0.44], 0.95, 0.34, 0.9) },
  { id: "anthrazit", label: "Anthrazit", swatch: "#4a4d52", face: paint([0.12, 0.123, 0.13], 0.8, 0.42, 0.9) },
  { id: "schwarz", label: "Schwarz glänzend", swatch: "#15161a", face: paint([0.012, 0.012, 0.013], 0, 0.4, 1, 0, 0.05) },
  { id: "schwarzmatt", label: "Schwarz matt", swatch: "#26272a", face: paint([0.022, 0.022, 0.023], 0, 0.62, 0.12, 0, 0.5) },
  { id: "bronze", label: "Bronze", swatch: "#7a5a3a", face: paint([0.33, 0.2, 0.105], 0.9, 0.42, 0.7) },
  { id: "gold", label: "Gold", swatch: "#b8923e", face: paint([0.68, 0.46, 0.14], 0.9, 0.4, 0.8) },
  { id: "weiss", label: "Weiß", swatch: "#eceded", face: paint([0.72, 0.72, 0.71], 0, 0.45, 1, 0, 0.06) },
  { id: "silberpoliert", label: "Silber, Lippe poliert", swatch: "linear-gradient(135deg,#b9bcc0 55%,#fff 55%)", face: paint([0.6, 0.605, 0.615], 0.85, 0.44, 0.8), lip: polished },
  { id: "schwarzpoliert", label: "Schwarz, Lippe poliert", swatch: "linear-gradient(135deg,#17181c 55%,#eee 55%)", face: paint([0.012, 0.012, 0.013], 0, 0.4, 1, 0, 0.05), lip: polished },
];

export const finish = (id: string): Finish => FINISHES.find((f) => f.id === id) ?? FINISHES[0]!;
