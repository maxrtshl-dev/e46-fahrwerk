// Bedienelemente der neuen Oberfläche: Regler, Schrittknöpfe, Auswahl, Zeilen.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Ampel } from "../../core/legal";
import { Icon } from "./icons";

export const de = (v: number, digits = 0) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits).replace(".", ",").replace(/^-/, "−");
export const signed = (v: number, digits = 0) => (v > 0.5 * 10 ** -digits ? "+" : "") + de(v, digits);

export interface Mark {
  value: number;
  label: string;
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  onActive,
  format,
  marks = [],
  ticks = [],
  bad,
  band,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  /** Meldet Beginn und Ende des Ziehens – die Bühne rechnet solange nur das Nötigste. */
  onActive?: (on: boolean) => void;
  format: (v: number) => string;
  marks?: Mark[];
  /** Rastpunkte ohne Beschriftung. */
  ticks?: number[];
  /** Bereich, der nicht zulässig ist: bis zu diesem Wert rot. */
  bad?: number;
  /** Farbband statt Füllung. */
  band?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const pct = (v: number) => ((Math.min(max, Math.max(min, v)) - min) / (max - min)) * 100;
  const snap = (v: number) => {
    let r = Math.round(v / step) * step;
    // Marken rasten leicht ein
    for (const m of marks) if (Math.abs(v - m.value) < (max - min) * 0.012) r = m.value;
    for (const m of ticks) if (Math.abs(v - m) < (max - min) * 0.025) r = m;
    return Number(Math.min(max, Math.max(min, r)).toFixed(4));
  };
  const at = (x: number) => {
    const b = ref.current!.getBoundingClientRect();
    return snap(min + ((x - b.left - 13) / (b.width - 26)) * (max - min));
  };
  const key = (e: React.KeyboardEvent) => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    onChange(Number(Math.min(max, Math.max(min, value + d * step)).toFixed(4)));
  };
  const left = (v: number) => `calc(13px + (100% - 26px) * ${pct(v) / 100})`;
  return (
    <div className="slider">
      <div
        ref={ref}
        className="slider-hit"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        onKeyDown={key}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = true;
          onActive?.(true);
          onChange(at(e.clientX));
        }}
        onPointerMove={(e) => drag.current && onChange(at(e.clientX))}
        onPointerUp={() => {
          drag.current = false;
          onActive?.(false);
        }}
        onPointerCancel={() => {
          drag.current = false;
          onActive?.(false);
        }}
      >
        <div className={band ? "slider-track is-band" : "slider-track"} style={band ? { background: band } : undefined}>
          {bad !== undefined && <span className="slider-bad" style={{ width: left(bad) }} />}
          {!band && <span className="slider-fill" style={{ width: left(value) }} />}
        </div>
        {ticks.map((t) => (
          <span key={t} className="slider-tick" style={{ left: left(t) }} />
        ))}
        {marks.map((m) => (
          <span key={m.label} className="slider-tick" style={{ left: left(m.value) }} />
        ))}
        <span className="slider-thumb" style={{ left: left(value) }} />
      </div>
      {marks.length > 0 && (
        <div className="slider-marks">
          {marks.map((m) => (
            <button key={m.label} type="button" style={{ left: left(m.value) }} onClick={() => onChange(m.value)}>
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Schrittknöpfe mit Wiederholung bei langem Druck. */
export function Stepper({ label, value, step, min, max, onChange, format }: { label: string; value: number; step: number; min: number; max: number; onChange: (v: number) => void; format: (v: number) => string }) {
  const timer = useRef<number | undefined>(undefined);
  const now = useRef(value);
  now.current = value;
  const go = (d: number) => {
    const v = Number(Math.min(max, Math.max(min, now.current + d * step)).toFixed(3));
    if (v !== now.current) onChange(v);
  };
  const press = (d: number) => {
    go(d);
    let wait = 380;
    const again = () => {
      go(d);
      wait = Math.max(60, wait * 0.8);
      timer.current = window.setTimeout(again, wait);
    };
    timer.current = window.setTimeout(again, wait);
  };
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);
  const btn = (d: number) => (
    <button
      type="button"
      className="step"
      aria-label={`${label} ${d > 0 ? "erhöhen" : "verringern"}`}
      disabled={d > 0 ? value >= max : value <= min}
      onPointerDown={(e) => {
        if (e.button === 0) press(d);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go(d);
        }
      }}
    >
      <Icon name={d > 0 ? "plus" : "minus"} size={18} weight={2} />
    </button>
  );
  return (
    <div className="stepper" role="group" aria-label={label}>
      {btn(-1)}
      <output className="step-value">{format(value)}</output>
      {btn(1)}
    </div>
  );
}

export function Segmented<T extends string | number>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const i = options.findIndex((o) => o.value === value);
  return (
    <div className="segmented" role="radiogroup" aria-label={label} style={{ ["--n" as string]: options.length, ["--i" as string]: i }}>
      {i >= 0 && <span className="segmented-thumb" />}
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="chip" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const Dot = ({ level }: { level: Ampel }) => <span className={`dot dot-${level}`} aria-hidden="true" />;
export const AMPEL_TEXT: Record<Ampel, string> = { gruen: "passt", gelb: "knapp", rot: "passt nicht", unbekannt: "offen" };

export function Row({ title, detail, value, level, onClick, selected, children }: { title: ReactNode; detail?: ReactNode; value?: ReactNode; level?: Ampel; onClick?: () => void; selected?: boolean; children?: ReactNode }) {
  const inner = (
    <>
      {level && <Dot level={level} />}
      <span className="row-main">
        <span className="row-title">{title}</span>
        {detail && <span className="row-detail">{detail}</span>}
      </span>
      {value !== undefined && <span className="row-value">{value}</span>}
      {selected !== undefined && <span className="row-check">{selected && <Icon name="haken" size={18} weight={2.2} />}</span>}
      {children}
    </>
  );
  return onClick ? (
    <button type="button" className="row" onClick={onClick} aria-pressed={selected}>
      {inner}
    </button>
  ) : (
    <div className="row">{inner}</div>
  );
}

export function Group({ title, note, children }: { title?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="group">
      {title && <h3>{title}</h3>}
      <div className="group-box">{children}</div>
      {note && <p className="group-note">{note}</p>}
    </section>
  );
}

/** Aufklappbare Zeile für Erklärungen. */
export function Disclosure({ title, value, level, children, open: initial = false }: { title: ReactNode; value?: ReactNode; level?: Ampel; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className={open ? "disclosure open" : "disclosure"}>
      <button type="button" className="row" aria-expanded={open} onClick={() => setOpen(!open)}>
        {level && <Dot level={level} />}
        <span className="row-main">
          <span className="row-title">{title}</span>
        </span>
        {value !== undefined && <span className="row-value">{value}</span>}
        <span className="row-chevron">
          <Icon name="weiter" size={15} weight={2.2} />
        </span>
      </button>
      {open && <div className="disclosure-body">{children}</div>}
    </div>
  );
}
