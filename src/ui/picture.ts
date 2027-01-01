// Bild zum Weitergeben: Ausschnitt der Bühne, Maße darüber, unten eine Zeile mit den Raddaten.

/** Bildunterschrift: Überschrift und je Zeile Bezeichnung und Werte. */
export interface Caption {
  title: string;
  rows: [string, string][];
}

/** Ausschnitt der Zeichenfläche in Bildschirmpunkten (CSS). */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, "Segoe UI", Roboto, sans-serif';

/** Deckkraft über alle Eltern bis zur Bühne. */
function opacity(el: Element, root: Element): number {
  let o = 1;
  for (let e: Element | null = el; e && e !== root; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
  return o;
}

/** Linien und Schilder der Bühne nachzeichnen; c rechnet schon in Bildschirmpunkten. */
function drawMarks(c: CanvasRenderingContext2D, root: HTMLElement) {
  for (const p of root.querySelectorAll<SVGPathElement>(".stage-marks path")) {
    const d = p.getAttribute("d");
    c.globalAlpha = opacity(p, root);
    if (!d || !c.globalAlpha) continue;
    const s = getComputedStyle(p);
    c.strokeStyle = s.stroke;
    c.lineWidth = parseFloat(s.strokeWidth) || 1;
    c.lineCap = c.lineJoin = "round";
    c.setLineDash(s.strokeDasharray === "none" ? [] : s.strokeDasharray.split(/[ ,]+/).map(parseFloat));
    c.stroke(new Path2D(d));
  }
  c.setLineDash([]);
  const o = root.getBoundingClientRect();
  const at = (r: DOMRect) => [r.left - o.left, r.top - o.top, r.width, r.height] as const;
  c.textBaseline = "middle";
  c.textAlign = "left";
  for (const t of root.querySelectorAll<HTMLElement>(".tag-in")) {
    c.globalAlpha = opacity(t, root);
    if (!c.globalAlpha) continue;
    const s = getComputedStyle(t);
    const [x, y, w, h] = at(t.getBoundingClientRect());
    c.fillStyle = s.backgroundColor;
    c.beginPath();
    c.roundRect(x, y, w, h, Math.min(h / 2, parseFloat(s.borderRadius) || 0));
    c.fill();
    for (const i of t.querySelectorAll<HTMLElement>(".dot")) {
      const [dx, dy, dw, dh] = at(i.getBoundingClientRect());
      c.fillStyle = getComputedStyle(i).backgroundColor;
      c.beginPath();
      c.arc(dx + dw / 2, dy + dh / 2, dw / 2, 0, 7);
      c.fill();
    }
    const words = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const n = words.currentNode;
      const r = document.createRange();
      r.selectNodeContents(n);
      const [tx, ty, , th] = at(r.getBoundingClientRect());
      const f = getComputedStyle(n.parentElement!);
      c.font = `${f.fontWeight} ${f.fontSize} ${f.fontFamily}`;
      c.fillStyle = f.color;
      c.fillText(n.textContent ?? "", tx, ty + th / 2);
    }
  }
  c.globalAlpha = 1;
}

function drawCaption(c: CanvasRenderingContext2D, cap: Caption, w: number, h: number) {
  // Schrift nach der Bildbreite; im Hochformat darf sie etwas größer ausfallen
  const u = Math.max(w / 66, Math.min(h, w) / 46);
  const line = u * 1.62;
  const band = line * (cap.rows.length + 1) + u * 3.4;
  const g = c.createLinearGradient(0, h - band * 1.25, 0, h);
  g.addColorStop(0, "rgba(8,9,11,0)");
  g.addColorStop(0.55, "rgba(8,9,11,0.5)");
  g.addColorStop(1, "rgba(8,9,11,0.74)");
  c.fillStyle = g;
  c.fillRect(0, h - band * 1.25, w, band * 1.25);
  c.textBaseline = "alphabetic";
  const x = u * 2;
  let y = h - u * 1.8 - line * (cap.rows.length - 1);
  c.font = `600 ${u * 1.3}px ${FONT}`;
  c.fillStyle = "#fff";
  c.fillText(cap.title, x, y - line * 1.12, w - 2 * x);
  c.font = `600 ${u}px ${FONT}`;
  const col = Math.max(0, ...cap.rows.map((r) => c.measureText(r[0]).width)) + u * 0.9;
  for (const [label, value] of cap.rows) {
    c.font = `600 ${u}px ${FONT}`;
    c.fillStyle = "rgba(255,255,255,0.62)";
    c.fillText(label, x, y);
    c.font = `400 ${u}px ${FONT}`;
    c.fillStyle = "rgba(255,255,255,0.94)";
    c.fillText(value, x + col, y, w - x - col - u);
    y += line;
  }
}

/**
 * Zusammensetzen. src ist frisch gezeichnet und wird hier sofort kopiert;
 * size ist die Größe der Bühne in Bildschirmpunkten, crop der Ausschnitt daraus.
 */
export function compose(src: HTMLCanvasElement, size: { width: number; height: number }, crop: Crop, caption: Caption | null, marks: HTMLElement | null): Promise<Blob | null> {
  const k = src.width / size.width;
  const out = document.createElement("canvas");
  out.width = Math.round(crop.width * k);
  out.height = Math.round(crop.height * k);
  const c = out.getContext("2d")!;
  c.drawImage(src, Math.round(crop.x * k), Math.round(crop.y * k), out.width, out.height, 0, 0, out.width, out.height);
  if (marks) {
    c.save();
    c.setTransform(k, 0, 0, k, -crop.x * k, -crop.y * k);
    drawMarks(c, marks);
    c.restore();
  }
  if (caption) drawCaption(c, caption, out.width, out.height);
  return new Promise((ok) => out.toBlob(ok, "image/jpeg", 0.92));
}
