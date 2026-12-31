// Querschnitt von Reifen und Felge aus der gerechneten Form – maßstäblich, keine Skizze.
// Gezeigt wird der obere Schnitt: Flanke, Wulst im Horn, Gürtel und die Breiten dazu.
import { useId, useMemo } from "react";
import type { StageWheel } from "../stage/photoStage";
import { tireShape } from "../shape/tireShape";
import { rimPaths, tirePaths } from "./sectionPaths";
import { de } from "./kit/controls";

export function TireSection({ wheel, ghost, width }: { wheel: StageWheel; ghost?: StageWheel | null; width: number }) {
  const id = useId().replace(/:/g, "");
  const key = JSON.stringify([wheel.design, wheel.tire, wheel.et]);
  const gKey = ghost ? JSON.stringify(ghost.tire) : "";
  const s = useMemo(() => {
    const shape = tireShape(wheel.tire);
    return { shape, t: tirePaths(shape, 0, 1), r: rimPaths(wheel.design, wheel.tire.rimInch, wheel.tire.rimJ, wheel.et, 1) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const g = useMemo(
    () => (ghost && gKey !== JSON.stringify(wheel.tire) ? tirePaths(tireShape(ghost.tire), 0, 1).outline : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gKey, key],
  );
  const R = s.shape.outerRadius;
  const f = s.shape.flange;
  const half = Math.max(s.shape.sectionWidth, wheel.tire.rimJ * 25.4 + 22, 250) / 2 + 12;
  // breiteste Stelle der Flanke für die Maßlinie
  const wide = s.shape.wall.reduce((a, b) => (b[0] > a[0] ? b : a));
  const w = s.shape.sectionWidth / 2;
  const top = R + 44;
  const h = R - f + 122;
  return (
    <svg className="section" viewBox={`${-half} ${-top} ${2 * half} ${h}`} role="img" aria-label={`Querschnitt: Reifen ${de(width)} mm breit auf ${de(wheel.tire.rimJ, 1)} Zoll Felge`}>
      <defs>
        <linearGradient id={`${id}d`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#878c93" />
          <stop offset="1" stopColor="#d3d7dc" />
        </linearGradient>
        <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#4a4b50" />
          <stop offset="1" stopColor="#2b2c2f" />
        </linearGradient>
        <clipPath id={`${id}c`}>
          <rect x={-half} y={-top} width={2 * half} height={h} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id}c)`}>
        <path className="sec-rubber" d={s.t.rubber} style={{ fill: `url(#${id}g)` }} />
        <path className="sec-belt" d={s.t.belts} />
        {s.t.beads.map((b, i) => (
          <circle key={i} className="sec-bead" cx={b[0]} cy={b[1]} r={4} />
        ))}
        <path d={s.r.disc} fill={`url(#${id}d)`} />
        <path className="sec-bed" d={s.r.bed} />
        {g && (
          <g className="sec-ghost">
            <path d={g} />
          </g>
        )}
      </g>
      <g className="sec-measure">
        <path d={`M${-w} ${-R - 6}V${-top + 20}M${w} ${-R - 6}V${-top + 20}M${-w} ${-top + 26}H${w}`} />
        <path className="is-faint" d={`M${-w} ${-wide[1]}V${-R - 6}M${w} ${-wide[1]}V${-R - 6}`} />
        <text x={0} y={-top + 17} textAnchor="middle">
          {de(width)} mm
        </text>
      </g>
    </svg>
  );
}
