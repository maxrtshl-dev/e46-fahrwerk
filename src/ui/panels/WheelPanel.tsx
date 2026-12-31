import { useState } from "react";
import type { Computed } from "../../app/compute";
import { camber, type AxleKey } from "../../app/stageState";
import { useSetup } from "../../app/store";
import type { E46Data } from "../../core/data";
import { defaultStaticRadius, parseTireSize } from "../../core/tire";
import { TIRE_DEFLECTION_DEFAULT } from "../../core/thresholds";
import { norm, sizeKey, sizeLabel, sizesForRim } from "../../db/tires";
import { SHAPE_NOTE, WHEELS, wheelById, type WheelEntry } from "../../db/wheels";
import { FINISHES } from "../../stage/finishes";
import { de, Group, Row, Segmented, signed, Stepper } from "../kit/controls";
import { edgeOf, flush } from "./edge";

const J = (v: number) => `${String(v).replace(".", ",")}J`;

/** Reifen, der zur neuen Felge passt: gleicher Umfang wie bisher, möglichst gleiche Breite. */
export function matchTire(inch: number, widthJ: number, current: string): string {
  const now = norm(current);
  const width = Number(/^\d+/.exec(sizeKey(current))?.[0] ?? 225);
  if (now && current.replace(/\s/g, "").endsWith(`R${inch}`) && now.rims.some((r) => r[0] === widthJ)) return current;
  const o = sizesForRim(inch, widthJ, now?.circumference ?? 1934, 4);
  if (!o.length) return current.replace(/R\s*\d{2}/, `R${inch}`);
  const cost = (x: (typeof o)[number]) => Math.abs(x.delta) * 1.6 + Math.abs(Number(x.norm.size.slice(0, 3)) - width) / 10;
  return sizeLabel(o.reduce((a, b) => (cost(b) < cost(a) ? b : a)).norm.size);
}

const radius = (tire: string) => Math.round(defaultStaticRadius(parseTireSize(tire), TIRE_DEFLECTION_DEFAULT));

export function WheelPanel({ d, c, onAxle }: { d: E46Data; c: Computed; onAxle: (a: AxleKey) => void }) {
  const s = useSetup();
  const [same, setSame] = useState(false);
  const inch = parseTireSizeSafe(s.wheels.front.tire);
  const entry = wheelById(s.design);

  const pick = (w: WheelEntry) => {
    const set = d.wheels.sets?.find((x) => x.id === w.id);
    if (set) {
      s.applyWheelSet(set);
      return;
    }
    const z = w.sizes[0];
    if (!z) {
      s.set({ design: w.id });
      return;
    }
    const front = matchTire(z.inch, z.front.J, s.wheels.front.tire);
    const rear = matchTire(z.inch, z.rear.J, s.wheels.rear.tire);
    s.set({
      design: w.id,
      finish: w.finish,
      wheelSet: null,
      tireModel: { front: null, rear: null },
      preset: s.preset,
      wheels: {
        front: { widthJ: z.front.J, et: z.front.et, spacer: 0, tire: front, staticRadius: radius(front) },
        rear: { widthJ: z.rear.J, et: z.rear.et, spacer: 0, tire: rear, staticRadius: radius(rear) },
      },
    });
  };
  const setInch = (n: number) => {
    const f = matchTire(n, s.wheels.front.widthJ, s.wheels.front.tire);
    const r = matchTire(n, s.wheels.rear.widthJ, s.wheels.rear.tire);
    s.setWheel("front", { tire: f, staticRadius: radius(f) });
    s.setWheel("rear", { tire: r, staticRadius: radius(r) });
  };
  const setAxle = (a: "front" | "rear", p: { widthJ?: number; et?: number; spacer?: number }) => {
    for (const x of same ? (["front", "rear"] as const) : [a]) {
      const next = { ...p } as Parameters<typeof s.setWheel>[1];
      if (p.widthJ !== undefined) {
        const t = matchTire(inch, p.widthJ, s.wheels[x].tire);
        next.tire = t;
        next.staticRadius = radius(t);
      }
      s.setWheel(x, next);
    }
    if (!same) onAxle(a);
  };
  return (
    <>
      <div className="wheel-strip" role="listbox" aria-label="Felgendesign">
        {WHEELS.map((w) => (
          <button key={w.id} type="button" role="option" aria-selected={w.id === s.design} className="wheel-card" onClick={() => pick(w)}>
            <img src={`./felgen/${w.id}.webp`} alt="" width={96} height={96} loading="lazy" />
            <span>{w.name}</span>
            <small>{w.maker}</small>
          </button>
        ))}
      </div>
      {entry?.note && <p className="foot">{entry.note}</p>}
      <div className="swatches" role="radiogroup" aria-label="Farbe">
        {FINISHES.map((f) => (
          <button key={f.id} type="button" role="radio" aria-checked={f.id === s.finish} aria-label={f.label} title={f.label} onClick={() => s.set({ finish: f.id, preset: s.preset })}>
            <i style={{ background: f.swatch }} />
          </button>
        ))}
        <span className="swatch-name">{FINISHES.find((f) => f.id === s.finish)?.label}</span>
      </div>
      <Segmented label="Durchmesser" value={inch} onChange={setInch} options={[16, 17, 18, 19].map((n) => ({ value: n, label: `${n} Zoll` }))} />
      {(["front", "rear"] as const).map((a) => {
        const w = s.wheels[a];
        const base = d.wheels.current[a];
        const out = (w.widthJ - (base.widthJ ?? 0)) * 12.7 - (w.et - (base.et ?? 0)) + w.spacer;
        const inn = (w.widthJ - (base.widthJ ?? 0)) * 12.7 + (w.et - (base.et ?? 0)) - w.spacer;
        const e = edgeOf(d, a);
        const gap = e && flush(e.value, w, camber(c, a) ?? 0);
        return (
          <Group key={a} title={a === "front" ? "Vorn" : "Hinten"} note={Math.abs(out) < 0.5 && Math.abs(inn) < 0.5 ? "Steht wie dein montiertes Rad." : `Gegenüber dem montierten Rad außen ${signed(out)} mm, innen ${signed(inn)} mm.`}>
            <Row title="Breite">
              <Stepper label="Felgenbreite" value={w.widthJ} step={0.5} min={6} max={11} onChange={(v) => setAxle(a, { widthJ: v })} format={J} />
            </Row>
            <Row title="Einpresstiefe">
              <Stepper label="Einpresstiefe" value={w.et} step={1} min={0} max={65} onChange={(v) => setAxle(a, { et: v })} format={(v) => `ET ${de(v)}`} />
            </Row>
            <Row title="Spurplatte">
              <Stepper label="Spurplatte" value={w.spacer} step={1} min={0} max={30} onChange={(v) => setAxle(a, { spacer: v })} format={(v) => (v ? `${de(v)} mm` : "keine")} />
            </Row>
            {e && gap !== null && (
              <Row
                title="Felgenhorn zum Kotflügel"
                detail={e.known ? "oben, nach deiner Messung" : `oben, aus deinen Fotos, ±${de(e.tolerance)} mm`}
                value={Math.abs(gap) < 1 ? "bündig" : `${e.known ? "" : "≈ "}${de(Math.abs(gap))} mm ${gap > 0 ? "innen" : "außen"}`}
              />
            )}
          </Group>
        );
      })}
      <label className="switch-row">
        <span>Vorn und hinten gleich ändern</span>
        <input type="checkbox" className="switch" checked={same} onChange={(e) => setSame(e.target.checked)} />
      </label>
      {entry && <p className="foot">{`${SHAPE_NOTE[entry.shape]} ${entry.source}`.trim()}</p>}
    </>
  );
}

function parseTireSizeSafe(t: string): number {
  try {
    return parseTireSize(t).rimInch;
  } catch {
    return 17;
  }
}
