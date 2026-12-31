import type { Computed } from "../../app/compute";
import type { AxleKey } from "../../app/stageState";
import { baseData, measuredVal, useSetup } from "../../app/store";
import type { E46Data } from "../../core/data";
import { req } from "../../core/data";
import { Chips, de, Disclosure, Group, Slider, Stepper } from "../kit/controls";
import { NumField } from "../NumField";

const NAMES: Record<string, string> = { "Ist-Zustand": "Ist", "Serie Sportfahrwerk": "Sportfahrwerk", "K · Keil": "Keil", "Bruder (eingetragen)": "Bruder" };

export function HeightPanel({ d, c, onLive, onAxle }: { d: E46Data; c: Computed; onLive: (on: boolean) => void; onAxle: (a: AxleKey) => void }) {
  const s = useSetup();
  const stock = { front: req(d.vehicle.stockHeightFront), rear: req(d.vehicle.stockHeightRear) };
  const min = { front: req(d.limits.minHeightFront), rear: req(d.limits.minHeightRear) };
  const rear = s.heightRear ?? stock.rear;
  const line = (v: number, st: number, m: number) => {
    const low = st - v;
    const a = Math.abs(low) < 0.5 ? "Serienhöhe" : `${de(Math.abs(low))} mm ${low > 0 ? "tiefer" : "höher"} als Serie`;
    return v < m ? `${a}, ${de(m - v)} mm unter dem Gutachten` : a;
  };
  return (
    <>
      <Chips
        label="Vorlagen"
        value={s.preset}
        options={d.presets.map((p) => ({ value: p.name, label: NAMES[p.name] ?? p.name }))}
        onChange={(n) => {
          const p = d.presets.find((x) => x.name === n);
          if (p) s.applyPreset({ ...p, rear: p.rear ?? s.heightRear });
        }}
      />
      {(["front", "rear"] as const).map((a) => {
        const v = a === "front" ? s.heightFront : rear;
        const set = (x: number) => {
          s.set(a === "front" ? { heightFront: x } : { heightRear: x });
          onAxle(a);
        };
        return (
          <section key={a} className="tune">
            <header>
              <div>
                <h3>{a === "front" ? "Vorn" : "Hinten"}</h3>
                <p className={v < min[a] ? "is-bad" : undefined}>{line(v, stock[a], min[a])}</p>
              </div>
              <Stepper label={`Höhe ${a === "front" ? "vorn" : "hinten"}`} value={v} step={1} min={270} max={390} onChange={set} format={(x) => `${de(x)} mm`} />
            </header>
            <Slider
              label={`Höhe ${a === "front" ? "vorn" : "hinten"}`}
              value={v}
              min={280}
              max={385}
              onChange={set}
              onActive={onLive}
              format={(x) => `${de(x)} Millimeter`}
              bad={min[a]}
              marks={[
                { value: min[a], label: `Minimum ${min[a]}` },
                { value: stock[a], label: `Serie ${stock[a]}` },
              ]}
            />
          </section>
        );
      })}
      <Disclosure title="Einstellung am Gewinde" value={perchShort(c)}>
        <p>Maß am Federteller, wie es im Teilegutachten steht. Ohne eine eigene Vergleichsmessung lässt sich nur der Weg angeben, um den sich der Teller gegenüber heute verstellt.</p>
        <Group>
          <PerchRow name="Vorn" p={c.perch.front} range={[d.limits.perchRangeFrontMin.value, d.limits.perchRangeFrontMax.value]} />
          <PerchRow name="Hinten" p={c.perch.rear} range={[d.limits.perchRangeRearMin.value, d.limits.perchRangeRearMax.value]} />
        </Group>
      </Disclosure>
      <Today d={d} />
      <p className="foot">Gemessen wird von der Radmitte senkrecht bis zur Radlaufkante, auf ebenem Boden mit vollem Fülldruck.</p>
    </>
  );
}

/** Höhe, wie der Wagen heute steht: aus dem Foto geschätzt oder selbst gemessen. */
function Today({ d }: { d: E46Data }) {
  const s = useSetup();
  const v = { front: d.vehicle.currentHeightFront, rear: d.vehicle.currentHeightRear };
  const own = v.front.confidence === "gemessen" && v.rear.confidence === "gemessen";
  const store = (a: "front" | "rear", x: number | null) => {
    if (x !== null && (x < 250 || x > 420)) return; // beim Tippen entstehen Zwischenstände
    const key = a === "front" ? ("currentHeightFront" as const) : ("currentHeightRear" as const);
    const base = baseData.vehicle[key];
    s.setOverride(`vehicle.${key}`, x === null ? null : measuredVal(base, x));
    if (s.preset === "Ist-Zustand") s.set({ [a === "front" ? "heightFront" : "heightRear"]: x ?? base.value, preset: s.preset });
  };
  return (
    <Disclosure title="Wie er heute steht" value={own ? "gemessen" : "aus dem Foto, ±5 mm"}>
      <p>{own ? "Deine Messung. Sie ist der Bezug für das Bild und die Vorlage „Ist“." : "Aus deinen Fotos vermessen. Trag hier dein Zollstockmaß ein, dann stimmen Bild und Rechnung auf den Millimeter."}</p>
      {(["front", "rear"] as const).map((a) => (
        <label key={a} className="measure-row">
          <span>{a === "front" ? "Vorn" : "Hinten"}</span>
          <NumField id={`ist-${a}`} value={v[a].confidence === "gemessen" ? v[a].value : null} allowEmpty placeholder={de(v[a].value ?? 0)} onChange={(x) => store(a, x)} />
          <span>mm</span>
        </label>
      ))}
    </Disclosure>
  );
}

const perchShort = (c: Computed) => (c.perch.front?.perch || c.perch.rear?.perch ? "berechnet" : "Messung fehlt");

function PerchRow({ name, p, range }: { name: string; p: Computed["perch"]["front"]; range: [number | null, number | null] }) {
  const v = p?.perch;
  return (
    <div className="row">
      <span className="row-main">
        <span className="row-title">{name}</span>
        <span className="row-detail">
          zulässig {range[0]} bis {range[1]} mm
        </span>
      </span>
      <span className="row-value">{v ? (Math.abs(v.max - v.min) < 1 ? `${de(v.min)} mm` : `${de(v.min)}–${de(v.max)} mm`) : "–"}</span>
    </div>
  );
}
