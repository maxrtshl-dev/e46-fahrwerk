// Fotopaket: Kulisse, freigestellte Karosserie und Kameradaten. Liegt nicht im öffentlichen
// Repo – entweder neben der App (foto/<id>/…) oder einmal geladen im Browser gespeichert.
import type { Axle, PhotoInfo, PhotoReference } from "./photoStage";

export interface PhotoPack {
  info: PhotoInfo;
  reference: PhotoReference;
  plateUrl: string;
  bodyUrl: string;
  capUrl: string | null;
}

/** Inhalt einer Paketdatei (.json): Bilder als Data-URL. */
export interface PackFile {
  format: "e46-foto";
  photos: { info: PhotoInfo & { reference: PhotoReference }; plate: string; body: string; cap?: string; thumb?: string; best?: Axle[] }[];
  /** Umgebung für die drehbare Bühne. */
  around?: AroundFile;
}

/** Bilder der Umgebung: Rundumbild je Breite, Straßenrand und Asphalt von oben. */
export interface AroundFile {
  pano: Record<string, string>;
  strip: string;
  asphalt: string;
  light?: LightGain;
}

/**
 * Wirkliche Helligkeit je Himmelsrichtung im Verhältnis zum Rundumbild, am Lack des Wagens gemessen.
 * Zeilen bei den Höhen `el` (Grad), je 16 Spalten ab Azimut −180° (+90° = rechts vom Wagen), je Feld r, g, b.
 */
export interface LightGain {
  el: number[];
  rgb: number[];
}

/** Eintrag für die Auswahl der Ansicht. */
export interface PhotoEntry {
  id: string;
  title: string;
  thumbUrl: string;
  /** Nahaufnahme dieses Rads: zeigt nicht das ganze Auto. */
  near?: Axle;
  /** Achsen, deren Rad auf diesem Foto am größten zu sehen ist. */
  best?: Axle[];
}

/** Foto zur Blickrichtung: das gewählte, beim Blick auf ein Rad das mit der besten Sicht darauf. */
export function photoFor(list: PhotoEntry[], chosen: string, focus: Axle | "auto"): PhotoEntry | undefined {
  const own = list.find((p) => p.id === chosen) ?? list[0];
  if (focus === "auto") return own;
  return list.find((p) => p.best?.includes(focus)) ?? (own?.near && own.near !== focus ? list.find((p) => !p.near) : own);
}

const DB = "e46-foto";
const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("pakete");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

async function stored(): Promise<PackFile | null> {
  try {
    const db = await open();
    return await new Promise((ok, no) => {
      const q = db.transaction("pakete").objectStore("pakete").get("eigenes");
      q.onsuccess = () => ok((q.result as PackFile | undefined) ?? null);
      q.onerror = () => no(q.error);
    });
  } catch {
    return null; // Speicher gesperrt (z. B. eingebettete Ansicht)
  }
}

export async function savePack(f: PackFile): Promise<void> {
  const db = await open();
  await new Promise<void>((ok, no) => {
    const t = db.transaction("pakete", "readwrite");
    t.objectStore("pakete").put(f, "eigenes");
    t.oncomplete = () => ok();
    t.onerror = () => no(t.error);
  });
}

export function parsePack(text: string): PackFile {
  const f = JSON.parse(text) as PackFile;
  if (f?.format !== "e46-foto" || !Array.isArray(f.photos) || !f.photos.length) throw new Error("Das ist kein Fotopaket der Fahrwerk-App.");
  return f;
}

const cache = new Map<string, Promise<PhotoPack | null>>();

/** Foto laden; null, wenn es keines gibt. */
export function loadPack(id: string): Promise<PhotoPack | null> {
  let p = cache.get(id);
  if (!p) {
    p = (async () => {
      const own = (await stored())?.photos.find((x) => x.info.id === id);
      if (own) return { info: own.info, reference: own.info.reference, plateUrl: own.plate, bodyUrl: own.body, capUrl: own.cap ?? null };
      try {
        const r = await fetch(`./foto/${id}/foto.json`);
        if (!r.ok || !/json/.test(r.headers.get("content-type") ?? "json")) return null;
        const info = (await r.json()) as PhotoInfo & { reference: PhotoReference; cap?: boolean };
        if (!info?.bodyBox) return null;
        return { info, reference: info.reference, plateUrl: `./foto/${id}/platte.jpg`, bodyUrl: `./foto/${id}/wagen.webp`, capUrl: info.cap ? `./foto/${id}/kappe.png` : null };
      } catch {
        return null;
      }
    })();
    cache.set(id, p);
  }
  return p;
}

export const forgetPacks = () => cache.clear();

/** Bild der Nabenkappe aus dem eigenen Fotopaket; null, wenn keines dabei ist. */
export async function findCap(): Promise<string | null> {
  for (const p of await listPhotos()) {
    const url = (await loadPack(p.id))?.capUrl;
    if (url) return url;
  }
  return null;
}

/** Umgebungsbilder aus dem Browser oder neben der App; null, wenn es keine gibt. */
export async function findAround(): Promise<AroundFile | null> {
  const own = (await stored())?.around;
  if (own) return own;
  try {
    const r = await fetch("./foto/umgebung/umgebung.json");
    if (!r.ok || !/json/.test(r.headers.get("content-type") ?? "json")) return null;
    const a = (await r.json()) as AroundFile;
    const at = (name: string) => `./foto/umgebung/${name}`;
    return { pano: Object.fromEntries(Object.entries(a.pano).map(([w, name]) => [w, at(name)])), strip: at(a.strip), asphalt: at(a.asphalt), light: a.light };
  } catch {
    return null;
  }
}

/** Alle vorhandenen Ansichten: eigene aus dem Browser, sonst die neben der App. */
export async function listPhotos(): Promise<PhotoEntry[]> {
  const own = (await stored())?.photos;
  if (own?.length) return own.map((p) => ({ id: p.info.id, title: p.info.title ?? p.info.id, thumbUrl: p.thumb ?? p.plate, near: p.info.near, best: p.best }));
  try {
    const r = await fetch("./foto/liste.json");
    if (!r.ok || !/json/.test(r.headers.get("content-type") ?? "json")) return [];
    const list = (await r.json()) as Omit<PhotoEntry, "thumbUrl">[];
    return list.map((p) => ({ ...p, thumbUrl: `./foto/${p.id}/klein.jpg` }));
  } catch {
    return [];
  }
}
