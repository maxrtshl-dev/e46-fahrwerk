// Drehbare Bühne: Wagen in 3D. Wischen dreht, zwei Finger zoomen, Tipp aufs Rad holt es heran.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import { loadBody, type Axle } from "../stage/car/body";
import { Orbit, type Pose, type Window } from "../stage/car/orbit";
import { AXLES, CarStage, type CarStageState, type Side } from "../stage/car/stage";
import type { Focus, Insets, StageHandle, Tag } from "./Stage";

/** ?leicht: weniger Lichtproben, für sehr schwache Geräte und automatische Tests. */
const LIGHT = new URLSearchParams(window.location.search).has("leicht");
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const dpr = () => Math.min(2, Math.max(1, window.devicePixelRatio || 1));

const START: Pose = { az: -40, el: 8, zoom: 1 };
/** Feste Ansichten für das Menü. */
export const POSES: { id: string; label: string; pose: Pose }[] = [
  { id: "schraeg", label: "Schräg von vorn", pose: START },
  { id: "seite", label: "Von der Seite", pose: { az: -90, el: 4, zoom: 1 } },
  { id: "front", label: "Von vorn", pose: { az: 0, el: 5, zoom: 1 } },
  { id: "heck", label: "Schräg von hinten", pose: { az: -146, el: 9, zoom: 1 } },
];

export interface CarViewHandle extends StageHandle {
  look: (pose: Pose) => void;
}

interface Props {
  state: CarStageState | null;
  live: boolean;
  focus: Focus;
  insets: Insets;
  tags: Tag[];
  dims: boolean;
  onFocus: (f: Focus) => void;
  onError: () => void;
}

export const CarView = forwardRef<CarViewHandle, Props>(function CarView({ state, live, focus, insets, tags, dims, onFocus, onError }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lines = useRef<SVGPathElement>(null);
  const marks = useRef<Partial<Record<Axle, HTMLDivElement | null>>>({});
  const stage = useRef<CarStage | null>(null);
  const gl = useRef<THREE.WebGLRenderer | null>(null);
  const orbit = useRef(new Orbit(calm() ? START : { az: -78, el: 5, zoom: 0.9 }));
  const raf = useRef(0);
  const pace = useRef({ last: 0, mean: 12, n: 0 });
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState(false);
  const latest = useRef({ insets, focus, dims, state });
  latest.current = { insets, focus, dims, state };

  const win = useCallback((): Window | null => {
    const el = box.current;
    return el ? { width: el.clientWidth, height: el.clientHeight, insets: latest.current.insets } : null;
  }, []);

  /** Marken und Maßlinien an ihren Platz; läuft bei jedem Bild, deshalb am React-Baum vorbei. */
  const overlay = useCallback(() => {
    const s = stage.current;
    const w = win();
    if (!s || !w || !latest.current.state) return;
    const { insets: i, dims: withDims, focus: f } = latest.current;
    const facing = -Math.sin((orbit.current.pose.az * Math.PI) / 180);
    const side: Side = facing >= 0 ? "right" : "left";
    const clear = Math.min(1, Math.max(0, (Math.abs(facing) - 0.24) / 0.16));
    let d = "";
    for (const a of AXLES) {
      const el = marks.current[a];
      const at = (p: THREE.Vector3): [number, number, number] => {
        const q = s.project(p);
        return [q[0] * w.width, q[1] * w.height, q[2]];
      };
      const top = at(s.archPoint(a, side));
      const on = f === "auto" || f === a ? clear : 0;
      if (el) {
        const half = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
        const [lo, hi] = [i.left + 10 + half / 2, w.width - i.right - 10 - half / 2];
        el.style.transform = `translate(${Math.min(Math.max(top[0], lo), hi).toFixed(1)}px, ${top[1].toFixed(1)}px)`;
        el.style.opacity = String(on);
      }
      if (withDims && on > 0) {
        const hub = at(s.wheelCenter(a, side));
        d += `M${hub[0].toFixed(1)} ${hub[1].toFixed(1)}L${top[0].toFixed(1)} ${top[1].toFixed(1)}M${(top[0] - 11).toFixed(1)} ${top[1].toFixed(1)}h22M${(hub[0] - 3).toFixed(1)} ${hub[1].toFixed(1)}a3 3 0 1 0 6 0a3 3 0 1 0 -6 0`;
      }
    }
    lines.current?.setAttribute("d", d);
    lines.current?.style.setProperty("opacity", String(clear));
  }, [win]);

  const loop = useCallback(() => {
    if (raf.current) return;
    pace.current.last = 0;
    const tick = (now: number) => {
      raf.current = 0;
      const s = stage.current;
      const w = win();
      if (!s || !w || !w.width) return;
      const p = pace.current;
      const moving = orbit.current.step(now);
      if (moving) {
        // Bildfolge messen und die Auflösung danach richten
        if (p.last) {
          p.mean += (Math.min(80, now - p.last) - p.mean) * 0.12;
          if (++p.n > 10) {
            if (p.mean > 24 && s.scale > 0.5) [s.scale, p.n] = [Math.max(0.5, s.scale * 0.82), 0];
            else if (p.mean < 13 && s.scale < 1) [s.scale, p.n] = [Math.min(1, s.scale * 1.12), 0];
          }
        }
        p.last = now;
        s.setView(orbit.current.view(w));
      } else p.last = 0;
      const more = s.frame(moving);
      if (s.visible) setShown(true);
      overlay();
      if (moving || more) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, [overlay, win]);

  useImperativeHandle(
    ref,
    () => ({
      picture: () =>
        new Promise((ok) => {
          const s = stage.current;
          const el = canvas.current;
          if (!s || !el) return ok(null);
          s.dirty = true;
          for (let i = 0; i < 12; i++) s.frame();
          el.toBlob((b) => ok(b), "image/jpeg", 0.93);
        }),
      look: (pose) => {
        orbit.current.go("auto", pose, performance.now(), calm() ? 0 : 1100);
        loop();
      },
    }),
    [loop],
  );

  // Zeichenfläche und Modell einmal anlegen
  useEffect(() => {
    let off = false;
    let r: THREE.WebGLRenderer;
    try {
      r = new THREE.WebGLRenderer({ canvas: canvas.current!, antialias: false, alpha: false, powerPreference: "high-performance" });
    } catch {
      onError();
      return;
    }
    r.setPixelRatio(1);
    gl.current = r;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    loadBody()
      .then((body) => {
        if (off) return;
        stage.current = new CarStage(r, body, LIGHT ? { steps: 6, shadow: 512, showAfter: 2, still: 2, samples: 0, detail: 0.3 } : { steps: coarse ? 72 : 96, shadow: coarse ? 1024 : 1536 });
        setReady(true);
      })
      .catch(() => !off && onError());
    return () => {
      off = true;
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      stage.current?.dispose();
      stage.current = null;
      r.dispose();
      gl.current = null;
    };
  }, [onError]);

  // Größe der Zeichenfläche und freie Fläche
  useEffect(() => {
    if (!ready) return;
    const fit = () => {
      const w = win();
      const s = stage.current;
      if (!w || !w.width || !s || !gl.current) return;
      const d = dpr();
      const [pw, ph] = [Math.round(w.width * d), Math.round(w.height * d)];
      if (pw !== s.width || ph !== s.height) {
        gl.current.setSize(pw, ph, false);
        s.setSize(pw, ph);
      }
      s.setView(orbit.current.view(w));
      loop();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, [ready, win, loop]);

  // Wandert das Blatt, gleitet der Wagen mit
  const seen = useRef(insets);
  useEffect(() => {
    if (!ready) return;
    const [from, to] = [seen.current, insets];
    seen.current = insets;
    if (from === to) return;
    const t0 = performance.now();
    let id = 0;
    const slide = (now: number) => {
      const k = calm() ? 1 : 1 - Math.pow(1 - Math.min(1, (now - t0) / 340), 3);
      const mix = (a: number, b: number) => a + (b - a) * k;
      latest.current.insets = { top: mix(from.top, to.top), right: mix(from.right, to.right), bottom: mix(from.bottom, to.bottom), left: mix(from.left, to.left) };
      const w = win();
      if (w && stage.current) stage.current.setView(orbit.current.view(w));
      loop();
      if (k < 1) id = requestAnimationFrame(slide);
    };
    id = requestAnimationFrame(slide);
    return () => cancelAnimationFrame(id);
  }, [insets, ready, win, loop]);

  // Stand übernehmen: Lage sofort, Räder und Licht nach dem Loslassen
  useEffect(() => {
    const s = stage.current;
    if (!ready || !state || !s) return;
    if (!s.visible) {
      s.setState(state);
      loop();
      return;
    }
    s.setState(state, true);
    loop();
    if (live) return;
    const t = window.setTimeout(() => {
      stage.current?.setState(state);
      loop();
    }, 90);
    return () => window.clearTimeout(t);
  }, [state, live, ready, loop]);

  // Anfahrt beim ersten Bild
  useEffect(() => {
    if (!shown || calm()) return;
    orbit.current.go("auto", START, performance.now(), 1700);
    loop();
  }, [shown, loop]);

  // Blick auf ein Rad und zurück
  const had = useRef<Focus>("auto");
  useEffect(() => {
    if (!ready || had.current === focus) return;
    had.current = focus;
    const o = orbit.current;
    const right = Math.sin((o.pose.az * Math.PI) / 180) <= 0;
    const ms = calm() ? 0 : 1000;
    if (focus === "auto") o.go("auto", { zoom: 1, el: 8, az: right ? START.az : -START.az }, performance.now(), ms);
    else {
      const az = focus === "front" ? -72 : -108;
      o.go(focus, { az: right ? az : -az, el: 5, zoom: 1 }, performance.now(), ms, focus === "front" ? 0 : -2725);
    }
    loop();
  }, [focus, ready, loop]);

  // Gesten
  const fingers = useRef(new Map<number, [number, number]>());
  const drag = useRef({ t: 0, way: 0, start: 0, gap: 0 });
  const down = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, [e.clientX, e.clientY]);
    const now = performance.now();
    if (fingers.current.size === 1) drag.current = { t: now, way: 0, start: now, gap: 0 };
    else drag.current.gap = 0;
    orbit.current.grab();
    loop();
  };
  const moveTo = (e: React.PointerEvent) => {
    const f = fingers.current;
    const old = f.get(e.pointerId);
    if (!old) return;
    const [dx, dy] = [e.clientX - old[0], e.clientY - old[1]];
    f.set(e.pointerId, [e.clientX, e.clientY]);
    const g = drag.current;
    g.way += Math.hypot(dx, dy);
    const now = performance.now();
    const w = box.current!.clientWidth;
    if (f.size >= 2) {
      const [a, b] = [...f.values()] as [[number, number], [number, number]];
      const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (g.gap) orbit.current.zoomBy(gap / g.gap);
      g.gap = gap;
      orbit.current.drag(dx / 2, dy / 2, 0, w);
    } else if (g.way > 5) orbit.current.drag(dx, dy, Math.max(1, now - g.t), w);
    g.t = now;
    loop();
  };
  const up = (e: React.PointerEvent) => {
    const f = fingers.current;
    if (!f.delete(e.pointerId)) return;
    drag.current.gap = 0;
    if (f.size) return;
    const now = performance.now();
    const g = drag.current;
    orbit.current.release(g.way > 5 ? now - g.t : 1e3);
    if (g.way < 8 && now - g.start < 400 && e.type === "pointerup") tap(e.clientX, e.clientY);
    loop();
  };
  const tap = (cx: number, cy: number) => {
    const s = stage.current;
    const b = box.current!.getBoundingClientRect();
    if (!s) return;
    const [x, y] = [cx - b.left, cy - b.top];
    const side: Side = Math.sin((orbit.current.pose.az * Math.PI) / 180) <= 0 ? "right" : "left";
    for (const a of AXLES) {
      const c = s.wheelCenter(a, side);
      const p = s.project(c);
      const g = s.project(c.clone().setZ(0));
      const r = Math.hypot((g[0] - p[0]) * b.width, (g[1] - p[1]) * b.height);
      if (Math.hypot(x - p[0] * b.width, y - p[1] * b.height) < r * 1.05) {
        onFocus(focus === a ? "auto" : a);
        return;
      }
    }
    if (focus !== "auto") onFocus("auto");
  };
  // React hört Radbewegungen nur passiv ab; hier muss die Seite stehen bleiben
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      orbit.current.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0014)));
      const w = win();
      if (w && stage.current) stage.current.setView(orbit.current.view(w));
      loop();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [win, loop]);
  const key = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
    const zoom = { "+": 1.2, "-": 1 / 1.2 }[e.key];
    if (!step && !zoom) return;
    e.preventDefault();
    if (step) {
      orbit.current.grab();
      orbit.current.drag(step[0]!, step[1]!, 60, 800);
      orbit.current.release();
    } else orbit.current.zoomBy(zoom!);
    const w = win();
    if (w) stage.current?.setView(orbit.current.view(w));
    loop();
  };

  return (
    <div ref={box} className={shown ? "stage is-3d is-shown" : "stage is-3d"} onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={up}>
      <canvas ref={canvas} tabIndex={0} onKeyDown={key} aria-label="Dein E46 in 3D mit den gewählten Rädern. Wischen oder Pfeiltasten drehen, Plus und Minus zoomen." role="img" />
      <svg className="stage-marks" width="100%" height="100%" aria-hidden="true">
        <path ref={lines} className="dim-line" />
      </svg>
      {shown &&
        tags.map((t) => (
          <div key={t.axle} className="tag" ref={(el) => void (marks.current[t.axle] = el)}>
            <span className="tag-in">
              {t.level && <i className={`dot dot-${t.level}`} />}
              <b>{t.text}</b>
              {t.sub && <small>{t.sub}</small>}
            </span>
          </div>
        ))}
    </div>
  );
});
