import type { Computed } from "../../app/compute";
import { camber, type AxleKey } from "../../app/stageState";
import { useSetup } from "../../app/store";
import type { E46Data } from "../../core/data";
import { req } from "../../core/data";
import type { StageState } from "../../stage/photoStage";
import { AxleSection } from "../AxleSection";
import { de, Group, Row, signed, Slider, Stepper } from "../kit/controls";
import { edgeOf } from "./edge";

interface Props {
  d: E46Data;
  c: Computed;
  state: StageState | null;
  ghost: StageState | null;
  /** Der Schnitt läuft schon auf der Bühne: dann keine zweite Zeichnung hier. */
  spatial: boolean;
  onLive: (on: boolean) => void;
  onAxle: (a: AxleKey) => void;
}

export function CamberPanel({ d, c, state, ghost, spatial, onLive, onAxle }: Props) {
  const s = useSetup();
  const maxCorr = req(d.frontHardpoints.maxCamberOffsetAtTop);
  const deg = (v: number | null | undefined, n = 1) => (v === null || v === undefined ? "–" : `${de(v, n)}°`);
  const stock = { front: c.stockAxle?.left.camberRoadDeg ?? null, rear: c.rear?.stock.camberBodyDeg ?? null };
  const band = c.rear?.bandStatic.camberDeg;
  // Domlager geht in Grad ein, geschraubt wird in mm am Dom
  const domMm = c.strutShift;
  const setF = (v: number) => {
    s.set({ camberCorrDeg: v, preset: s.preset });
    onAxle("front");
  };
  const setR = (v: number) => {
    s.set({ camberOffsetRearDeg: v, preset: s.preset });
    onAxle("rear");
  };
  const axles: { a: AxleKey; name: string; how: string }[] = [
    { a: "front", name: "Vorn", how: s.camberCorrDeg ? `Dom ${de(domMm, 1)} mm nach innen` : "Domlager in Serienlage" },
    { a: "rear", name: "Hinten", how: s.camberOffsetRearDeg ? `Exzenter ${signed(s.camberOffsetRearDeg, 1)}° verstellt` : "Exzenter in Mittellage" },
  ];
  return (
    <>
      {state && !spatial && (
        <div className="section-pair">
          {axles.map(({ a, name }) => {
            const v = camber(c, a);
            const e = edgeOf(d, a);
            return (
              <figure key={a}>
                <AxleSection wheel={state[a]} ghost={ghost?.[a]} height={a === "front" ? state.heightFront : state.heightRear} edge={e?.value ?? null} edgeKnown={e?.known ?? false} />
                <figcaption>
                  <b>{deg(v)}</b>
                  <span>{name}</span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
      <section className="tune">
        <header>
          <div>
            <h3>
              Vorn <b>{deg(camber(c, "front"))}</b>
            </h3>
            <p>
              Serie {deg(stock.front)}. {axles[0]!.how}
            </p>
          </div>
          <Stepper label="Sturzkorrektur vorn" value={s.camberCorrDeg} step={0.1} min={0} max={3} onChange={setF} format={(v) => (v ? `−${de(v, 1)}°` : "0°")} />
        </header>
        <Slider label="Sturzkorrektur vorn" value={s.camberCorrDeg} min={0} max={3} step={0.1} onActive={onLive} onChange={setF} format={(v) => `${de(v, 1)} Grad mehr negativer Sturz`} />
        {domMm > maxCorr && <p className="warn">Mehr als {de(maxCorr)} mm gibt das Domlager nicht her. Dafür braucht es ein verstellbares Domlager.</p>}
      </section>
      <section className="tune">
        <header>
          <div>
            <h3>
              Hinten <b>{deg(camber(c, "rear"))}</b>
            </h3>
            <p>
              Serie {deg(stock.rear)}. {axles[1]!.how}
            </p>
          </div>
          <Stepper label="Exzenter hinten" value={s.camberOffsetRearDeg} step={0.1} min={-2} max={2} onChange={setR} format={(v) => (v ? `${signed(v, 1)}°` : "0°")} />
        </header>
        <Slider label="Exzenter hinten" value={s.camberOffsetRearDeg} min={-2} max={2} step={0.1} onActive={onLive} onChange={setR} format={(v) => `${de(v, 1)} Grad`} />
      </section>
      <Group title="Was die Höhe schon ausmacht" note="Aus dem Fahrwerksmodell mit geschätzten Anlenkpunkten. Vor dem Eintragen vermessen lassen.">
        <Row title="Vorn durch die Tieferlegung" value={stock.front !== null && camber(c, "front") !== null ? `${signed(camber(c, "front")! + s.camberCorrDeg - stock.front, 1)}°` : "–"} />
        <Row title="Hinten durch die Tieferlegung" detail={band ? `Streubereich ${de(band.min, 1)}° bis ${de(band.max, 1)}°` : undefined} value={stock.rear !== null && camber(c, "rear") !== null ? `${signed(camber(c, "rear")! - s.camberOffsetRearDeg - stock.rear, 1)}°` : "–"} />
      </Group>
      <p className="foot">Die gestrichelte Linie ist dein Rad, wie es heute montiert ist.</p>
    </>
  );
}
