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
  /** Wie genau das Design ist: vermessen, nach Augenmaß nachgebaut oder nur die Bauart. */
  shape: "vermessen" | "nachgebaut" | "Bauart";
  source: string;
  note?: string;
}

/** Übliche Mischbereifung in 18 Zoll für den E46 ohne Karosseriearbeiten (E46 Vault, Fitment-Tabelle). */
const TYPICAL = "Maße: übliche 18-Zoll-Mischbereifung für den E46 laut E46 Vault (vorn 8J ET 35–45, hinten 9J ET 35–42). Beim konkreten Rad die Angaben aus dem Gutachten eintragen.";
const typical = (et = 40): WheelEntry["sizes"] => [{ inch: 18, front: { J: 8, et }, rear: { J: 9, et } }];
const kind = (id: string, name: string, o: { finish?: string; et?: number } = {}): WheelEntry => ({
  id,
  name,
  maker: "Bauart",
  finish: o.finish ?? "silber",
  sizes: typical(o.et),
  shape: "Bauart",
  source: TYPICAL,
});

const LIST: WheelEntry[] = [
  {
    id: "styling68",
    name: "Styling 68",
    maker: "BMW M",
    finish: "silber",
    sizes: [{ inch: 17, front: { J: 7.5, et: 41 }, rear: { J: 8.5, et: 50 } }],
    shape: "vermessen",
    source: "Form aus deinen Fotos vermessen, rund ±2 mm. Maße: deine Angabe, deckt sich mit dem E46 Vault.",
  },
  {
    id: "styling193",
    name: "Styling 193",
    maker: "BMW M",
    finish: "silber",
    sizes: [{ inch: 18, front: { J: 8, et: 34 }, rear: { J: 8.5, et: 37 } }],
    shape: "nachgebaut",
    source: "Maße: vorn laut Leebmann24 (8J ET 34), hinten laut Händlerangebot (8,5J ET 37).",
    note: "Stammt vom E90. Steht am E46 deutlich weiter außen als die Serienräder, eine Eintragung ist nötig.",
  },
  {
    id: "styling135",
    name: "Styling 135",
    maker: "BMW M",
    finish: "hyper",
    sizes: [{ inch: 18, front: { J: 8, et: 47 }, rear: { J: 8.5, et: 50 } }],
    shape: "nachgebaut",
    source: "Maße: Leebmann24 (vorn 8J ET 47), BimmerWorld (hinten 8,5J ET 50).",
  },
  {
    id: "styling67",
    name: "Styling 67",
    maker: "BMW M3",
    finish: "silber",
    sizes: [{ inch: 18, front: { J: 8, et: 47 }, rear: { J: 9, et: 26 } }],
    shape: "nachgebaut",
    source: "Maße: E46 Vault (vorn 8J ET 47, hinten 9J ET 26).",
    note: "Hinterachsmaß vom M3 mit breiteren Kotflügeln: hinten rund 30 mm weiter außen als dein Rad.",
  },
  kind("zehnspeiche", "Zehnspeiche", { finish: "anthrazit" }),
  kind("doppel7", "Doppel-7", { finish: "bronze" }),
  kind("sechsspeiche", "Sechsspeiche", { finish: "bronze" }),
  kind("ypsilon", "Y-Speiche", { finish: "anthrazit" }),
  kind("kreuzspeiche", "Kreuzspeiche", { finish: "silberpoliert", et: 35 }),
  kind("tiefbett5", "Tiefbett 5", { finish: "schwarzpoliert", et: 35 }),
  kind("parallelspeiche", "Parallelspeiche"),
  kind("klassik20", "Klassik 20", { et: 45 }),
];

export const WHEELS: WheelEntry[] = LIST.filter((w) => hasDesign(w.id));
export const wheelById = (id: string): WheelEntry | null => WHEELS.find((w) => w.id === id) ?? null;

export const SHAPE_NOTE: Record<WheelEntry["shape"], string> = {
  vermessen: "",
  nachgebaut: "Form nachgebaut, nicht vermessen.",
  Bauart: "Typische Bauart, kein bestimmtes Modell.",
};
