// Ergebnis in Klartext: Was passt, was nicht, was fehlt noch. Reine Funktionen, keine Anzeige.
import type { E46Data } from "../core/data";
import type { Ampel } from "../core/legal";
import { parseTireSize, tireDiameter } from "../core/tire";
import { modelById, norm, rimFit, speedoShift } from "../db/tires";
import type { AxleKey } from "./stageState";
import type { AxleFitment, Computed } from "./compute";
import type { Setup } from "./store";

export interface Finding {
  id: string;
  group: "hoehe" | "freigang" | "reifen" | "tacho";
  level: Ampel;
  /** Kurz, für Kopfzeile und Liste. */
  title: string;
  /** Wert rechts in der Zeile. */
  value: string;
  /** Ein bis zwei Sätze Erklärung. */
  detail: string;
  /** Wie weit daneben, in mm: Reihenfolge bei gleicher Ampel. */
  weight?: number;
}

const NAME: Record<AxleKey, string> = { front: "Vorn", rear: "Hinten" };
const mm = (v: number) => `${Math.round(v)} mm`.replace("-", "−");
const pct = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1).replace(".", ",")} %`;

/** Übliche Grenzen ohne Tachoangleichung: Umfang höchstens +1,5 % / −2,5 % zur Serie. */
export const CIRCUMFERENCE_MAX = 1.5;
export const CIRCUMFERENCE_MIN = -2.5;
/** Serienreifen des 328Ci laut Fahrzeugdaten (Bezug der Spurweite). */
export const REFERENCE_TIRE = "205/55 R16";

export function circumference(s: Setup, axle: AxleKey): number | null {
  const w = s.wheels[axle];
  const m = modelById(s.tireModel[axle], w.tire);
  if (m?.circumference) return m.circumference;
  const n = norm(w.tire);
  if (n) return n.circumference;
  try {
    return tireDiameter(parseTireSize(w.tire)) * Math.PI * 0.96;
  } catch {
    return null;
  }
}

function height(axle: AxleKey, value: number | null, min: number): Finding {
  const base = { id: `hoehe-${axle}`, group: "hoehe" as const };
  if (value === null) return { ...base, level: "unbekannt", title: `Höhe ${NAME[axle].toLowerCase()} fehlt`, value: "–", detail: "Radmitte bis Radlaufkante messen und eintragen." };
  const d = value - min;
  if (d < 0)
    return { ...base, level: "rot", weight: -d, title: `${NAME[axle]} ${mm(-d)} zu tief`, value: mm(value), detail: `Das Teilegutachten des Fahrwerks verlangt mindestens ${min} mm von der Radmitte bis zur Radlaufkante. So ist die Höhe nicht eintragbar.` };
  if (d < 3) return { ...base, level: "gelb", title: `${NAME[axle]} genau an der Grenze`, value: mm(value), detail: `Nur ${mm(d)} über dem Minimum von ${min} mm. Neue Federn setzen sich – danach noch einmal messen.` };
  return { ...base, level: "gruen", title: `Höhe ${NAME[axle].toLowerCase()} zulässig`, value: mm(value), detail: `${mm(d)} über dem Minimum von ${min} mm aus dem Teilegutachten.` };
}

const CLEAR: Record<string, { name: string; how: string }> = {
  oben: { name: "Radlauf oben", how: "" },
  aussen: { name: "Kotflügelkante", how: "Von der Radanlagefläche waagerecht bis zur Radlaufkante messen." },
  federbein: { name: "Federbein", how: "Bei abgenommenem Rad von der Radanlagefläche waagerecht bis zum Federbein messen." },
  teller: { name: "Federteller", how: "Bei abgenommenem Rad von der Radanlagefläche waagerecht bis zum Federteller messen." },
  innen: { name: "Dämpfer und Lenker", how: "Bei abgenommenem Rad von der Radanlagefläche bis zum nächsten Bauteil innen messen." },
};

function clearance(axle: AxleKey, f: AxleFitment): Finding[] {
  if (!f.cases.length) return f.missing ? [{ id: `frei-${axle}`, group: "freigang", level: "unbekannt", title: `Freigang ${NAME[axle].toLowerCase()}`, value: "–", detail: f.missing }] : [];
  // je Stelle der ungünstigste Lastfall
  const ids = f.cases[0]!.checks.map((c) => c.id);
  return ids.map((id) => {
    const all = f.cases.map((k) => ({ id, load: k.load.name, c: k.checks.find((x) => x.id === id)! }));
    const known = all.filter((x) => x.c.value !== null);
    const w = known.length ? known.reduce((a, b) => (b.c.value! < a.c.value! ? b : a)) : all[0]!;
    const v = w.c.value;
    const n = CLEAR[id] ?? { name: w.c.label, how: "" };
    const at = NAME[axle].toLowerCase();
    if (v === null) return { id: `${id}-${axle}`, group: "freigang", level: "unbekannt", title: `${n.name} ${at}`, value: "messen", detail: n.how } satisfies Finding;
    const load = w.load === "statisch" ? "im Stand" : w.load;
    const side = w.id === "aussen" ? w.c : f.cases.find((k) => k.load.name === w.load)!.checks.find((x) => x.id === "aussen");
    const open = side?.value == null;
    const tol = w.c.tolerance ?? 0;
    const rough = tol ? ` Die Lage der Kante ist aus deinen Fotos berechnet, auf rund ±${tol} mm genau. Miss nach, bevor du etwas kaufst.` : "";
    if (id === "oben" && v < 0)
      return {
        id: `${id}-${axle}`,
        group: "freigang",
        // Ohne das seitliche Maß ist offen, ob der Reifen innerhalb der Kante eintaucht oder streift
        level: open ? "gelb" : w.c.status,
        weight: open ? 0 : -v,
        title: `Reifen taucht ${at} ein`,
        value: mm(v),
        detail: open
          ? `Die Lauffläche steht ${load} über der Radlaufkante. Ob das passt, entscheidet der seitliche Platz: Solange die Reifenschulter innerhalb der Kante bleibt, taucht das Rad frei ein. Dafür fehlt noch das Maß der Kotflügelkante.`
          : side.value! + (side.tolerance ?? 0) < 0
            ? `Die Lauffläche steht ${load} über der Radlaufkante, und die Reifenschulter steht seitlich über. Das streift.`
            : `Die Lauffläche steht ${load} über der Radlaufkante. Seitlich bleiben ${side.tolerance ? "≈ " : ""}${mm(side.value!)}, damit taucht der Reifen hinter der Kante ein. Prüfe die Radhausschale.`,
      } satisfies Finding;
    if (id === "aussen") {
      const L = w.c.status;
      return {
        id: `${id}-${axle}`,
        group: "freigang",
        level: L,
        weight: L === "rot" ? -v : 0,
        title: L === "rot" ? (v < 0 ? `Reifen steht ${at} über die Kante` : `Reifen streift ${at} fast`) : L === "gelb" ? (tol ? `Reifen streift ${at} wahrscheinlich` : `${NAME[axle]} seitlich knapp`) : `${n.name} ${at}`,
        value: `${tol ? "≈ " : ""}${mm(v)}`,
        detail: `${load[0]!.toUpperCase()}${load.slice(1)}: seitlicher Abstand von der Reifenschulter zur Radlaufkante, gerechnet mit dem ungünstigsten Sturz.${rough}`,
      } satisfies Finding;
    }
    return { id: `${id}-${axle}`, group: "freigang", level: w.c.status, title: v < 0 ? `${n.name} ${at} streift` : `${n.name} ${at}`, value: mm(v), detail: `${load[0]!.toUpperCase()}${load.slice(1)}: ${w.c.note}.` } satisfies Finding;
  });
}

function tire(s: Setup, axle: AxleKey): Finding {
  const w = s.wheels[axle];
  const J = `${String(w.widthJ).replace(".", ",")}J`;
  const n = norm(w.tire);
  const range = n?.rims.length ? `${String(Math.min(...n.rims.map((r) => r[0]))).replace(".", ",")} bis ${String(Math.max(...n.rims.map((r) => r[0]))).replace(".", ",")}J` : "";
  const fit = rimFit(w.tire, w.widthJ);
  const base = { id: `reifen-${axle}`, group: "reifen" as const, value: J };
  const at = NAME[axle].toLowerCase();
  if (fit === "unbekannt") return { ...base, level: "unbekannt", title: `Reifen ${at} nicht in der Normtabelle`, detail: "Für diese Größe liegt keine Normangabe vor. Freigabe beim Hersteller erfragen." };
  if (fit === "ok") return { ...base, level: "gruen", title: `Reifen ${at} passt auf ${J}`, detail: `${w.tire} ist nach ETRTO auf ${range} zulässig.` };
  return {
    ...base,
    level: "rot",
    title: `Felge ${at} ${fit === "zu breit" ? "zu breit" : "zu schmal"} für ${w.tire}`,
    detail: `Nach ETRTO sind ${range} zulässig. ${fit === "zu breit" ? "So stark gezogen braucht es eine Freigabe des Reifenherstellers." : ""}`.trim(),
  };
}

function speedo(s: Setup): Finding[] {
  const ref = norm(REFERENCE_TIRE)!.circumference;
  // Antrieb und Tachosignal des E46 hängen an der Hinterachse
  const now = circumference(s, "rear");
  if (now === null) return [];
  const d = (now / ref - 1) * 100;
  const ok = d <= CIRCUMFERENCE_MAX && d >= CIRCUMFERENCE_MIN;
  const show = speedoShift(ref, now);
  return [
    {
      id: "tacho",
      group: "tacho",
      level: ok ? "gruen" : "gelb",
      title: ok ? "Tacho bleibt im Rahmen" : "Tacho muss angeglichen werden",
      value: pct(d),
      detail: `Abrollumfang hinten ${Math.round(now)} mm gegen ${Math.round(ref)} mm beim Serienreifen ${REFERENCE_TIRE}. Der Tacho zeigt damit ${pct(Math.abs(show)).replace("+", "")} ${show >= 0 ? "mehr" : "weniger"} an als ab Werk. Üblich ohne Angleichung: ${pct(CIRCUMFERENCE_MIN)} bis ${pct(CIRCUMFERENCE_MAX)}.`,
    },
  ];
}

export function findings(d: E46Data, s: Setup, c: Computed): Finding[] {
  return [
    height("front", s.heightFront, d.limits.minHeightFront.value ?? 0),
    height("rear", s.heightRear, d.limits.minHeightRear.value ?? 0),
    ...clearance("front", c.fitFront),
    ...clearance("rear", c.fitRear),
    tire(s, "front"),
    tire(s, "rear"),
    ...speedo(s),
  ];
}

const RANK: Record<Ampel, number> = { rot: 0, gelb: 1, unbekannt: 2, gruen: 3 };

/** Kopfzeile: das schwerste Ergebnis, dahinter wie viele weitere es gibt. */
export function headline(list: Finding[]): { level: Ampel; title: string; more: number } {
  const sorted = [...list].sort((a, b) => RANK[a.level] - RANK[b.level] || (b.weight ?? 0) - (a.weight ?? 0));
  const first = sorted[0];
  if (!first) return { level: "unbekannt", title: "Keine Daten", more: 0 };
  if (first.level === "gruen") return { level: "gruen", title: "Alles passt", more: 0 };
  if (first.level === "unbekannt") {
    const n = list.filter((f) => f.level === "unbekannt").length;
    return { level: "gelb", title: n === 1 ? "Passt, ein Maß ist offen" : `Passt, ${n} Maße sind offen`, more: 0 };
  }
  return { level: first.level, title: first.title, more: list.filter((f) => f.level === "rot" || f.level === "gelb").length - 1 };
}
