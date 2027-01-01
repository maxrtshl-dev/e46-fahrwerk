// Blick auf den Wagen: Drehen mit Schwung, Zoomen, weiche Fahrten zu festen Ansichten.
import type { OrbitView } from "./stage";

export type Look = "auto" | "front" | "rear";

export interface Pose {
  az: number;
  el: number;
  /** 1 = passt genau in die freie Fläche. */
  zoom: number;
}

/** Ausschnitt statt Wagen oder Rad: Mitte und Eckpunkte in der Welt. */
export interface Detail {
  center: [number, number, number];
  box: [number, number, number][];
}

/** Freie Fläche der Zeichenfläche in Bildschirmpunkten. */
export interface Window {
  width: number;
  height: number;
  insets: { top: number; right: number; bottom: number; left: number };
}

const EL_MIN = 0.5;
const EL_MAX = 68;
const ZOOM_MIN = 0.7;
const ZOOM_MAX = 7;
/** Halber Bildwinkel: ganzer Wagen und Rad über die freie Breite, Schnitt über die Bildhöhe. Der Schnitt soll kaum fluchten. */
const HALF = { car: 15.5, wheel: 11, detail: 12 } as const;
/** Mehr Bildwinkel über die Höhe verzerrt am Rand sichtbar. */
const HALF_MAX = 31;
const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Kürzester Weg von a nach b, Grad. */
export const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;
const blend = (a: Detail, b: Detail, k: number): Detail => {
  const mix = (p: [number, number, number], q: [number, number, number]) => p.map((v, i) => v + (q[i]! - v) * k) as [number, number, number];
  return { center: mix(a.center, b.center), box: b.box.map((q, i) => mix(a.box[i] ?? q, q)) };
};
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Umriss des Wagens in groben Ecken; daraus folgt, wie nah die Kamera heran darf. */
const CAR: [number, number, number][] = [];
for (const s of [-1, 1])
  for (const [x, y, z] of [
    [-3723, 640, 330], [-3723, 700, 960], [-3300, 850, 250], [-2725, 880, 610], [-2600, 560, 1300], [-1500, 600, 1375], [-700, 640, 1000], [0, 870, 620], [300, 830, 830], [765, 560, 400], [740, 640, 250], [-2725, 860, 0], [0, 860, 0], [640, 760, 700],
  ] as const)
    CAR.push([x, y * s, z]);

/** Eckpunkte eines Rads samt Radlauf. */
function wheelBox(x: number, side: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const dx of [-440, 440]) for (const y of [640, 880]) for (const z of [0, 730]) out.push([x + dx, side * y, z]);
  return out;
}

export class Orbit {
  pose: Pose;
  look: Look = "auto";
  private vAz = 0;
  private vEl = 0;
  private held = false;
  private last = 0;
  private trip: { from: Pose; to: Pose; blend: number; hold: number; detail: Detail | null; t0: number; ms: number; free?: boolean } | null = null;
  /** Ausschnitt, auf den der Blick gerade zeigt, und wie stark (0…1). */
  private detail: Detail | null = null;
  private hold = 0;
  private goal: Detail | null = null;
  /** 0 = Blick aufs ganze Auto, 1 = auf das Rad; läuft bei Fahrten weich mit. */
  private near = 0;
  private wheelX = 0;

  constructor(start: Pose) {
    this.pose = { ...start };
  }

  grab() {
    this.held = true;
    this.vAz = this.vEl = 0;
    // Fahrt läuft weiter, aber drehen darf ab jetzt der Finger
    if (this.trip) this.trip.free = true;
  }
  private finishTrip() {
    const t = this.trip;
    if (!t) return;
    this.near = this.look === "auto" ? 0 : 1;
    this.wheelX = this.tripX.to;
    this.hold = this.goal ? 1 : 0;
    this.detail = this.goal;
    this.trip = null;
  }

  /** Ziehen um dx, dy Bildschirmpunkte in dt ms. */
  drag(dx: number, dy: number, dt: number, width: number) {
    const k = 190 / Math.max(420, Math.min(width, 1100));
    const slow = Math.max(0.35, 1 / Math.sqrt(this.pose.zoom));
    const a = -dx * k * slow;
    const e = dy * k * 0.55 * slow;
    this.pose.az += a;
    this.pose.el = clamp(this.pose.el + e, EL_MIN, EL_MAX);
    if (dt > 0) {
      const w = Math.min(1, dt / 40);
      this.vAz += ((a / dt) * 1000 - this.vAz) * w;
      this.vEl += ((e / dt) * 1000 - this.vEl) * w;
    }
  }
  release(idle = 0) {
    this.held = false;
    // Wer vor dem Loslassen anhält, will keinen Schwung
    if (idle > 90) this.vAz = this.vEl = 0;
    this.vAz = clamp(this.vAz, -420, 420);
    this.vEl = clamp(this.vEl, -120, 120);
  }
  zoomBy(f: number) {
    if (this.trip) this.trip.free = true;
    this.pose.zoom = clamp(this.pose.zoom * f, this.goal ? 0.28 : ZOOM_MIN, ZOOM_MAX);
  }

  /** Weiche Fahrt zu einer Ansicht; detail: auf diesen Ausschnitt. */
  go(look: Look, to: Partial<Pose>, now: number, ms = 900, wheelX?: number, detail: Detail | null = null) {
    const from = { ...this.pose };
    const target = { ...from, ...to };
    target.az = from.az + turn(from.az, target.az);
    if (wheelX !== undefined && this.near < 0.01) this.wheelX = wheelX;
    this.trip = { from, to: target, blend: this.near, hold: this.hold, detail: this.hold > 0.01 ? this.detail : null, t0: now, ms };
    this.goal = detail;
    if (detail && !this.trip.detail) this.detail = detail;
    this.tripX = { from: this.wheelX, to: wheelX ?? this.wheelX };
    this.look = look;
    this.vAz = this.vEl = 0;
    if (ms <= 0) this.step(now + 1);
  }
  private tripX = { from: 0, to: 0 };

  /** Einen Schritt weiter; liefert true, solange sich die Ansicht bewegt. */
  step(now: number): boolean {
    const dt = this.last ? Math.min(60, now - this.last) : 16;
    this.last = now;
    const t = this.trip;
    if (t) {
      const q = t.ms <= 0 ? 1 : clamp((now - t.t0) / t.ms, 0, 1);
      const k = ease(q);
      if (!t.free) {
        this.pose.az = t.from.az + (t.to.az - t.from.az) * k;
        this.pose.el = t.from.el + (t.to.el - t.from.el) * k;
        this.pose.zoom = t.from.zoom * Math.pow(t.to.zoom / t.from.zoom, k);
      }
      const goal = this.look === "auto" ? 0 : 1;
      this.near = t.blend + (goal - t.blend) * k;
      this.wheelX = this.tripX.from + (this.tripX.to - this.tripX.from) * k;
      this.hold = t.hold + ((this.goal ? 1 : 0) - t.hold) * k;
      if (this.goal && t.detail) this.detail = blend(t.detail, this.goal, k);
      if (q >= 1) this.finishTrip();
      if (!t.free) return true;
    }
    if (this.held) return true;
    if (Math.abs(this.vAz) < 0.6 && Math.abs(this.vEl) < 0.6) {
      this.vAz = this.vEl = 0;
      return !!t;
    }
    this.pose.az += (this.vAz * dt) / 1000;
    this.pose.el = clamp(this.pose.el + (this.vEl * dt) / 1000, EL_MIN, EL_MAX);
    const f = Math.exp(-dt / 330);
    this.vAz *= f;
    this.vEl *= f;
    return true;
  }

  /** Ausschnitt nachführen, wenn sich Höhe, Rad oder Schnittstelle ändern; keine Fahrt. */
  follow(detail: Detail, dEl = 0) {
    if (!this.goal) return;
    this.goal = detail;
    if (!this.trip) this.detail = detail;
    if (this.trip) this.trip.to.el = clamp(this.trip.to.el + dEl, EL_MIN, EL_MAX);
    else this.pose.el = clamp(this.pose.el + dEl, EL_MIN, EL_MAX);
  }

  get moving() {
    return this.held || !!this.trip || this.vAz !== 0 || this.vEl !== 0;
  }

  /** Kamera zur Lage: Abstand so, dass der Umriss in die freie Fläche passt. */
  view(w: Window): OrbitView {
    const { az, el, zoom } = this.pose;
    const s = -Math.sin(rad(az)); // +1 = rechte Seite im Blick
    const face = Math.tanh(3.2 * s);
    const k = this.near;
    const wide = 1 - Math.min(1, Math.abs(s) * 2.2);
    const car: [number, number, number] = [-1440, 0, 560];
    const wheel: [number, number, number] = [this.wheelX, -760 * face * (1 - 0.0 * wide), 350];
    const h = this.detail ? this.hold : 0;
    const target = car.map((v, i) => {
      const t = v + (wheel[i]! - v) * k;
      return h ? t + (this.detail!.center[i]! - t) * h : t;
    }) as [number, number, number];
    const { insets: i } = w;
    const fw = Math.max(80, w.width - i.left - i.right);
    const fh = Math.max(80, w.height - i.top - i.bottom);
    // Brennweite in Bildpunkten
    const focal = (half: number) => Math.max(fw / 2 / Math.tan(rad(half)), w.height / 2 / Math.tan(rad(HALF_MAX)));
    const lens = Math.log(focal(HALF.car)) * (1 - k) + Math.log(focal(HALF.wheel)) * k;
    const F = Math.exp(lens + (Math.log(w.height / 2 / Math.tan(rad(HALF.detail))) - lens) * h);
    const fit = (pts: [number, number, number][], mw: number, mh: number) => {
      const [ca, sa, ce, se] = [Math.cos(rad(az)), Math.sin(rad(az)), Math.cos(rad(el)), Math.sin(rad(el))];
      let d = 0;
      for (const [x, y, z] of pts) {
        const [a, b, c] = [x - target[0], y - target[1], z - target[2]];
        const depth = a * ce * ca + b * ce * sa + c * se;
        const u = -a * sa + b * ca;
        const v = -a * se * ca - b * se * sa + c * ce;
        d = Math.max(d, depth + (Math.abs(u) * F) / (mw / 2), depth + (Math.abs(v) * F) / (mh / 2));
      }
      return d;
    };
    const whole = fit(CAR, fw * 0.95, fh * 0.9);
    // von vorn oder hinten beide Räder der Achse, von der Seite nur das nahe
    const one = fit(wheelBox(this.wheelX, Math.sign(s) || 1).map(([x, y, z]) => [x, -y, z]), fw * 0.98, fh * 0.98);
    const both = fit([...wheelBox(this.wheelX, 1), ...wheelBox(this.wheelX, -1)], fw * 0.96, fh * 0.96);
    const close = one + (both - one) * Math.pow(wide, 1.5);
    let log = Math.log(whole) + (Math.log(close) - Math.log(whole)) * k;
    if (h) log += (Math.log(fit(this.detail!.box, fw * 0.98, fh * 0.94)) - log) * h;
    const distance = Math.max(h > 0.5 ? 260 : 620, Math.exp(log) / zoom);
    return {
      az,
      el,
      distance,
      target,
      fov: (Math.atan(w.height / 2 / F) * 360) / Math.PI,
      shift: [(i.left + fw / 2) / w.width - 0.5, 0.5 - (i.top + fh / 2) / w.height],
    };
  }
}
