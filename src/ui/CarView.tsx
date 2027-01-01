// Drehbare Bühne: Wagen in 3D. Wischen dreht, zwei Finger zoomen, Tipp aufs Rad holt es heran.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import { loadBody, type Axle } from "../stage/car/body";
import { Orbit, type Pose, type Window } from "../stage/car/orbit";
import { PLACES, type PlaceId } from "../stage/car/place";
import { findScenery } from "../stage/car/scenery";
import { findCap } from "../stage/pack";
import { loadPhotoTexture } from "../stage/photoStage";
import { AXLES, CarStage, type CarStageState, type CutSpec, type Side } from "../stage/car/stage";
import type { Measure } from "./measures";
import { compose } from "./picture";
import type { Focus, Insets, StageHandle, Tag } from "./Stage";

/** ?leicht: weniger Lichtproben, für sehr schwache Geräte und automatische Tests. */
const LIGHT = new URLSearchParams(window.location.search).has("leicht");
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const coarse = () => window.matchMedia("(pointer: coarse)").matches;
/** Bildpunkte je Bildschirmpunkt: so fein, wie das Gerät zeigt, begrenzt durch die Bildpunkte im Ganzen. */
const density = (w: number, h: number, budget: number) => Math.min(3, Math.max(1, window.devicePixelRatio || 1), Math.max(1, Math.sqrt(budget / Math.max(1, w * h))));
/** So viele Bildpunkte rechnet die Bühne im Stand höchstens, und mit so vielen beginnt sie in Bewegung. */
const BUDGET = { phone: 3.9e6, large: 6.2e6, tight: 1.9e6, moving: { coarse: 1.1e6, fine: 2.2e6 } } as const;
/** In Bewegung nie gröber als so viele Bildpunkte je Bildschirmpunkt. */
const COARSEST = 1.1;

const START: Pose = { az: -40, el: 5, zoom: 1 };
/** Feste Ansichten für das Menü. */
export const POSES: { id: string; label: string; pose: Pose }[] = [
  { id: "schraeg", label: "Schräg von vorn", pose: START },
  { id: "seite", label: "Von der Seite", pose: { az: -90, el: 4, zoom: 1 } },
  { id: "front", label: "Von vorn", pose: { az: 0, el: 5, zoom: 1 } },
  { id: "heck", label: "Schräg von hinten", pose: { az: -146, el: 6, zoom: 1 } },
];

export interface CarViewHandle extends StageHandle {
  look: (pose: Pose) => void;
  /** Seite des Wagens, die gerade zur Kamera zeigt. */
  side: () => Side;
}
/** Bild zum Weitergeben: Querformat, Rand um den Wagen; unten ist Platz für die Bildzeile. */
const PRINT = { width: 1200, height: 750, insets: { top: 34, right: 34, bottom: 96, left: 34 } };
/** Abstand der Achsen im Modell: so weit wandert die Schnittebene beim Wechsel. */
const BASE = 2725;

interface Props {
  place: PlaceId;
  state: CarStageState | null;
  live: boolean;
  focus: Focus;
  insets: Insets;
  tags: Tag[];
  dims: boolean;
  /** Schnitt durch Wagen und Rad mit den Maßen dazu. */
  cut: CutSpec | null;
  measures: Measure[];
  onFocus: (f: Focus) => void;
  onError: () => void;
}

export const CarView = forwardRef<CarViewHandle, Props>(function CarView({ place, state, live, focus, insets, tags, dims, cut, measures, onFocus, onError }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lines = useRef<SVGPathElement>(null);
  const marks = useRef<Partial<Record<Axle, HTMLDivElement | null>>>({});
  const stage = useRef<CarStage | null>(null);
  const gl = useRef<THREE.WebGLRenderer | null>(null);
  const orbit = useRef(new Orbit(calm() ? START : { az: -78, el: 5, zoom: 0.9 }));
  const raf = useRef(0);
  /** Bildfolge beim Drehen: Mittel in ms, Bilder seit der letzten Änderung, feinste Stufe, die zuletzt flüssig lief. */
  const pace = useRef({ last: 0, mean: 16, n: 0, most: 1 });
  const budget = useRef<number>(BUDGET.large);
  const refit = useRef<() => void>(() => {});
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState(false);
  const latest = useRef({ insets, focus, dims, state, measures });
  // Ein gespeicherter Ort, den es nicht mehr gibt, soll nichts kaputt machen
  const site: PlaceId = place in PLACES ? place : "draussen";
  const first = useRef(site);
  latest.current = { insets: latest.current.insets, focus, dims, state, measures };
  /** Gezeigter Schnitt, Ziel der laufenden Fahrt und wie weit er aufgefahren ist (0…1). */
  const opened = useRef<{ cut: CutSpec | null; goal: CutSpec | null; k: number; raf: number }>({ cut: null, goal: null, k: 0, raf: 0 });
  const drawing = useRef<SVGGElement>(null);
  const labels = useRef(new Map<string, HTMLDivElement>());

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

    // Maße im Schnitt
    const c = opened.current.cut;
    const g = drawing.current;
    if (!g) return;
    const face = c ? s.facing(orbit.current.pose.az, orbit.current.pose.el) : 0;
    const seen = c ? Math.min(1, Math.max(0, (opened.current.k - 0.86) / 0.14)) * Math.min(1, Math.max(0, (face - 0.3) / 0.2)) : 0;
    g.style.opacity = String(seen);
    for (const el of labels.current.values()) el.style.opacity = String(seen);
    if (!c || !seen) return;
    const px = (v: readonly [number, number, number]): [number, number] => {
      const q = s.project(s.fromHub(c.axle, c.side, v));
      return [q[0] * w.width, q[1] * w.height];
    };
    const [o0, o1] = [px([0, 0, 300]), px([0, 100, 300])];
    const per100 = Math.hypot(o1[0] - o0[0], o1[1] - o0[1]);
    const outward = Math.max(-1, Math.min(1, ((o1[0] - o0[0]) / Math.max(20, per100)) * 1.6));
    // Beschriftungen rücken mit dem Maßstab ab: klein gezoomt nah am Reifen, groß weiter weg
    const away = Math.min(1.5, Math.max(0.8, 0.45 + per100 / 260));
    const path: Record<string, string> = { vorher: "", hilfe: "", mass: "", abstand: "", faden: "" };
    const f1 = (v: number) => v.toFixed(1);
    for (const m of latest.current.measures) {
      const p = m.points.map(px);
      const [a, b] = [p[0]!, p[p.length - 1]!];
      path[m.kind] += p.map((q, k) => `${k ? "L" : "M"}${f1(q[0])} ${f1(q[1])}`).join("");
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (m.kind === "mass") {
        // Querstriche an beiden Enden
        const [nx, ny] = [(-(b[1] - a[1]) / l) * 5, ((b[0] - a[0]) / l) * 5];
        for (const q of [a, b]) path.mass += `M${f1(q[0] - nx)} ${f1(q[1] - ny)}L${f1(q[0] + nx)} ${f1(q[1] + ny)}`;
      }
      if (m.kind === "abstand") {
        const r = Math.min(2.8, Math.max(1.5, l * 0.14));
        for (const q of [a, b]) path.abstand += `M${f1(q[0] - r)} ${f1(q[1])}a${f1(r)} ${f1(r)} 0 1 0 ${f1(2 * r)} 0a${f1(r)} ${f1(r)} 0 1 0 ${f1(-2 * r)} 0`;
      }
      const el = labels.current.get(m.id);
      if (!el || !m.at) continue;
      const mid = m.end ? b : ([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const);
      const inner = el.firstElementChild as HTMLElement;
      const [hw, hh] = [inner.offsetWidth / 2, inner.offsetHeight / 2];
      const x = Math.min(Math.max(mid[0] + m.at[0] * outward * away, i.left + 10 + hw), w.width - i.right - 10 - hw);
      const y = Math.min(Math.max(mid[1] - m.at[1] * away, i.top + 8 + hh), w.height - i.bottom - 10 - hh);
      el.style.transform = `translate(${f1(x)}px, ${f1(y)}px)`;
      // Faden vom Maß zur Beschriftung
      const [dx, dy] = [mid[0] - x, mid[1] - y];
      const t = Math.min(1, Math.min(hw / Math.max(1e-3, Math.abs(dx)), hh / Math.max(1e-3, Math.abs(dy))));
      if (t < 1) path.faden += `M${f1(x + dx * t)} ${f1(y + dy * t)}L${f1(mid[0])} ${f1(mid[1])}`;
    }
    for (const el of Array.from(g.children)) el.setAttribute("d", path[(el as SVGPathElement).dataset.kind!] ?? "");
  }, [win]);

  const loop = useCallback(() => {
    if (raf.current) return;
    pace.current.last = 0;
    // Jede neue Bewegung darf es wieder etwas feiner versuchen
    pace.current.most = Math.min(1, pace.current.most * 1.04);
    const tick = (now: number) => {
      raf.current = 0;
      const s = stage.current;
      const w = win();
      if (!s || !w || !w.width) return;
      const p = pace.current;
      const moving = orbit.current.step(now);
      if (moving) {
        // Bildfolge messen und die Auflösung danach richten, in beide Richtungen
        if (p.last && !s.lighting) {
          p.mean += (Math.min(90, now - p.last) - p.mean) * 0.12;
          const low = Math.min(1, COARSEST / s.pixel);
          if (++p.n > 14) {
            if (p.mean > 23) {
              if (s.scale > low) {
                p.most = s.scale * 0.95;
                s.scale = Math.max(low, s.scale * Math.max(0.78, Math.sqrt(17 / p.mean)));
                [p.n, p.mean] = [0, 17];
              } else if (p.mean > 36 && budget.current > BUDGET.tight) {
                // Selbst grob zu langsam: auch das fertige Bild wird kleiner
                budget.current = BUDGET.tight;
                [p.n, p.mean] = [0, 17];
                refit.current();
              }
            } else if (p.mean < 18.6 && s.scale < Math.min(1, p.most)) {
              s.scale = Math.min(1, p.most, s.scale * 1.08);
              p.n = 0;
            }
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
      picture: async (caption) => {
        const [s, el, r, w] = [stage.current, canvas.current, gl.current, win()];
        if (!s?.visible || !el || !r || !w) return null;
        // Mit Schnitt zählt der Blick, wie er ist, samt Maßen; sonst neu gerahmt im Querformat
        const open = !!opened.current.cut;
        const view: Window = open ? w : PRINT;
        const { insets: i } = w;
        const crop = open ? { x: i.left, y: i.top * 0.5, width: w.width - i.left - i.right, height: w.height - i.top * 0.5 - i.bottom } : { x: 0, y: 0, width: PRINT.width, height: PRINT.height };
        // Nicht größer, als das Gerät ohnehin stemmt
        const most = coarse() ? 2.2e6 : 4e6;
        const k = Math.min(Math.max(density(1, 1, 9), (open ? 1500 : 2400) / crop.width), Math.sqrt(most / (view.width * view.height)));
        const was = [s.width, s.height, s.pixel] as const;
        const size = (pw: number, ph: number, pixel: number, v: Window) => {
          r.setSize(pw, ph, false);
          s.setSize(pw, ph);
          s.pixel = pixel;
          s.setView(orbit.current.view(v));
        };
        // Alles in einem Zug: auf dem Bildschirm ist davon nichts zu sehen
        size(Math.round(view.width * k), Math.round(view.height * k), k, view);
        for (let n = 0; n < 60 && s.frame(); n++);
        const shot = compose(el, view, crop, caption ?? null, open ? box.current : null);
        size(...was, w);
        s.frame();
        loop();
        return shot;
      },
      look: (pose) => {
        orbit.current.go("auto", pose, performance.now(), calm() ? 0 : 1100);
        loop();
      },
      side: () => (Math.sin((orbit.current.pose.az * Math.PI) / 180) <= 0 ? "right" : "left"),
    }),
    [loop, win],
  );

  // Handys geben den Grafikspeicher im Hintergrund frei: dann baut sich die Bühne neu auf
  const [build, setBuild] = useState(0);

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
    const phone = coarse();
    const small = Math.min(window.innerWidth, window.innerHeight) < 600;
    budget.current = build > 0 || LIGHT ? BUDGET.tight : phone && small ? BUDGET.phone : BUDGET.large;
    // Das große Rundumbild braucht rund 80 MB Grafikspeicher; ging der schon einmal verloren, reicht das kleine
    const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
    const wide = !LIGHT && build === 0 && memory >= 4 && r.capabilities.maxTextureSize >= 8192;
    const cap = findCap().then((url) => (url ? loadPhotoTexture(url) : null)).catch(() => null);
    Promise.all([loadBody(), findScenery(wide), cap])
      .then(([body, scenery, badge]) => {
        if (off) return;
        stage.current = new CarStage(r, body, { place: first.current, scenery, ...(LIGHT ? { steps: 6, shadow: 512, showAfter: 2, still: 4, detail: 0.3, mirror: 0.2 } : { steps: phone ? 72 : 96, shadow: phone ? 1024 : 1536 }) });
        if (badge) stage.current.setCap(badge);
        setReady(true);
      })
      .catch(() => !off && onError());
    const el = r.domElement;
    const lost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      stage.current = null;
      setReady(false);
      setShown(false);
    };
    const back = () => setBuild((n) => n + 1);
    el.addEventListener("webglcontextlost", lost);
    el.addEventListener("webglcontextrestored", back);
    return () => {
      off = true;
      el.removeEventListener("webglcontextlost", lost);
      el.removeEventListener("webglcontextrestored", back);
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      stage.current?.dispose();
      stage.current = null;
      r.dispose();
      gl.current = null;
    };
  }, [onError, build]);

  // Anderer Ort: neues Licht, neuer Hintergrund
  useEffect(() => {
    first.current = site;
    if (!ready) return;
    stage.current?.setPlace(site);
    loop();
  }, [ready, site, loop]);

  // Größe der Zeichenfläche und freie Fläche
  useEffect(() => {
    if (!ready) return;
    const fit = () => {
      const w = win();
      const s = stage.current;
      if (!w || !w.width || !s || !gl.current) return;
      const d = density(w.width, w.height, budget.current);
      const [pw, ph] = [Math.round(w.width * d), Math.round(w.height * d)];
      if (pw !== s.width || ph !== s.height) {
        gl.current.setSize(pw, ph, false);
        s.setSize(pw, ph);
        s.pixel = d;
        s.scale = Math.min(1, Math.max(COARSEST / d, Math.sqrt((coarse() ? BUDGET.moving.coarse : BUDGET.moving.fine) / (pw * ph))));
        pace.current.most = 1;
      }
      s.setView(orbit.current.view(w));
      loop();
    };
    refit.current = fit;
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
    const open = opened.current.cut;
    const w = win();
    if (open && w) {
      orbit.current.follow(s.cutView(open).detail);
      s.setView(orbit.current.view(w));
    }
    loop();
    if (live) return;
    const t = window.setTimeout(() => {
      stage.current?.setState(state);
      loop();
    }, 90);
    return () => window.clearTimeout(t);
  }, [state, live, ready, loop, win]);

  // Anfahrt beim ersten Bild
  useEffect(() => {
    if (!shown || calm() || opened.current.cut) return;
    orbit.current.go("auto", START, performance.now(), 1700);
    loop();
  }, [shown, loop]);

  // Blick auf ein Rad und zurück
  const had = useRef<Focus>("auto");
  const seek = useCallback((f: Focus) => {
    const o = orbit.current;
    const right = Math.sin((o.pose.az * Math.PI) / 180) <= 0;
    const ms = calm() ? 0 : 1000;
    if (f === "auto") o.go("auto", { zoom: 1, el: 8, az: right ? START.az : -START.az }, performance.now(), ms);
    else {
      const az = f === "front" ? -72 : -108;
      o.go(f, { az: right ? az : -az, el: 5, zoom: 1 }, performance.now(), ms, f === "front" ? 0 : -BASE);
    }
  }, []);
  useEffect(() => {
    if (!ready || had.current === focus) return;
    had.current = focus;
    if (opened.current.cut) return;
    seek(focus);
    loop();
  }, [focus, ready, loop, seek]);

  // Schnitt: öffnen, um den Radlauf führen, Achse wechseln, schließen
  useEffect(() => {
    const s = stage.current;
    const o = opened.current;
    const was = o.goal;
    if (!ready || !shown || !s || (!was && !cut)) return;
    o.goal = cut;
    if (cut && was && cut.axle === was.axle && cut.side === was.side) {
      if (o.raf) return void (o.cut = cut);
      const d = s.cutView(cut).el - s.cutView(was).el;
      o.cut = cut;
      s.setCut(cut, 0, live ? s.lightCut : cut);
      orbit.current.follow(s.cutView(cut).detail, d);
      const w = win();
      if (w) s.setView(orbit.current.view(w));
      loop();
      return;
    }
    cancelAnimationFrame(o.raf);
    const plane = (cut ?? o.cut)!;
    // Weg der Ebene: von der Fahrzeugfront herein, beim Achswechsel durch den Innenraum
    const far = cut && was && cut.axle !== was.axle ? (cut.axle === "rear" ? 1 : -1) * BASE * Math.sin((cut.angle * Math.PI) / 180) : s.cutReach(plane);
    o.cut = plane;
    if (cut) {
      const v = s.cutView(cut);
      orbit.current.go(cut.axle, { az: v.az, el: v.el, zoom: 1 }, performance.now(), calm() ? 0 : 1250, cut.axle === "front" ? 0 : -BASE, v.detail);
    } else seek(latest.current.focus);
    const t0 = performance.now();
    const ms = calm() ? 1 : cut ? 1150 : 700;
    const run = (now: number) => {
      const q = Math.min(1, Math.max(0, (now - t0) / ms));
      const k = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
      o.k = cut ? q : 1 - q;
      o.raf = q < 1 ? requestAnimationFrame(run) : 0;
      if (cut) s.setCut(o.cut, far * (1 - k), o.cut);
      else if (q < 1) s.setCut(plane, far * k, null);
      else {
        s.setCut(null);
        o.cut = null;
      }
      loop();
    };
    o.raf = requestAnimationFrame(run);
  }, [cut, live, ready, shown, loop, seek, win]);
  useEffect(() => () => cancelAnimationFrame(opened.current.raf), []);
  // Maße nachziehen, wenn sie sich ohne neues Bild ändern
  useEffect(() => overlay(), [measures, overlay]);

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
    if (opened.current.cut) return;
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
        <g ref={drawing} style={{ opacity: 0 }}>
          <path data-kind="vorher" className="m-before" />
          <path data-kind="hilfe" className="m-guide" />
          <path data-kind="faden" className="m-thread" />
          <path data-kind="mass" className="m-size" />
          <path data-kind="abstand" className={`m-gap is-${measures.find((m) => m.kind === "abstand")?.level ?? "unbekannt"}`} />
        </g>
      </svg>
      {shown &&
        cut &&
        measures.map(
          (m) =>
            m.text && (
              <div key={m.id} className="tag is-measure" style={{ opacity: 0 }} ref={(el) => void (el ? labels.current.set(m.id, el) : labels.current.delete(m.id))}>
                <span className="tag-in">
                  <b>
                    {m.level && <i className={`dot dot-${m.level}`} />}
                    {m.text}
                  </b>
                  {m.sub && <small>{m.sub}</small>}
                </span>
              </div>
            ),
        )}
      {shown &&
        !cut &&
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
