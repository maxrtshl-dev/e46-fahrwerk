// Die Bühne: Foto mit gerechneten Rädern, darüber Maße. Steuert Ausschnitt und Bildfolge.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";
import { loadPack } from "../stage/pack";
import { AXLES, FENDER, loadPhotoTexture, PhotoStage, type Axle, type PhotoView, type StageState } from "../stage/photoStage";
import { compose, type Caption } from "./picture";

export type Focus = "auto" | "front" | "rear";
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface Tag {
  axle: Axle;
  /** Hauptzeile der Marke am Rad. */
  text: string;
  sub?: string;
  level?: string;
}

interface Placed {
  hub: [number, number];
  arch: [number, number];
  ground: [number, number];
}

export interface StageHandle {
  /** Bild zum Weitergeben als JPEG, auf Wunsch mit Bildzeile. */
  picture: (caption?: Caption) => Promise<Blob | null>;
}

/** ?leicht: weniger Lichtproben, für sehr schwache Geräte und automatische Tests. */
const LIGHT = new URLSearchParams(window.location.search).has("leicht");

const ease = (t: number) => 1 - Math.pow(1 - t, 4);

interface Props {
  /** Kennung der Ansicht; null, solange die Auswahl noch lädt. */
  photo: string | null;
  /** Höhen auf dem Foto, falls nachgemessen; sonst gelten die aus dem Paket. */
  reference: { heightFront: number; heightRear: number } | null;
  state: StageState | null;
  /** Während des Ziehens: Karosserie sofort, Räder erst danach neu. */
  live: boolean;
  focus: Focus;
  insets: Insets;
  tags: Tag[];
  dims: boolean;
  onFocus: (f: Focus) => void;
  onMissing: () => void;
}

export const Stage = forwardRef<StageHandle, Props>(function Stage({
  photo,
  reference,
  state,
  live,
  focus,
  insets,
  tags,
  dims,
  onFocus,
  onMissing,
}, ref) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Standbild der alten Ansicht, das beim Wechsel ausblendet. */
  const still = useRef<HTMLCanvasElement>(null);
  const gl = useRef<THREE.WebGLRenderer | null>(null);
  const stage = useRef<PhotoStage | null>(null);
  const raf = useRef(0);
  const view = useRef<PhotoView | null>(null);
  const move = useRef<{ from: PhotoView; to: PhotoView; t0: number } | null>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState(false);
  const [placed, setPlaced] = useState<Partial<Record<Axle, Placed>> | null>(null);
  const latest = useRef({ state, insets, focus, reference });
  latest.current = { state, insets, focus, reference };

  const place = useCallback(() => {
    const s = stage.current;
    const st = latest.current.state;
    if (!s || !st) return;
    const d = window.devicePixelRatio > 1 ? Math.min(2, window.devicePixelRatio) : 1;
    const px = (p: [number, number, number], body = false) => s.toCanvas(p, body).map((v) => v / d) as [number, number];
    const out: Partial<Record<Axle, Placed>> = {};
    for (const a of s.axles) {
      const c = s.wheelCenter(a);
      const ref = s.info[a].center;
      const h0 = a === "front" ? s.ref.heightFront : s.ref.heightRear;
      out[a] = { hub: px(c), arch: px([ref[0], s.info.side * FENDER, ref[2] + h0], true), ground: px([c[0], c[1], 0]) };
    }
    setPlaced(out);
  }, []);

  const loop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    const tick = (now: number) => {
      const s = stage.current;
      if (!s) return;
      const m = move.current;
      if (m) {
        const t = Math.min(1, (now - m.t0) / 620);
        const k = ease(t);
        const v = { cx: m.from.cx + (m.to.cx - m.from.cx) * k, cy: m.from.cy + (m.to.cy - m.from.cy) * k, scale: m.from.scale * Math.pow(m.to.scale / m.from.scale, k) };
        view.current = v;
        s.setView(v, t >= 1);
        place();
        if (t >= 1) move.current = null;
      }
      const more = s.frame();
      if (s.visible) {
        setShown(true);
        still.current?.classList.remove("is-on");
      }
      if (more || move.current) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, [place]);

  /** Ausschnitt, der Auto oder Rad in die freie Fläche setzt. */
  const target = useCallback((): PhotoView | null => {
    const s = stage.current;
    const { insets: i, focus: f } = latest.current;
    const el = box.current;
    if (!s || !el) return null;
    const d = window.devicePixelRatio > 1 ? Math.min(2, window.devicePixelRatio) : 1;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const fw = Math.max(120, w - i.left - i.right);
    const fh = Math.max(120, h - i.top - i.bottom);
    const [bx, by, bw, bh] = s.info.bodyBox;
    let r: [number, number, number, number];
    const { near, cutLeft } = s.info;
    const wheel = f === "auto" ? near : s.axles.includes(f) ? f : undefined;
    if (!wheel) r = [bx - bw * 0.03, by - bh * 0.12, bw * 1.06, bh * 1.36];
    else {
      const [cx, cy, half] = s.wheelBox(wheel);
      // Nahaufnahme: ohne Blick auf ein einzelnes Rad bleibt der Kotflügel mit im Bild
      const g = f === "auto" ? 1.36 : 1;
      r = [cx - half * 1.3 * g, cy - half * 1.42 * g, half * 2.6 * g, half * 2.6 * g];
    }
    let k = Math.min(fw / r[2], fh / r[3]);
    k = Math.min(k, 2.6);
    // Über den Rand hinaus setzt sich die Kulisse gespiegelt fort – dort liegt meist das Blatt
    let cx = r[0] + r[2] / 2 + (w / 2 - (i.left + fw / 2)) / k;
    if (cutLeft !== undefined) cx = Math.max(cx, cutLeft + w / 2 / k);
    const cy = r[1] + r[3] / 2 + (h / 2 - (i.top + fh / 2)) / k;
    return { cx, cy, scale: k * d };
  }, []);

  const go = useCallback(
    (animate: boolean) => {
      const to = target();
      if (!to || !stage.current) return;
      if (animate && view.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) move.current = { from: view.current, to, t0: performance.now() };
      else {
        move.current = null;
        view.current = to;
        stage.current.setView(to, true);
        place();
      }
      loop();
    },
    [loop, place, target],
  );

  useImperativeHandle(
    ref,
    () => ({
      picture: async (caption) => {
        const [s, el, b] = [stage.current, canvas.current, box.current];
        if (!s || !el || !b) return null;
        // unmittelbar vor dem Auslesen neu zeichnen: der Puffer gilt nur für dieses Bild
        s.dirty = true;
        s.frame();
        const size = { width: b.clientWidth, height: b.clientHeight };
        return compose(el, size, { x: 0, y: 0, ...size }, caption ?? null, null);
      },
    }),
    [],
  );

  // Zeichenfläche einmal anlegen
  useEffect(() => {
    const r = new THREE.WebGLRenderer({ canvas: canvas.current!, antialias: false, alpha: false, powerPreference: "high-performance" });
    r.setPixelRatio(1);
    gl.current = r;
    const ro = new ResizeObserver(() => {
      const el = box.current!;
      setSize([el.clientWidth, el.clientHeight]);
    });
    ro.observe(box.current!);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf.current);
      stage.current?.dispose();
      stage.current = null;
      r.dispose();
      gl.current = null;
    };
  }, []);

  // Foto laden
  useEffect(() => {
    if (!photo) return;
    let off = false;
    setReady(false);
    void (async () => {
      const pack = await loadPack(photo);
      if (off) return;
      if (!pack) {
        onMissing();
        return;
      }
      const [plate, body, cap] = await Promise.all([loadPhotoTexture(pack.plateUrl), loadPhotoTexture(pack.bodyUrl), pack.capUrl ? loadPhotoTexture(pack.capUrl).catch(() => null) : null]);
      if (off || !gl.current) return;
      const [old, el, copy] = [stage.current, canvas.current, still.current];
      if (old && el && copy) {
        // letztes Bild festhalten, bis die neue Ansicht steht
        old.dirty = true;
        old.frame();
        copy.width = el.width;
        copy.height = el.height;
        copy.getContext("2d")!.drawImage(el, 0, 0);
        copy.classList.add("is-on");
        cancelAnimationFrame(raf.current);
        move.current = null;
        setPlaced(null);
      }
      old?.dispose();
      stage.current = new PhotoStage(gl.current, pack.info, latest.current.reference ?? pack.reference, plate, body, LIGHT ? { lights: 8, shadow: 512, showAfter: 1 } : {});
      if (cap) stage.current.setCap(cap);
      view.current = null;
      setReady(true);
    })();
    return () => {
      off = true;
    };
  }, [photo, onMissing]);

  // Größe der Zeichenfläche
  useEffect(() => {
    if (!gl.current || !size[0]) return;
    const d = window.devicePixelRatio > 1 ? Math.min(2, window.devicePixelRatio) : 1;
    gl.current.setSize(Math.round(size[0] * d), Math.round(size[1] * d), false);
    if (ready) go(false);
  }, [size, ready, go]);

  useEffect(() => {
    if (!ready || !reference) return;
    stage.current?.setReference(reference);
    place();
    loop();
  }, [reference, ready, place, loop]);

  // Stand übernehmen
  useEffect(() => {
    if (!ready || !state || !stage.current) return;
    // Erst die Karosserie, die Räder kurz danach – so bleibt jede Bedienung flüssig
    stage.current.setState(state, true);
    place();
    loop();
    if (live) return;
    const t = window.setTimeout(() => {
      stage.current?.setState(state, false);
      loop();
    }, 90);
    return () => window.clearTimeout(t);
  }, [state, live, ready, loop, place]);

  // Ausschnitt wechseln
  useEffect(() => {
    if (ready) go(true);
  }, [focus, insets.top, insets.right, insets.bottom, insets.left, ready, go]);

  const hit = (e: React.MouseEvent) => {
    if (!placed) return;
    const b = box.current!.getBoundingClientRect();
    const [x, y] = [e.clientX - b.left, e.clientY - b.top];
    for (const a of AXLES) {
      const p = placed[a];
      if (!p) continue;
      const r = Math.hypot(p.ground[0] - p.hub[0], p.ground[1] - p.hub[1]);
      if (Math.hypot(x - p.hub[0], y - p.hub[1]) < r * 1.1) {
        onFocus(focus === a ? "auto" : a);
        return;
      }
    }
    if (focus !== "auto") onFocus("auto");
  };

  return (
    <div ref={box} className={shown ? "stage is-shown" : "stage"} onClick={hit}>
      <canvas ref={canvas} aria-label="Dein E46 im Foto mit den gewählten Rädern" role="img" />
      <canvas ref={still} className="stage-still" aria-hidden="true" />
      {placed && shown && (
        <svg className="stage-marks" width={size[0]} height={size[1]} aria-hidden="true">
          {dims &&
            AXLES.map((a) => {
              const p = placed[a];
              if (!p) return null;
              return (
                <g key={a} className="dim">
                  <line x1={p.hub[0]} y1={p.hub[1]} x2={p.arch[0]} y2={p.arch[1]} />
                  <line x1={p.arch[0] - 11} y1={p.arch[1]} x2={p.arch[0] + 11} y2={p.arch[1]} />
                  <circle cx={p.hub[0]} cy={p.hub[1]} r={3.2} />
                </g>
              );
            })}
        </svg>
      )}
      {placed &&
        shown &&
        tags
          .filter((t) => focus === "auto" || focus === t.axle)
          .map((t) => {
            const p = placed[t.axle];
            if (!p) return null;
            return <Mark key={t.axle} tag={t} x={p.arch[0]} y={p.arch[1]} min={insets.left + 10} max={size[0] - insets.right - 10} />;
          })}
    </div>
  );
});

/** Marke über dem Radlauf; rückt am Bildrand so weit herein, dass sie ganz lesbar bleibt. */
function Mark({ tag, x, y, min, max }: { tag: Tag; x: number; y: number; min: number; max: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [half, setHalf] = useState(0);
  useLayoutEffect(() => {
    if (ref.current) setHalf(ref.current.offsetWidth / 2);
  }, [tag.text, tag.sub, tag.level]);
  const at = Math.min(Math.max(x, min + half), max - half);
  return (
    <div className="tag" style={{ transform: `translate(${at}px, ${y}px)` }}>
      <span ref={ref} className="tag-in">
        {tag.level && <i className={`dot dot-${tag.level}`} />}
        <b>{tag.text}</b>
        {tag.sub && <small>{tag.sub}</small>}
      </span>
    </div>
  );
}
