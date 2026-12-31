// Blatt von unten (Handy): zwei Höhen, am Griff zu ziehen, nach unten wegwischen schließt.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";

export function Sheet({ title, onClose, children, large, onLarge }: { title: string; onClose: () => void; children: ReactNode; large: boolean; onLarge: (v: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; h: number } | null>(null);
  const [off, setOff] = useState<number | null>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [title]);
  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, t: performance.now(), h: ref.current!.offsetHeight };
    setOff(0);
  };
  const move = (e: React.PointerEvent) => {
    if (drag.current) setOff(e.clientY - drag.current.y);
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const dy = e.clientY - d.y;
    const v = dy / Math.max(1, performance.now() - d.t);
    setOff(null);
    if (Math.abs(dy) < 5) onLarge(!large);
    else if (dy > d.h * 0.35 || v > 0.7) large && v <= 1.4 ? onLarge(false) : onClose();
    else if (dy < -40 || v < -0.5) onLarge(true);
  };
  const h = off === null ? undefined : { ["--drag" as string]: `${off}px`, transition: "none" };
  return (
    <div ref={ref} className={large ? "sheet is-large" : "sheet"} style={h} role="region" aria-label={title}>
      <div className="sheet-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => ((drag.current = null), setOff(null))}>
        <span className="grab" />
        <h2>{title}</h2>
        <button type="button" className="round small" aria-label="Blatt schließen" onClick={onClose}>
          <Icon name="zu" size={15} weight={2.4} />
        </button>
      </div>
      <div className="sheet-body" ref={body}>
        {children}
      </div>
    </div>
  );
}
