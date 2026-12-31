// Fachansichten: Achszeichnungen, Rollzentren, Gewinde, Rohdaten. Öffnet bildschirmfüllend.
import { lazy, Suspense, useState } from "react";
import type { Computed } from "../app/compute";
import { data, useSetup } from "../app/store";
import { CoiloverPanel } from "./Coilover";
import { Controls } from "./Controls";
import { DataEditor } from "./DataEditor";
import { FitmentPanel } from "./Fitment";
import { FrontView } from "./FrontView";
import { RearView, RollAxisView } from "./RearView";
import { ResultsPanel } from "./ResultsPanel";
import { MeasurementsPanel } from "./Wheels";
import { Segmented } from "./kit/controls";
import { Icon } from "./kit/icons";
import "./technik.css";

const Scene3D = lazy(() => import("../scene/Scene3D"));

export type TechView = "achsen" | "modell" | "daten";

export default function Technik({ c, first, onClose }: { c: Computed; first: TechView; onClose: () => void }) {
  const s = useSetup();
  const [view, setView] = useState<TechView>(first);
  return (
    <div className="full" role="dialog" aria-modal="true" aria-label="Technik">
      <header className="full-head">
        <Segmented
          label="Ansicht"
          value={view}
          onChange={setView}
          options={[
            { value: "achsen", label: "Achsen" },
            { value: "modell", label: "Drahtmodell" },
            { value: "daten", label: "Daten" },
          ]}
        />
        <button type="button" className="round" aria-label="Schließen" onClick={onClose}>
          <Icon name="zu" size={18} weight={2.1} />
        </button>
      </header>
      <div className="tech">
        <p className="disclaimer">
          {data.meta.vehicle} · {data.meta.coilover}. Modell aus geschätzten Anlenkpunkten, ersetzt keine Achsvermessung und keine Abnahme.
        </p>
        {view === "daten" ? (
          <main>
            <DataEditor />
          </main>
        ) : (
          <main className="layout">
            <div className="col-view">
              {view === "achsen" ? (
                <>
                  <FrontView c={c} heightFront={s.heightFront} />
                  <ResultsPanel c={c} roll={s.roll} />
                  <RearView c={c} />
                  <RollAxisView c={c} />
                  <FitmentPanel c={c} />
                </>
              ) : (
                <Suspense fallback={<p className="hint">Modell wird geladen …</p>}>
                  <Scene3D c={c} s={s} />
                </Suspense>
              )}
            </div>
            <div className="col-side">
              <Controls />
              <CoiloverPanel c={c} />
              <MeasurementsPanel />
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
