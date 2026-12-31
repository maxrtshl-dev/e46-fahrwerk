// Ergebnis in Klartext: Was passt, was nicht, was fehlt noch. Reine Funktionen, keine Anzeige.
import type { E46Data } from "../core/data";
import type { Ampel } from "../core/legal";
import { whereOnArch } from "../core/arch";
import { ampelRange } from "../core/fitment";
import { BUMP_USUAL } from "../core/thresholds";
import { parseTireSize, tireDiameter } from "../core/tire";
import { modelById, norm, rimFit, speedoShift } from "../db/tires";
import { archCheck } from "./arch";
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
  /** Zu sehen im Schnitt durch das Radhaus: Achse und Stelle am Radlauf (Grad). */
  cut?: { axle: AxleKey; deg: number };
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

/**
 * Platz zum Kotflügel aus der Rechnung rund um den Radlauf: Luft im Stand, Federweg bis zum Kontakt, Radabdeckung.
 * Die Kante ist meist geschätzt; Rot und Grün gibt es nur, wenn sie im ganzen Bereich gelten.
 */
function arch(d: E46Data, s: Setup, c: Computed, axle: AxleKey): Finding[] | null {
  const r = archCheck(d, s, c, axle);
  if (!r) return null;
  const at = NAME[axle].toLowerCase();
  const { tolerance: tol } = r;
  const about = tol || r.flangeGuess ? "≈ " : "";
  const still = !s.bump && !s.roll;
  const gap = r.gap.gap;
  const cause = [tol ? `Die Kante ist aus deinen Fotos berechnet, auf rund ±${tol} mm genau` : "", r.flangeGuess ? `die umgelegte Kante mit ${Math.round(r.pose.flange)} mm angenommen` : ""].filter(Boolean);
  const level = ampelRange(gap - tol, gap + tol);
  const rough = cause.length ? ` ${cause.join(", ").replace(/^d/, "D")}.${level === "gruen" ? "" : " Miss nach, bevor du etwas kaufst."}` : "";
  const where = whereOnArch(r.gap.angle);
  const out: Finding[] = [
    {
      id: `kotfluegel-${axle}`,
      group: "freigang",
      level,
      weight: level === "rot" ? Math.max(0, -gap) : 0,
      title: gap < 0 ? `Reifen streift ${at}${level === "rot" ? (still ? " im Stand" : "") : " wahrscheinlich"}` : level === "gruen" ? `Luft zum Kotflügel ${at}` : `${NAME[axle]} nur wenig Luft zum Kotflügel`,
      value: gap < 0 ? "streift" : `${about}${mm(gap)}`,
      detail: `${still ? "Im Stand" : "In dieser Lage"} liegt die engste Stelle ${where}${gap < 0 ? `: Dort fehlen ${about}${mm(-gap)}` : ""}.${rough}`,
      cut: { axle, deg: r.gap.angle },
    },
  ];

  const own = axle === "front" ? d.fitment.bumpTravelFront.value : d.fitment.bumpTravelRear.value;
  const need = own ?? BUMP_USUAL;
  const { travel, max, at: hit } = r.contact;
  const [low, high] = r.contactRange.map((v) => v ?? max) as [number, number];
  const free = travel === null || travel >= need;
  const range = Math.round(high) - Math.round(low) >= 4 ? ` Je nach wahrer Lage der Kante sind es ${Math.round(low)} bis ${r.contactRange[1] === null ? `über ${max}` : Math.round(high)} mm.` : "";
  out.push({
    id: `einfedern-${axle}`,
    group: "freigang",
    // ob es am Ende reicht, hängt an der wahren Lage der Kante: dann bleibt es offen
    level: low >= need ? "gruen" : free ? "unbekannt" : own !== null && high < own ? "rot" : "gelb",
    weight: Math.max(0, need - (travel ?? max)) / 100,
    title: low >= need ? `Federweg ${at} frei` : free ? `Federweg ${at} vermutlich frei` : `${NAME[axle]} streift es beim Einfedern`,
    value: travel === null ? `über ${max} mm` : `${about}${mm(travel)}`,
    detail:
      (travel === null
        ? `Auch ${max} mm eingefedert bleibt der Reifen frei.`
        : travel < 1
          ? "Schon im Stand fehlt der Platz, um einzufedern."
          : `Federt das Rad ab dem Stand ${about}${mm(travel)} ein, berührt der Reifen den Kotflügel ${whereOnArch(hit.angle)}.${range}`) +
      (own !== null ? ` Bis zum Anschlagpuffer hast du ${own} mm gemessen.` : ` Auf schlechter Straße federt ein Rad bis etwa ${BUMP_USUAL} mm ein. Wie weit deins kommt, zeigt ein Kabelbinder am Dämpferrohr.`),
    cut: { axle, deg: hit.angle },
  });

  const beyond = r.beyondStock;
  const law = "Räder brauchen eine ausreichende Abdeckung (§ 36a StVZO). Gutachten verlangen sie von 30° vor bis 50° hinter der Radmitte über die volle Reifenbreite.";
  if (!tol) {
    const m = r.cover.margin;
    out.push({
      id: `abdeckung-${axle}`,
      group: "freigang",
      level: m >= 0 ? "gruen" : "rot",
      weight: Math.max(0, -m),
      title: m >= 0 ? `Radabdeckung ${at} reicht` : `Reifen steht ${at} über`,
      value: mm(Math.abs(m)),
      detail: `${law} ${m >= 0 ? `Der Reifen bleibt ${mm(m)} hinter der Kante.` : `Der Reifen steht ${mm(-m)} über die Kante hinaus.`}`,
      cut: { axle, deg: r.cover.angle },
    });
  } else {
    const more = beyond > 0.5;
    out.push({
      id: `abdeckung-${axle}`,
      group: "freigang",
      level: more ? "gelb" : "gruen",
      weight: more ? beyond / 100 : 0,
      title: more ? `Radabdeckung ${at} prüfen` : `Radabdeckung ${at} wie ab Werk`,
      value: Math.abs(beyond) < 0.5 ? "gleich" : `${mm(Math.abs(beyond))} ${more ? "weiter außen" : "besser"}`,
      detail: `${law} Verglichen mit den Rädern ab Werk auf Serienhöhe steht der Reifen ${Math.abs(beyond) < 0.5 ? "gleich weit außen" : `${mm(Math.abs(beyond))} weiter ${more ? "außen. Ob die Reserve reicht, zeigt nur Nachmessen" : "innen"}`}.`,
      cut: { axle, deg: r.cover.angle },
    });
  }
  return out;
}

function clearance(axle: AxleKey, f: AxleFitment, around: Finding[] | null): Finding[] {
  if (!f.cases.length) return f.missing ? [{ id: `frei-${axle}`, group: "freigang", level: "unbekannt", title: `Freigang ${NAME[axle].toLowerCase()}`, value: "–", detail: f.missing }] : [];
  // je Stelle der ungünstigste Lastfall
  // „oben“ und „aussen“ sind in der Rechnung rund um den Radlauf enthalten
  const ids = f.cases[0]!.checks.map((c) => c.id).filter((id) => !around || (id !== "oben" && id !== "aussen"));
  const rest = ids.map((id) => {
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
  return [...(around ?? []), ...rest];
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
    ...clearance("front", c.fitFront, arch(d, s, c, "front")),
    ...clearance("rear", c.fitRear, arch(d, s, c, "rear")),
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
