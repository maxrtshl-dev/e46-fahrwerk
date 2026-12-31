// Schnitt durch ein Rad, von vorn gesehen: Reifen, Felge, Radlaufkante – maßstäblich.
// Das montierte Rad liegt als Umriss darunter, damit man sieht, was sich verschiebt.
import { useId, useMemo } from "react";
import type { StageWheel } from "../stage/photoStage";
import { tireShape } from "../shape/tireShape";
import { rimPaths, tirePaths } from "./sectionPaths";

function build(w: StageWheel) {
  const shape = tireShape(w.tire);
  const defl = Math.max(0, shape.outerRadius - w.staticRadius);
  const { rimInch, rimJ } = w.tire;
  return {
    top: tirePaths(shape, 0, 1),
    bottom: tirePaths(shape, defl, -1),
    rimTop: rimPaths(w.design, rimInch, rimJ, w.et, 1),
    rimBottom: rimPaths(w.design, rimInch, rimJ, w.et, -1),
    /** Felgenmitte ab Radanlagefläche. */
    shift: w.spacer - w.et,
  };
}

export function AxleSection({
  wheel,
  ghost,
  height,
  edge,
  edgeKnown,
  crop = "full",
}: {
  wheel: StageWheel;
  ghost?: StageWheel | null;
  /** Radmitte → Radlaufkante. */
  height: number;
  /** Radlaufkante seitlich ab Radanlagefläche; null = unbekannt. */
  edge: number | null;
  edgeKnown: boolean;
  crop?: "full" | "top";
}) {
  const id = useId().replace(/:/g, "");
  const key = JSON.stringify(wheel);
  const gKey = JSON.stringify(ghost ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const w = useMemo(() => build(wheel), [key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const g = useMemo(() => (ghost && gKey !== key ? build(ghost) : null), [gKey, key]);
  const R = wheel.staticRadius;
  const top = Math.max(height + 96, 400);
  const bottom = crop === "full" ? R + 16 : 40;
  const [x0, x1] = [-250, Math.max(150, (edge ?? 84) + 66)];
  // negativer Sturz: oben nach innen (links)
  const turn = `rotate(${wheel.camberDeg.toFixed(2)})`;
  return (
    <svg className="axle-section" viewBox={`${x0} ${-top} ${x1 - x0} ${top + bottom}`} role="img" aria-label={`Schnitt durch das Rad mit ${wheel.camberDeg.toFixed(1).replace(".", ",")} Grad Sturz`}>
      <defs>
        <clipPath id={`${id}r`}>
          <rect x={-400} y={-600} width={900} height={600 + R} />
        </clipPath>
        <linearGradient id={`${id}a`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#8f949b" />
          <stop offset="1" stopColor="#d7dbe0" />
        </linearGradient>
      </defs>
      <line className="sec-plumb" x1={0} x2={0} y1={-top + 8} y2={bottom} />
      <g clipPath={`url(#${id}r)`}>
        <g transform={turn}>
          <g className="sec-hub">
            <rect x={-46} y={-74} width={46} height={148} rx={5} />
            <rect x={-62} y={-150} width={22} height={300} rx={2} />
          </g>
          <g transform={`translate(${w.shift} 0)`}>
            {[
              [w.top, w.rimTop],
              [w.bottom, w.rimBottom],
            ].map(([t, r], i) => (
              <g key={i}>
                <path className="sec-rubber" d={(t as typeof w.top).rubber} />
                <path className="sec-belt" d={(t as typeof w.top).belts} />
                {(t as typeof w.top).beads.map((b, k) => (
                  <circle key={k} className="sec-bead" cx={b[0]} cy={b[1]} r={4.2} />
                ))}
                <path className="sec-disc" d={(r as typeof w.rimTop).disc} fill={`url(#${id}a)`} />
                <path className="sec-bed" d={(r as typeof w.rimTop).bed} />
              </g>
            ))}
          </g>
          <line className="sec-axis" x1={-120} x2={120} y1={0} y2={0} />
        </g>
        {g && ghost && (
          <g className="sec-ghost" transform={`rotate(${ghost.camberDeg.toFixed(2)}) translate(${g.shift} 0)`}>
            <path d={g.top.outline} />
            <path d={g.bottom.outline} />
          </g>
        )}
      </g>
      {edge !== null && (
        <g className={edgeKnown ? "sec-body" : "sec-body is-guess"} transform={`translate(${edge} ${-height})`}>
          <path d="M-15 -3.5C-9 0 -3 0.500 0 0C3.500 -0.600 4 -4 5 -9C9 -30 13 -48 15 -70C16 -80 15.500 -88 15 -110" />
        </g>
      )}
      <line className="sec-road" x1={x0} x2={x1} y1={R} y2={R} />
    </svg>
  );
}
