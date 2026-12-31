// Eigene Maße: ersetzen die Schätzung aus den Fotos. Kante und Bördel lassen sich am stehenden Wagen messen.
import { useMemo } from "react";
import { camber, type AxleKey } from "../../app/stageState";
import { computeAll } from "../../app/compute";
import { baseData, initialSetup, measuredVal, useData, useSetup, type MeasureKey } from "../../app/store";
import { NumField } from "../NumField";
import { de } from "../kit/controls";
import { edgeFromHorn, flush } from "./edge";

type Kind = "kante" | "boerdel" | "puffer" | "federbein" | "teller" | "innen";
const KEY: Record<Kind, Record<AxleKey, MeasureKey | null>> = {
  kante: { front: "fenderLateralFront", rear: "fenderLateralRear" },
  boerdel: { front: "flangeFront", rear: "flangeRear" },
  puffer: { front: "bumpTravelFront", rear: "bumpTravelRear" },
  federbein: { front: "innerStrutFront", rear: null },
  teller: { front: "innerPerchFront", rear: null },
  innen: { front: null, rear: "innerRear" },
};
const TEXT: Record<Kind, { label: string; how?: string }> = {
  kante: { label: "Felgenhorn bis Kante", how: "Am heute montierten Rad, ganz oben: Lineal senkrecht an die Radlaufkante halten und waagerecht bis zum Felgenhorn messen. Steht die Felge weiter außen, mit Minus eintragen." },
  boerdel: { label: "Umgelegte Kante", how: "Von unten in den Radlauf greifen: Wie breit ist das Blech nach innen umgelegt?" },
  puffer: { label: "Weg bis zum Puffer", how: "Kabelbinder stramm um die Kolbenstange legen, bis ans Gehäuse schieben, eine schlechte Straße fahren, dann den Weg ablesen." },
  federbein: { label: "Dein Maß" },
  teller: { label: "Dein Maß" },
  innen: { label: "Dein Maß" },
};
/** Welche Maße hinter einem Ergebnis stecken. */
const NEED: Record<string, Kind[]> = {
  kotfluegel: ["kante", "boerdel"],
  einfedern: ["kante", "boerdel", "puffer"],
  abdeckung: ["kante"],
  aussen: ["kante"],
  federbein: ["federbein"],
  teller: ["teller"],
  innen: ["innen"],
};

export function Measures({ finding }: { finding: string }) {
  const [what, axle] = finding.split("-") as [string, AxleKey];
  const list = NEED[what] ?? [];
  return (
    <>
      {list.map((k) => {
        const key = KEY[k][axle];
        return key && <Field key={k} kind={k} axle={axle} field={key} />;
      })}
    </>
  );
}

function Field({ kind, axle, field }: { kind: Kind; axle: AxleKey; field: MeasureKey }) {
  const d = useData();
  const setOverride = useSetup((x) => x.setOverride);
  const own = useSetup((x) => x.overrides[`fitment.${field}`])?.value ?? null;
  const base = baseData.fitment[field];
  // Gemessen wird am Wagen, wie er heute dasteht – nicht an der gerade ausprobierten Kombination
  const lean = useMemo(() => (kind === "kante" ? (camber(computeAll(d, initialSetup), axle) ?? 0) : 0), [d, kind, axle]);
  const wheel = initialSetup.wheels[axle];
  const show = (v: number | null) => (v === null || kind !== "kante" ? v : Math.round(flush(v, wheel, lean) * 2) / 2);
  const store = (v: number) => (kind === "kante" ? Math.round(edgeFromHorn(v, wheel, lean) * 10) / 10 : v);
  const guess = show(base.value);
  const { label, how } = TEXT[kind];
  return (
    <div className="measure">
      <label className="measure-row">
        <span>{label}</span>
        <NumField id={`k-${field}-${kind}`} value={show(own)} allowEmpty placeholder={guess === null ? "messen" : `≈ ${de(guess)}`} onChange={(v) => setOverride(`fitment.${field}`, v === null ? null : measuredVal(base, store(v)))} />
        <span>mm</span>
      </label>
      {how && <small>{how}</small>}
    </div>
  );
}
