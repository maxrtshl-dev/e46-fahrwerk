// Reifendatenbank: Normmaße nach ETRTO je Größe, gemessene Modelle, Herstellerprogramme.
// Übernommen aus dem Reifenrechner; Herkunft je Datei unten.
import etrto from "./etrto.json";
import measured from "./models.json";
import programs from "./programs.json";

/** Continental Reifen-Ratgeber 2023/2024, „Technische Daten“, Normwerte nach ETRTO. */
export const NORM_SOURCE = "Continental Reifen-Ratgeber 2023/2024 (ETRTO)";
/** Herstellerangaben, gesammelt von tiresize.com, Stand August 2026. Breiten auf 0,1 Zoll. */
export const MODEL_SOURCE = "tiresize.com, Herstellerangaben 08/2026";
export const PROGRAM_SOURCE = "Continental Reifen-Ratgeber 2023/2024";

type Row = [string, number, number, number, number, [number, number][], [number, number, number][]];

export interface Norm {
  size: string;
  /** Messfelge in Zoll. */
  measuringJ: number;
  /** Außendurchmesser (Normwert), mm. */
  diameter: number;
  /** Statischer Halbmesser, mm. */
  staticRadius: number;
  /** Abrollumfang, mm. */
  circumference: number;
  /** Zulässige Felgen: [Breite in Zoll, Reifenbreite max. im Betrieb in mm]. */
  rims: [number, number][];
  /** [Lastindex, kg, XL]. */
  loads: [number, number, boolean][];
}

/** "225/45 R17", "225/45ZR17" → "225/45R17" */
export const sizeKey = (s: string) => {
  const m = /(\d{3})\s*\/\s*(\d{2})\s*Z?R\s*(\d{2})/i.exec(s);
  return m ? `${m[1]}/${m[2]}R${m[3]}` : s;
};
/** "225/45R17" → "225/45 R17" */
export const sizeLabel = (k: string) => k.replace(/R(\d\d)$/, " R$1");

const NORMS = new Map<string, Norm>(
  (etrto as unknown as Row[]).map((r) => [
    r[0],
    { size: r[0], measuringJ: r[1], diameter: r[2], staticRadius: r[3], circumference: r[4], rims: r[5], loads: r[6].map((l) => [l[0], l[1], !!l[2]]) },
  ]),
);

export const norm = (size: string): Norm | null => NORMS.get(sizeKey(size)) ?? null;
export const allNorms = (): Norm[] => [...NORMS.values()];

export type RimFit = "ok" | "zu schmal" | "zu breit" | "unbekannt";

/** Passt die Felgenbreite laut Normtabelle zur Reifengröße? */
export function rimFit(size: string, J: number): RimFit {
  const n = norm(size);
  if (!n || !n.rims.length) return "unbekannt";
  const w = n.rims.map((r) => r[0]);
  if (J < Math.min(...w)) return "zu schmal";
  if (J > Math.max(...w)) return "zu breit";
  return "ok";
}

export interface SizeOption {
  norm: Norm;
  /** Abweichung des Abrollumfangs zum Bezugsreifen in Prozent. */
  delta: number;
}

/** Größen, die laut Norm auf diese Felge dürfen, nach Umfang sortiert. */
export function sizesForRim(inch: number, J: number, reference: number, limit = 6): SizeOption[] {
  return allNorms()
    .filter((n) => n.size.endsWith(`R${inch}`) && n.rims.some((r) => r[0] === J))
    .map((n) => ({ norm: n, delta: (n.circumference / reference - 1) * 100 }))
    .filter((o) => Math.abs(o.delta) <= limit)
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta));
}

interface RawModel {
  groesse: string;
  hersteller: string;
  modell: string;
  art?: string;
  breiteZoll?: number;
  durchmesserZoll?: number;
  umdrehungenProMeile?: number;
}

export interface TireModel {
  id: string;
  size: string;
  brand: string;
  model: string;
  kind: "sommer" | "winter" | "ganzjahr" | "gelaende";
  /** Querschnittsbreite auf der Messfelge laut Datenblatt, mm. */
  width: number | null;
  diameter: number | null;
  circumference: number | null;
  /** true = Maße aus dem Datenblatt, false = nur Programm bekannt, Maße nach Norm. */
  measured: boolean;
}

const MILE = 1609344;
const kinds = new Set(["sommer", "winter", "ganzjahr", "gelaende"]);
const kind = (a?: string): TireModel["kind"] => (a && kinds.has(a) ? (a as TireModel["kind"]) : "sommer");

const MODELS: TireModel[] = (measured as RawModel[]).map((m) => ({
  id: `${m.hersteller} ${m.modell} ${m.groesse}`,
  size: m.groesse,
  brand: m.hersteller,
  model: m.modell,
  kind: kind(m.art),
  width: m.breiteZoll ? m.breiteZoll * 25.4 : null,
  diameter: m.durchmesserZoll ? m.durchmesserZoll * 25.4 : null,
  circumference: m.umdrehungenProMeile ? MILE / m.umdrehungenProMeile : null,
  measured: true,
}));

type ProgramRow = [string, string, string, number, number, number, number, number, number, string];

/** Alle Modelle, die es für diese Größe gibt: erst mit Datenblattmaßen, dann aus den Programmen. */
export function modelsFor(size: string): TireModel[] {
  const k = sizeKey(size);
  const m = /(\d{3})\/(\d{2})R(\d{2})/.exec(k);
  if (!m) return [];
  const [w, a, r] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const own = MODELS.filter((x) => x.size === k);
  const more = (programs as unknown as ProgramRow[])
    .filter((p) => w >= p[3] && w <= p[4] && r >= p[5] && r <= p[6] && a >= p[7] && a <= p[8])
    .filter((p) => !own.some((o) => o.brand === p[0] && o.model === p[1]))
    .map((p): TireModel => ({ id: `${p[0]} ${p[1]} ${k}`, size: k, brand: p[0], model: p[1], kind: kind(p[2]), width: null, diameter: null, circumference: null, measured: false }));
  return [...own, ...more];
}

export const modelById = (id: string | null | undefined, size: string): TireModel | null => (id ? (modelsFor(size).find((m) => m.id === id) ?? null) : null);

/** Tachoabweichung: Anzeige gegenüber dem Bezugsreifen, + = Tacho zeigt zu viel. */
export const speedoShift = (reference: number, now: number) => (reference / now - 1) * 100;

export type Stretch = "ballig" | "bündig" | "leicht gezogen" | "gezogen" | "stark gezogen";

/** Einordnung über den Flankenwinkel: Reifen schmaler als die Felge → gezogen. */
export function stretchLabel(sectionWidth: number, J: number): Stretch {
  // Felge außen gemessen: Maulweite + zwei Hörner je 11 mm
  const rim = J * 25.4 + 22;
  const over = (sectionWidth - rim) / 2;
  if (over > 9) return "ballig";
  if (over > 1) return "bündig";
  if (over > -5) return "leicht gezogen";
  if (over > -11) return "gezogen";
  return "stark gezogen";
}
