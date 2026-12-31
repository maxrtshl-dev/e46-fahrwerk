// Querschnitt von Reifen und Felge aus der gerechneten Form – maßstäblich, keine Skizze.
import { useMemo } from "react";
import { section, type TireShape } from "../shape/tireShape";

export function TireSection({ shape, rimJ, deflection, camberDeg }: { shape: TireShape; rimJ: number; deflection: number; camberDeg: number }) {
  const d = useMemo(() => {
    const path = (defl: number) =>
      section(shape, defl)
        .map((p, i) => `${i ? "L" : "M"}${p.a.toFixed(1)} ${(-p.r).toFixed(1)}`)
        .join("");
    return { free: path(0), load: path(Math.max(0, deflection)) };
  }, [shape, deflection]);
  const R = shape.outerRadius;
  const f = shape.flange;
  const half = (rimJ * 25.4) / 2;
  const w = Math.max(shape.sectionWidth, rimJ * 25.4 + 22) / 2 + 14;
  const top = R + 8;
  const h = R - f + 62;
  // Felgenhorn mit Schulter: Maulweite innen, 11 mm Horn, Bett zur Mitte
  const horn = (k: 1 | -1) =>
    `M${k * half} ${-(f - 17.3)}C${k * half} ${-(f - 6)} ${k * (half + 1.5)} ${-f} ${k * (half + 7)} ${-f}C${k * (half + 11)} ${-f} ${k * (half + 11.5)} ${-(f - 5)} ${k * (half + 9)} ${-(f - 7)}L${k * (half + 6.5)} ${-(f - 9)}L${k * (half + 6)} ${-(f - 24)}L${k * (half - 26)} ${-(f - 27)}L${k * (half - 38)} ${-(f - 44)}L0 ${-(f - 46)}L0 ${-(f - 39)}L${k * (half - 41)} ${-(f - 37)}L${k * (half - 29)} ${-(f - 20)}Z`;
  return (
    <svg className="section" viewBox={`${-w} ${-top} ${2 * w} ${h}`} role="img" aria-label="Querschnitt des Reifens auf der Felge" style={{ transform: `rotate(${camberDeg}deg)` }}>
      <path className="section-tire" d={d.free} />
      <path className="section-rim" d={horn(1)} />
      <path className="section-rim" d={horn(-1)} />
    </svg>
  );
}
