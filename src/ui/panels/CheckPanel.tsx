import { useState } from "react";
import type { Computed } from "../../app/compute";
import { baseData, measuredVal, useSetup, type MeasureKey } from "../../app/store";
import { findings, type Finding } from "../../app/verdict";
import type { E46Data } from "../../core/data";
import type { StageState } from "../../stage/photoStage";
import { AxleSection } from "../AxleSection";
import { AMPEL_TEXT, de, Disclosure, Group, Segmented, Slider } from "../kit/controls";
import { NumField } from "../NumField";
import { edgeOf } from "./edge";

const TITLES: Record<Finding["group"], string> = { hoehe: "Höhe", freigang: "Platz im Radhaus", reifen: "Reifen auf der Felge", tacho: "Tacho" };

/** Welcher Messwert hinter einer offenen Stelle steckt. */
const FIELD: Record<string, MeasureKey> = {
  "aussen-front": "fenderLateralFront",
  "aussen-rear": "fenderLateralRear",
  "federbein-front": "innerStrutFront",
  "teller-front": "innerPerchFront",
  "innen-rear": "innerRear",
};

export function CheckPanel({ d, c, state, ghost, onTech }: { d: E46Data; c: Computed; state: StageState | null; ghost: StageState | null; onTech: () => void }) {
  const s = useSetup();
  const list = findings(d, s, c);
  const [axle, setAxle] = useState<"front" | "rear">("front");
  const groups = (["hoehe", "freigang", "reifen", "tacho"] as const).map((g) => ({ g, items: list.filter((f) => f.group === g) }));
  const count = (l: Finding["level"]) => list.filter((f) => f.level === l).length;
  const e = edgeOf(d, axle);
  return (
    <>
      <div className="score">
        {(["rot", "gelb", "unbekannt", "gruen"] as const).map((l) => (
          <div key={l} className={`score-${l}`}>
            <b>{count(l)}</b>
            <span>{AMPEL_TEXT[l]}</span>
          </div>
        ))}
      </div>
      {groups.map(({ g, items }) => (
        <Group key={g} title={TITLES[g]}>
          {items.map((f) => (
            <Disclosure key={f.id} title={f.title} value={f.value} level={f.level}>
              <p>{f.detail}</p>
              {FIELD[f.id] && <Measure field={FIELD[f.id]!} />}
            </Disclosure>
          ))}
        </Group>
      ))}
      <section className="tune">
        <header>
          <div>
            <h3>Belastungsprobe</h3>
            <p>{s.bump || s.roll ? "Der Platz im Radhaus gilt jetzt für diese Lage." : "Federn und Kurve durchspielen."}</p>
          </div>
        </header>
        <Slider label="Einfedern" value={s.bump} min={0} max={80} step={5} onChange={(v) => s.set({ bump: v, preset: s.preset })} format={(v) => `${de(v)} Millimeter eingefedert`} />
        <p className="slider-caption">
          Eingefedert <b>{de(s.bump)} mm</b>
        </p>
        <Slider label="Wanken" value={s.roll} min={0} max={4} step={0.5} onChange={(v) => s.set({ roll: v, preset: s.preset })} format={(v) => `${de(v, 1)} Grad Wankwinkel`} />
        <p className="slider-caption">
          Wankwinkel in der Kurve <b>{de(s.roll, 1)}°</b>
        </p>
      </section>
      {state && (
        <section className="tune">
          <Segmented
            label="Achse"
            value={axle}
            onChange={setAxle}
            options={[
              { value: "front", label: "Vorn" },
              { value: "rear", label: "Hinten" },
            ]}
          />
          <AxleSection wheel={state[axle]} ghost={ghost?.[axle]} height={axle === "front" ? state.heightFront : state.heightRear} edge={e?.value ?? null} edgeKnown={e?.known ?? false} crop="top" />
          <p className="foot">{e?.known ? "Radlaufkante nach deiner Messung." : `Die Radlaufkante ist aus deinen Fotos berechnet, auf rund ±${de(e?.tolerance ?? 7)} mm genau, darum gestrichelt. Unter „Platz im Radhaus“ kannst du dein Maß eintragen.`}</p>
        </section>
      )}
      <button type="button" className="big-button" onClick={onTech}>
        Alle Werte und Achsgeometrie
      </button>
      <p className="foot">Die App rechnet vor, sie nimmt nicht ab. Ob eine Kombination eingetragen wird, entscheiden Gutachten und Prüfer.</p>
    </>
  );
}

function Measure({ field }: { field: MeasureKey }) {
  const setOverride = useSetup((x) => x.setOverride);
  const own = useSetup((x) => x.overrides[`fitment.${field}`]);
  const base = baseData.fitment[field];
  return (
    <label className="measure-row">
      <span>Dein Maß</span>
      <NumField id={`k-${field}`} value={own?.value ?? null} allowEmpty placeholder="messen" onChange={(v) => setOverride(`fitment.${field}`, v === null ? null : measuredVal(base, v))} />
      <span>mm</span>
    </label>
  );
}
