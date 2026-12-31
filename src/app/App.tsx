import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FINISHES } from "../stage/finishes";
import { listPhotos, photoFor, type PhotoEntry } from "../stage/pack";
import { wheelById } from "../db/wheels";
import { CarView, POSES, type CarViewHandle } from "../ui/CarView";
import { Stage, type Focus, type StageHandle, type Tag } from "../ui/Stage";
import { de, Dot } from "../ui/kit/controls";
import { Icon, type IconName } from "../ui/kit/icons";
import { Menu, MenuItem } from "../ui/kit/Menu";
import { Sheet } from "../ui/kit/Sheet";
import { CamberPanel } from "../ui/panels/CamberPanel";
import { CheckPanel } from "../ui/panels/CheckPanel";
import { HeightPanel } from "../ui/panels/HeightPanel";
import { TirePanel } from "../ui/panels/TirePanel";
import { VariantsPanel } from "../ui/panels/VariantsPanel";
import { WheelPanel } from "../ui/panels/WheelPanel";
import type { TechView } from "../ui/Technik";
import { computeAll, useComputed } from "./compute";
import { camber, carState, stageState, type AxleKey } from "./stageState";
import { baseData, initialSetup, useData, useSetup } from "./store";
import { saveFile } from "./saveFile";
import { findings, headline } from "./verdict";

const Technik = lazy(() => import("../ui/Technik"));

type Tab = "hoehe" | "felge" | "reifen" | "sturz" | "pruefen";
type Page = Tab | "varianten";
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: "hoehe", label: "Höhe", icon: "hoehe" },
  { id: "felge", label: "Felge", icon: "felge" },
  { id: "reifen", label: "Reifen", icon: "reifen" },
  { id: "sturz", label: "Sturz", icon: "sturz" },
  { id: "pruefen", label: "Prüfen", icon: "pruefen" },
];
const TITLE: Record<Page, string> = { hoehe: "Höhe", felge: "Felge", reifen: "Reifen", sturz: "Sturz", pruefen: "Prüfen", varianten: "Varianten" };

function useMedia(q: string): boolean {
  const [on, set] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => set(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [q]);
  return on;
}

const mounted = stageState(baseData, initialSetup, computeAll(baseData, initialSetup));

export function App() {
  const s = useSetup();
  const d = useData();
  const c = useComputed(d, s);
  const wide = useMedia("(min-width: 900px)");
  const [page, setPage] = useState<Page | null>("hoehe");
  const [large, setLarge] = useState(false);
  const [live, setLive] = useState(false);
  const [focus, setFocus] = useState<Focus>("auto");
  const [dims, setDims] = useState(true);
  const [tireAxle, setTireAxle] = useState<AxleKey>("front");
  const [menu, setMenu] = useState<"ansicht" | "mehr" | null>(null);
  const [tech, setTech] = useState<TechView | null>(null);
  const [broken, setBroken] = useState(false);
  const [photos, setPhotos] = useState<PhotoEntry[] | null>(null);
  useEffect(() => void listPhotos().then(setPhotos), []);
  const noPhoto = broken || photos?.length === 0;
  const photo = photos && photoFor(photos, s.photo, focus)?.id;
  const stage = useRef<StageHandle>(null);
  const car = useRef<CarViewHandle>(null);
  /** Drehbares Modell; Fotos sind die zweite Ansicht. */
  const [flat, setFlat] = useState(false);
  const spatial = !flat && (s.photo === "3d" || noPhoto);
  const [height, setHeight] = useState(window.innerHeight);
  useEffect(() => {
    const f = () => setHeight(window.innerHeight);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);

  const state = useMemo(() => stageState(d, s, c), [d, s, c]);
  const [refF, refR] = [d.vehicle.currentHeightFront.value, d.vehicle.currentHeightRear.value];
  const reference = useMemo(() => (refF && refR ? { heightFront: refF, heightRear: refR } : null), [refF, refR]);
  const list = useMemo(() => findings(d, s, c), [d, s, c]);
  const head = headline(list);
  const solid = useMemo(() => state && carState(d, state), [d, state]);
  const shown: Page = page ?? "hoehe";

  const sheet = Math.min(400, Math.max(264, Math.round(height * 0.44)));
  const insets = useMemo(() => (wide ? { top: 40, right: 404, bottom: 40, left: 0 } : { top: 60, right: 0, bottom: 82 + (page ? sheet : 0), left: 0 }), [wide, page, sheet]);

  const open = (p: Page) => {
    setMenu(null);
    if (!wide && page === p) {
      setPage(null);
      return;
    }
    // Im Reifen-Blatt zählt die Flanke: Rad groß zeigen, danach wieder das ganze Auto
    if (p === "reifen") setFocus(tireAxle);
    else if (shown === "reifen") setFocus("auto");
    setPage(p);
    setLarge(false);
  };

  const level = (id: string) => list.find((f) => f.id === id)?.level;
  const tags = useMemo<Tag[]>(() => {
    const J = (v: number) => String(v).replace(".", ",");
    return (["front", "rear"] as const).map((axle): Tag => {
      const w = s.wheels[axle];
      const h = axle === "front" ? s.heightFront : s.heightRear;
      const L = level(`hoehe-${axle}`);
      if (shown === "felge" || shown === "varianten") return { axle, text: `${J(w.widthJ)}J × ${w.tire.slice(-2)}`, sub: `ET ${w.et}${w.spacer ? ` + ${w.spacer}` : ""}` };
      if (shown === "reifen") return { axle, text: w.tire, level: level(`reifen-${axle}`) };
      if (shown === "sturz") return { axle, text: `${de(camber(c, axle) ?? 0, 1)}°` };
      return { axle, text: h === null ? "–" : `${h} mm`, level: L };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, c, shown, list]);

  const onMissing = useCallback(() => setBroken(true), []);
  const onFlat = useCallback(() => setFlat(true), []);
  const closeMenu = useCallback(() => setMenu(null), []);

  const save = async () => {
    setMenu(null);
    const blob = await (spatial ? car : stage).current?.picture();
    if (blob) await saveFile(blob, "e46.jpg");
  };

  const panel = (
    <>
      {shown === "hoehe" && <HeightPanel d={d} c={c} onLive={setLive} />}
      {shown === "felge" && <WheelPanel d={d} c={c} />}
      {shown === "reifen" && (
        <TirePanel
          state={state}
          ghost={mounted}
          axle={tireAxle}
          onAxle={(a) => {
            setTireAxle(a);
            setFocus(a);
          }}
        />
      )}
      {shown === "sturz" && <CamberPanel d={d} c={c} state={state} ghost={mounted} onLive={setLive} />}
      {shown === "pruefen" && <CheckPanel d={d} c={c} state={state} ghost={mounted} onTech={() => setTech("achsen")} />}
      {shown === "varianten" && <VariantsPanel />}
    </>
  );
  const wheelName = wheelById(s.design)?.name ?? "Eigene Felge";
  const finishName = FINISHES.find((f) => f.id === s.finish)?.label ?? "";

  return (
    <div className={wide ? "app is-wide" : "app"}>
      <h1 className="sr-only">E46 Fahrwerk</h1>
      {spatial ? (
        <CarView ref={car} state={solid} live={live} focus={focus} insets={insets} tags={tags} dims={dims && shown === "hoehe"} onFocus={setFocus} onError={onFlat} />
      ) : (
        <Stage ref={stage} photo={photo ?? null} reference={reference} state={state} live={live} focus={focus} insets={insets} tags={tags} dims={dims && shown === "hoehe"} onFocus={setFocus} onMissing={onMissing} />
      )}
      {noPhoto && flat && (
        <div className="no-photo">
          <p>Hier steht dein E46, sobald ein Fotopaket geladen ist.</p>
        </div>
      )}
      <div className="shade-top" />
      {photos && photos.length > 0 && !(large && !wide) && (
        <div className="views" role="group" aria-label="Ansicht wählen" style={{ bottom: insets.bottom + (wide ? -16 : 12) }}>
          {!flat && (
            <button type="button" aria-pressed={spatial} aria-label="3D, drehbar" title="3D, drehbar" onClick={() => s.setPhoto("3d")}>
              <img src="./modell/klein.webp" alt="" draggable={false} />
              <i>3D</i>
            </button>
          )}
          {photos.map((p) => (
            <button key={p.id} type="button" aria-pressed={!spatial && p.id === photo} aria-label={p.title} title={p.title} onClick={() => {
                s.setPhoto(p.id);
                setFocus("auto");
              }}
            >
              <img src={p.thumbUrl} alt="" draggable={false} />
            </button>
          ))}
        </div>
      )}

      <header className="top">
        <button type="button" className="verdict" onClick={() => open("pruefen")} aria-label={`Ergebnis: ${head.title}`}>
          <Dot level={head.level} />
          <span>{head.title}</span>
          {head.more > 0 && <small>+{head.more}</small>}
        </button>
        <div className="top-buttons">
          <div className="anchor">
            <button type="button" className="round" aria-label="Ansicht" aria-expanded={menu === "ansicht"} onClick={() => setMenu(menu === "ansicht" ? null : "ansicht")}>
              <Icon name="ansicht" size={20} />
            </button>
            <Menu open={menu === "ansicht"} onClose={closeMenu} label="Ansicht">
              {(
                [
                  ["auto", "Ganzes Auto"],
                  ["front", "Rad vorn"],
                  ["rear", "Rad hinten"],
                ] as const
              ).map(([f, l]) => (
                <MenuItem
                  key={f}
                  label={l}
                  checked={f === "auto" ? focus === "auto" && (spatial || !photos?.find((p) => p.id === photo)?.near) : focus === f}
                  onClick={() => {
                    setFocus(f);
                    setMenu(null);
                    // „Ganzes Auto“ aus der Nahaufnahme heraus: zurück zum ersten Foto mit dem ganzen Wagen
                    const whole = photos?.find((p) => !p.near);
                    if (!spatial && f === "auto" && whole && photos?.find((p) => p.id === photo)?.near) s.setPhoto(whole.id);
                  }}
                />
              ))}
              {spatial && <hr />}
              {spatial &&
                POSES.map((p) => (
                  <MenuItem
                    key={p.id}
                    label={p.label}
                    onClick={() => {
                      setFocus("auto");
                      setMenu(null);
                      window.setTimeout(() => car.current?.look(p.pose), 0);
                    }}
                  />
                ))}
              <hr />
              <MenuItem label="Höhenmaße zeigen" checked={dims} onClick={() => setDims(!dims)} />
            </Menu>
          </div>
          <div className="anchor">
            <button type="button" className="round" aria-label="Mehr" aria-expanded={menu === "mehr"} onClick={() => setMenu(menu === "mehr" ? null : "mehr")}>
              <Icon name="mehr" size={20} />
            </button>
            <Menu open={menu === "mehr"} onClose={closeMenu} label="Mehr">
              <MenuItem icon="varianten" label="Varianten" onClick={() => open("varianten")} />
              <MenuItem icon="laden" label="Bild sichern" onClick={() => void save()} />
              <hr />
              <MenuItem
                icon="technik"
                label="Technik"
                onClick={() => {
                  setMenu(null);
                  setTech("achsen");
                }}
              />
              <MenuItem
                icon="daten"
                label="Daten und Messungen"
                onClick={() => {
                  setMenu(null);
                  setTech("daten");
                }}
              />
              <hr />
              <MenuItem
                label="Zurück auf Ist-Zustand"
                onClick={() => {
                  setMenu(null);
                  s.reset();
                }}
              />
            </Menu>
          </div>
        </div>
      </header>

      {wide ? (
        <aside className="side" aria-label={TITLE[shown]}>
          <nav className="side-tabs" aria-label="Bereiche">
            {TABS.map((t) => (
              <button key={t.id} type="button" aria-pressed={shown === t.id} onClick={() => open(t.id)}>
                <Icon name={t.icon} />
                <span>{t.label}</span>
              </button>
            ))}
          </nav>
          <div className="side-head">
            <h2>{TITLE[shown]}</h2>
            {(shown === "felge" || shown === "varianten") && (
              <p>
                {wheelName}, {finishName}
              </p>
            )}
          </div>
          <div className="side-body" key={shown}>
            {panel}
          </div>
        </aside>
      ) : (
        <>
          {page && (
            <Sheet title={TITLE[page]} large={large} onLarge={setLarge} onClose={() => setPage(null)}>
              {panel}
            </Sheet>
          )}
          <nav className="dock" aria-label="Bereiche">
            {TABS.map((t) => (
              <button key={t.id} type="button" aria-pressed={page === t.id} onClick={() => open(t.id)}>
                <Icon name={t.icon} />
                <span>{t.label}</span>
              </button>
            ))}
          </nav>
        </>
      )}

      {tech && (
        <Suspense fallback={<div className="full is-loading">Wird geladen …</div>}>
          <Technik c={c} first={tech} onClose={() => setTech(null)} />
        </Suspense>
      )}
    </div>
  );
}
