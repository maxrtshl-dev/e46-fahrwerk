import type { Computed } from "../../app/compute";
import { useSetup } from "../../app/store";
import type { E46Data } from "../../core/data";
import { req } from "../../core/data";
import { Chips, de, Disclosure, Group, Slider, Stepper } from "../kit/controls";

const NAMES: Record<string, string> = { "Ist-Zustand": "Ist", "Serie Sportfahrwerk": "Sportfahrwerk", "K · Keil": "Keil", "Bruder (eingetragen)": "Bruder" };

export function HeightPanel({ d, c, onLive }: { d: E46Data; c: Computed; onLive: (on: boolean) => void }) {
  const s = useSetup();
  const stock = { front: req(d.vehicle.stockHeightFront), rear: req(d.vehicle.stockHeightRear) };
  const min = { front: req(d.limits.minHeightFront), rear: req(d.limits.minHeightRear) };
  const rear = s.heightRear ?? stock.rear;
  const setF = (v: number) => s.set({ heightFront: v });
  const setR = (v: number) => s.set({ heightRear: v });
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
        const set = a === "front" ? setF : setR;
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
      <p className="foot">Gemessen wird von der Radmitte senkrecht bis zur Radlaufkante, auf ebenem Boden mit vollem Fülldruck.</p>
    </>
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
