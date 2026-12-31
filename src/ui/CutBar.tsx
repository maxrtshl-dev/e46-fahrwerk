// Leiste zum Schnitt: Achse wählen, Schnitt um den Radlauf führen, schließen.
import type { ArchView } from "../app/arch";
import { CUT_FROM, CUT_TO } from "../app/arch";
import type { AxleKey } from "../app/stageState";
import { whereOnArch } from "../core/arch";
import { ampel } from "../core/fitment";
import { de, Segmented, Slider } from "./kit/controls";
import { Icon } from "./kit/icons";

const TONE = { gruen: "var(--ok)", gelb: "var(--warn)", rot: "var(--bad)", unbekannt: "var(--open)" } as const;

/** Farbband: wie viel Luft an jeder Stelle des Radlaufs bleibt. */
function band(v: ArchView): string {
  const at = (deg: number) => ((deg - CUT_FROM) / (CUT_TO - CUT_FROM)) * 100;
  return `linear-gradient(90deg, ${v.strip.map((p) => `${TONE[ampel(p.gap)]} ${at(p.deg).toFixed(1)}%`).join(", ")})`;
}

export function CutBar({ axle, deg, view, bottom, onAxle, onDeg, onActive, onClose }: { axle: AxleKey; deg: number; view: ArchView; bottom: number; onAxle: (a: AxleKey) => void; onDeg: (d: number) => void; onActive: (on: boolean) => void; onClose: () => void }) {
  return (
    <div className="cutbar glass" role="group" aria-label="Schnitt" style={{ bottom }}>
      <Segmented
        label="Achse"
        value={axle}
        onChange={onAxle}
        options={[
          { value: "front", label: "Vorn" },
          { value: "rear", label: "Hinten" },
        ]}
      />
      <Slider
        label="Stelle am Radlauf"
        value={deg}
        min={CUT_FROM}
        max={CUT_TO}
        band={band(view)}
        ticks={[Math.round(view.tight.deg)]}
        onActive={onActive}
        onChange={onDeg}
        format={(v) => `${whereOnArch(v)}, Abstand ungefähr ${de(view.at.gap.gap)} Millimeter`}
      />
      <button type="button" className="round small" aria-label="Schnitt schließen" onClick={onClose}>
        <Icon name="zu" size={16} weight={2} />
      </button>
    </div>
  );
}
