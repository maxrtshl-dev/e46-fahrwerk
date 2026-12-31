import { useMemo, useState } from "react";
import type { AxleKey } from "../../app/stageState";
import { sectionWidth } from "../../app/stageState";
import { useSetup } from "../../app/store";
import { circumference, REFERENCE_TIRE } from "../../app/verdict";
import { TIRE_DEFLECTION_DEFAULT } from "../../core/thresholds";
import { defaultStaticRadius, parseTireSize } from "../../core/tire";
import { modelsFor, MODEL_SOURCE, norm, NORM_SOURCE, sizeKey, sizeLabel, sizesForRim, stretchLabel, type TireModel } from "../../db/tires";
import { tireShape } from "../../shape/tireShape";
import type { StageState } from "../../stage/photoStage";
import { TireSection } from "../TireSection";
import { Chips, de, Group, Row, Segmented, signed } from "../kit/controls";

const KIND: Record<TireModel["kind"], string> = { sommer: "Sommer", winter: "Winter", ganzjahr: "Ganzjahr", gelaende: "Gelände" };

export function TirePanel({ state, ghost, axle, onAxle }: { state: StageState | null; ghost: StageState | null; axle: AxleKey; onAxle: (a: AxleKey) => void }) {
  const s = useSetup();
  const [brand, setBrand] = useState<string | null>(null);
  const w = s.wheels[axle];
  const size = sizeKey(w.tire);
  const ref = norm(REFERENCE_TIRE)!.circumference;
  const inch = parseTireSize(w.tire).rimInch;
  const options = useMemo(() => {
    const o = sizesForRim(inch, w.widthJ, ref, 5);
    const cur = norm(size);
    if (cur && !o.some((x) => x.norm.size === size)) o.unshift({ norm: cur, delta: (cur.circumference / ref - 1) * 100 });
    return o.slice(0, 8);
  }, [inch, w.widthJ, ref, size]);
  const models = useMemo(() => modelsFor(size), [size]);
  const brands = useMemo(() => [...new Set(models.map((m) => m.brand))].sort(), [models]);
  const list = brand ? models.filter((m) => m.brand === brand) : models;
  const width = sectionWidth(s, axle) ?? 0;
  const stretch = stretchLabel(width, w.widthJ);
  const t = parseTireSize(w.tire);
  const shape = useMemo(
    () => tireShape({ widthMm: t.widthMm, aspect: t.aspect, rimInch: t.rimInch, rimJ: w.widthJ, measuringJ: norm(size)?.measuringJ ?? w.widthJ }),
    [t.widthMm, t.aspect, t.rimInch, w.widthJ, size],
  );
  const c = circumference(s, axle);
  const max = norm(size)?.rims.find((r) => r[0] === w.widthJ)?.[1];
  const pick = (k: string) => {
    const label = sizeLabel(k);
    s.setWheel(axle, { tire: label, staticRadius: Math.round(defaultStaticRadius(parseTireSize(label), TIRE_DEFLECTION_DEFAULT)) });
  };
  return (
    <>
      <Segmented
        label="Achse"
        value={axle}
        onChange={onAxle}
        options={[
          { value: "front", label: "Vorn" },
          { value: "rear", label: "Hinten" },
        ]}
      />
      <div className="tire-hero">
        {state && <TireSection wheel={state[axle]} ghost={ghost?.[axle]} width={width} />}
        <dl>
          <div>
            <dt>Sitz auf der Felge</dt>
            <dd>{stretch}</dd>
          </div>
          <div>
            <dt>Breite auf {String(w.widthJ).replace(".", ",")}J</dt>
            <dd>
              {de(width)} mm{max ? <small> bis {max} mm im Betrieb</small> : null}
            </dd>
          </div>
          <div>
            <dt>Flankenwinkel am Horn</dt>
            <dd>{de(shape.stretchDeg)}°</dd>
          </div>
          {c && (
            <div>
              <dt>Abrollumfang</dt>
              <dd>
                {de(c)} mm <small>{signed((c / ref - 1) * 100, 1)} %</small>
              </dd>
            </div>
          )}
        </dl>
      </div>
      <Group title={`Größen für ${String(w.widthJ).replace(".", ",")}J × ${inch}`} note={`Zulässig nach ETRTO. Prozent: Abrollumfang gegen den Serienreifen ${REFERENCE_TIRE}. Quelle: ${NORM_SOURCE}.`}>
        {options.map((o) => (
          <Row key={o.norm.size} title={sizeLabel(o.norm.size)} value={`${signed(o.delta, 1)} %`} selected={o.norm.size === size} onClick={() => pick(o.norm.size)} />
        ))}
      </Group>
      {models.length > 0 && (
        <Group title="Modell" note={`Breite und Umfang laut Datenblatt (${MODEL_SOURCE}). Ohne Datenblatt rechnet die App mit der Norm.`}>
          {brands.length > 1 && (
            <div className="in-group">
              <Chips label="Marke" value={brand ?? "alle"} options={[{ value: "alle", label: "Alle" }, ...brands.map((b) => ({ value: b, label: b }))]} onChange={(b) => setBrand(b === "alle" ? null : b)} />
            </div>
          )}
          {list.map((m) => (
            <Row
              key={m.id}
              title={`${m.brand} ${m.model}`}
              detail={m.measured ? `${KIND[m.kind]} · ${m.width ? `${de(m.width)} mm breit` : "Breite unbekannt"}${m.circumference ? ` · Umfang ${de(m.circumference)} mm` : ""}` : `${KIND[m.kind]} · Maße nach Norm`}
              selected={s.tireModel[axle] === m.id}
              onClick={() => s.setTireModel(axle, s.tireModel[axle] === m.id ? null : m.id)}
            />
          ))}
        </Group>
      )}
    </>
  );
}
