"use client";
/**
 * The REEF collection 3D experience: hero, floor callout, fly-in and the
 * walkable illustrative show residence. Framework-neutral React (no Next.js or
 * router imports) so the website and the mobile app render the same component;
 * each passes its own data and exit handler. Styles: reef-experience.css (rx-*).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { ExperienceHandle, ExperiencePhase, ExperienceQuality, ExperienceStyle, ExperienceTime, PickedLevel, TowerSpec } from "./types.ts";

export type ReefExperienceCopy = {
  collectionNotice: string;
  provenance: string;
  residenceLabel: string;
  residenceNotice: string;
  sceneryNotice: string;
};

export type ReefExperienceProps = {
  towers: TowerSpec[];
  stats: { towers: number; residences: number | null; districts: number; completion: string | null };
  amenities: Record<string, string[]>;
  copy: ReefExperienceCopy;
  residence: { metaUrl: string; glbBase: string };
  /** Project page for a tower, if the host has one. */
  projectHref?: (towerId: string) => string | null;
  /** Follow a project link in-app (a client router); without it links navigate normally. */
  onLink?: (href: string) => void;
  onExit: () => void;
  exitLabel?: string;
  /** Force a quality (else: phones lite, everything else full). */
  initialQuality?: ExperienceQuality;
};

type Panel = null | "residences" | "amenities" | "location" | "about";

const nf = new Intl.NumberFormat("en-GB");

function detectTouch() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(pointer: coarse)").matches ?? "ontouchstart" in window;
}

function autoQuality(): ExperienceQuality {
  if (typeof window === "undefined") return "full";
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (memory !== undefined && memory <= 4) return "lite";
  const small = Math.min(window.screen?.width ?? 1024, window.screen?.height ?? 1024) < 600;
  return small && detectTouch() ? "lite" : "full";
}

export default function ReefExperienceView(props: ReefExperienceProps) {
  const { towers, stats, copy } = props;
  const linkProps = (href: string | null) => ({
    href: href ?? undefined,
    onClick: (e: { preventDefault(): void }) => {
      if (href && props.onLink) {
        e.preventDefault();
        props.onLink(href);
      }
    },
  });
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ExperienceHandle | null>(null);
  const calloutRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef(new Map<string, HTMLButtonElement>());

  const [quality, setQuality] = useState<ExperienceQuality | null>(null);
  const [touch, setTouch] = useState(false);
  const [phase, setPhase] = useState<ExperiencePhase>("loading");
  const [phaseNote, setPhaseNote] = useState<string | undefined>();
  const [progress, setProgress] = useState(0);
  const [interiorProgress, setInteriorProgress] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [pick, setPick] = useState<PickedLevel | null>(null);
  const [hover, setHover] = useState<PickedLevel | null>(null);
  const [room, setRoom] = useState<{ name: string; key: number } | null>(null);
  const [locked, setLocked] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [mobileSheet, setMobileSheet] = useState(true);
  const [mobilePanelsOpen, setMobilePanelsOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [enteredLevel, setEnteredLevel] = useState<PickedLevel | null>(null);
  const [style, setStyle] = useState<ExperienceStyle>("modern");
  const [time, setTime] = useState<ExperienceTime>("night");
  const [tourRoom, setTourRoom] = useState<{ name: string; index: number; total: number } | null>(null);
  const [tourPaused, setTourPaused] = useState(false);
  const [dollhouseRoom, setDollhouseRoom] = useState<{ id: string; name: string } | null>(null);
  const [exteriorTour, setExteriorTour] = useState<{ active: boolean; paused: boolean; step: number; total: number } | null>(null);

  useEffect(() => {
    setTouch(detectTouch());
    setQuality(props.initialQuality ?? autoQuality());
  }, [props.initialQuality]);

  // Full-screen stage: stop the page behind it from scrolling.
  useEffect(() => {
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = prev;
    };
  }, []);

  const residenceRef = useRef(props.residence);
  residenceRef.current = props.residence;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !quality) return;
    let cancelled = false;
    let handle: ExperienceHandle | null = null;
    setPhase("loading");
    setProgress(0);
    // A new engine starts with nothing picked; the panels must agree.
    setPick(null);
    setHover(null);
    setSelected(null);
    setRoom(null);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    import("./engine.ts")
      .then(({ createReefExperience }) => {
        if (cancelled) return;
        handle = createReefExperience(host, {
          towers,
          residence: {
            metaUrl: residenceRef.current.metaUrl,
            glbUrl: (meta) => `${residenceRef.current.glbBase}/${meta.variants[quality]?.file ?? meta.variants.full.file}`,
          },
          quality,
          reducedMotion: reduced,
          touch: detectTouch(),
          canvasLabel: "3D view of the REEF collection. Drag to look around, scroll to move closer, click a floor to pick a level.",
          callbacks: {
            onPhase: (p, detail) => {
              setPhase(p);
              setPhaseNote(detail);
            },
            onProgress: setProgress,
            onHover: setHover,
            onPick: (p) => {
              setPick(p);
              if (p) setSelected(p.towerId);
            },
            onTowerSelect: setSelected,
            onRoom: (r) => setRoom((prev) => ({ name: r.name, key: (prev?.key ?? 0) + 1 })),
            onInteriorProgress: setInteriorProgress,
            onPointerLock: setLocked,
            onTourRoom: (r) => setTourRoom(r ? { name: r.name, index: r.index, total: r.total } : null),
            onDollhouseRoom: setDollhouseRoom,
            onExteriorTour: setExteriorTour,
          },
        });
        engineRef.current = handle;
        for (const [id, el] of labelRefs.current) handle.bindTowerLabel(id, el);
        handle.bindCallout(calloutRef.current);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPhase("error");
        setPhaseNote(
          error instanceof Error && /webgl/i.test(error.message)
            ? "This device or browser cannot show 3D (WebGL 2 is unavailable)."
            : "The 3D view could not start on this device.",
        );
      });
    return () => {
      cancelled = true;
      handle?.destroy();
      engineRef.current = null;
    };
  }, [quality, towers, attempt]);

  const tower = useMemo(() => towers.find((t) => t.id === (pick?.towerId ?? selected)) ?? null, [towers, pick, selected]);

  const selectTower = useCallback((id: string | null) => {
    setSelected(id);
    setPanel(null);
    engineRef.current?.selectTower(id);
  }, []);

  const changeLevel = useCallback(
    (delta: number) => {
      if (!tower) return;
      const current = pick?.towerId === tower.id ? pick.level : Math.ceil(tower.levels.levels / 2) - delta;
      const next = Math.min(tower.levels.levels, Math.max(1, current + delta));
      engineRef.current?.pickLevel(tower.id, next);
    },
    [tower, pick],
  );

  const stepInside = useCallback(() => {
    if (!pick) return;
    setEnteredLevel(pick);
    setPanel(null);
    setRoom(null);
    void engineRef.current?.stepInside();
  }, [pick]);

  const exitInterior = useCallback(() => {
    engineRef.current?.exitTour();
    engineRef.current?.exitInterior();
    setRoom(null);
    setTourRoom(null);
    setTourPaused(false);
  }, []);

  const openDollhouse = useCallback(() => {
    setPanel(null);
    void engineRef.current?.enterDollhouse();
  }, []);
  const leaveDollhouse = useCallback(() => {
    engineRef.current?.exitDollhouse();
    setDollhouseRoom(null);
  }, []);

  const beginTour = useCallback(() => {
    if (phase === "interior") {
      engineRef.current?.startTour();
      setTourPaused(false);
      return;
    }
    if (!pick) return;
    setEnteredLevel(pick);
    setPanel(null);
    void engineRef.current?.stepInside().then(() => engineRef.current?.startTour());
  }, [phase, pick]);

  const changeStyle = useCallback((next: ExperienceStyle) => {
    setStyle(next);
    engineRef.current?.setStyle(next);
  }, []);
  const changeTime = useCallback((next: ExperienceTime) => {
    setTime(next);
    engineRef.current?.setLighting(next);
  }, []);

  // Esc in the residence: first frees the mouse (the browser does that), a second Esc leaves.
  useEffect(() => {
    if (phase !== "interior") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.pointerLockElement && !locked) exitInterior();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, locked, exitInterior]);

  const inside = phase === "interior";
  const dollhouse = phase === "dollhouse";
  const flying = phase === "flying";
  const hero = !inside && !dollhouse && !flying;
  const dollhouseRooms = dollhouse ? engineRef.current?.residenceMeta()?.rooms ?? [] : [];
  const hint = touch ? "Drag to look around · Pinch to move closer · Tap any floor" : "Drag to look around · Scroll to move closer · Click any floor";
  const walkHint = touch
    ? "Drag to look · Use the stick to walk · Tap the floor to go there"
    : locked
      ? "Move the mouse to look · WASD to walk · Shift for faster · Esc frees the mouse"
      : "Drag or click to look · WASD to walk · Shift for faster · Esc to leave";

  return (
    <div
      className={`rx-root${touch ? " rx-touch" : ""}`}
      data-phase={phase}
      // Older web views without overflow: clip can still scroll the root; pin it.
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollLeft || el.scrollTop) el.scrollTo(0, 0);
      }}
    >
      <div ref={hostRef} className="rx-stage" />

      {/* Tower labels, positioned by the engine every frame. */}
      <div className="rx-labels" aria-hidden={!hero}>
        {towers.map((t) => (
          <button
            key={t.id}
            type="button"
            ref={(el) => {
              if (el) labelRefs.current.set(t.id, el);
              else labelRefs.current.delete(t.id);
              engineRef.current?.bindTowerLabel(t.id, el);
            }}
            className={`rx-label${selected === t.id ? " is-active" : ""}`}
            onClick={() => selectTower(t.id)}
            tabIndex={hero ? 0 : -1}
          >
            <span className="rx-label-text">{t.label}</span>
            <span className="rx-label-stem" />
          </button>
        ))}
        <div ref={calloutRef} className="rx-callout" role="group" aria-label="Picked level">
          {pick && (
            <div className="rx-callout-card">
              <span className="rx-dot" />
              <span>
                <span className="rx-callout-eyebrow">Show residence · Level {pick.level}</span>
                <button type="button" className="rx-callout-go" onClick={stepInside}>
                  Step inside <span aria-hidden>→</span>
                </button>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ── Top navigation ───────────────────────────────────────────── */}
      {!inside && (
        <header className="rx-top" data-rx-top="">
          <div className="rx-brand">
            <span className="rx-brand-mark">The REEF</span>
            <span className="rx-brand-sub">Collection · by REEF Luxury Developments</span>
          </div>
          <nav className="rx-nav" aria-label="Experience">
            <button type="button" className={panel === null && !selected ? "is-on" : ""} onClick={() => selectTower(null)}>Overview</button>
            <button type="button" onClick={() => { setPanel(null); setMobileSheet(true); selectTower(selected ?? towers[2]?.id ?? null); }}>Towers</button>
            <button type="button" className={panel === "residences" ? "is-on" : ""} onClick={() => setPanel(panel === "residences" ? null : "residences")}>Residences</button>
            <button type="button" className={panel === "amenities" ? "is-on" : ""} onClick={() => setPanel(panel === "amenities" ? null : "amenities")}>Amenities</button>
            <button type="button" className={panel === "location" ? "is-on" : ""} onClick={() => setPanel(panel === "location" ? null : "location")}>Location</button>
            <button type="button" className={dollhouse ? "is-on" : ""} onClick={openDollhouse}>Dollhouse</button>
          </nav>
          <button type="button" className="rx-exit" onClick={props.onExit}>{props.exitLabel ?? "Exit"} ✕</button>
        </header>
      )}

      {/* ── Hero panel ───────────────────────────────────────────────── */}
      {hero && (
        <section className={`rx-panel rx-hero${mobileSheet ? "" : " is-collapsed"}`} aria-label="Choose a tower">
          <button type="button" className="rx-sheet-handle" onClick={() => setMobileSheet((v) => !v)} aria-label={mobileSheet ? "Collapse panel" : "Expand panel"} />
          <p className="rx-eyebrow">REEF Luxury Developments · collection view</p>
          <h1 className="rx-title">Choose your tower.<br />Explore the view.</h1>
          <p className="rx-lede">Five REEF towers, staged side by side so you can compare them. Pick a tower, then any level, and step inside an illustrative show residence.</p>
          <div className="rx-towers" role="list">
            {towers.map((t) => (
              <button key={t.id} type="button" role="listitem" className={`rx-tower${selected === t.id ? " is-active" : ""}`} onClick={() => selectTower(t.id)}>
                <span className="rx-tower-name">{t.label.replace("REEF ", "")}</span>
                <span className="rx-tower-meta">{t.district}</span>
              </button>
            ))}
          </div>
          <dl className="rx-stats">
            <div><dt>Towers</dt><dd>{stats.towers}</dd></div>
            {stats.residences !== null && <div><dt>Residences</dt><dd>{nf.format(stats.residences)}</dd></div>}
            <div><dt>Districts</dt><dd>{stats.districts}</dd></div>
            {stats.completion && <div><dt>Completion</dt><dd>{stats.completion}</dd></div>}
          </dl>
          <p className="rx-fine">Figures from REEF’s project pages. {copy.collectionNotice}</p>
        </section>
      )}

      {/* ── Tower / level panel ──────────────────────────────────────── */}
      {hero && tower && !panel && (
        <aside className={`rx-panel rx-detail${touch && !mobilePanelsOpen ? " rx-mobile-collapsed" : ""}`} aria-label={`${tower.label} details`}>
          {touch && <button type="button" className="rx-panel-toggle" onClick={() => setMobilePanelsOpen((v) => !v)}>{mobilePanelsOpen ? "Collapse details" : "Show details"}</button>}
          <p className="rx-eyebrow">{tower.label} · {pick?.towerId === tower.id ? "Show residence" : tower.district}</p>
          <h2 className="rx-level">{pick?.towerId === tower.id ? `Level ${pick.level}` : tower.label}</h2>
          <div className="rx-stepper" role="group" aria-label="Choose a level">
            <button type="button" onClick={() => changeLevel(-1)} aria-label="Level down">−</button>
            <span>{pick?.towerId === tower.id ? `Level ${pick.level} of ${tower.levels.levels}` : `${tower.levels.levels} levels modelled`}</span>
            <button type="button" onClick={() => changeLevel(1)} aria-label="Level up">+</button>
          </div>
          <ul className="rx-facts">
            <li>{tower.district}</li>
            {tower.completion && <li>Completion {tower.completion}</li>}
            {tower.residences !== null && <li>{nf.format(tower.residences)} residences</li>}
          </ul>
          {pick?.towerId === tower.id ? (
            <>
              <p className="rx-res-title">Illustrative two-bedroom show residence</p>
              <p className="rx-res-note">{copy.residenceLabel}. Not a REEF floor plan.</p>
              <button type="button" className="rx-go" onClick={stepInside}>Step inside <span aria-hidden>→</span></button>
              <button type="button" className="rx-ghost rx-tour-start" onClick={beginTour}>Start interior tour</button>
              <button type="button" className="rx-ghost rx-tour-start" onClick={openDollhouse}>Open dollhouse</button>
              <p className="rx-fine">Furnished sample · walk through every room</p>
            </>
          ) : (
            <>
              <p className="rx-res-note">{touch ? "Tap" : "Click"} a floor on the tower, or use − / + to pick a level.</p>
              <button type="button" className="rx-ghost rx-tour-start" onClick={openDollhouse}>Open dollhouse</button>
            </>
          )}
          {props.projectHref?.(tower.id) && (
            <a className="rx-link" {...linkProps(props.projectHref(tower.id))}>{tower.label} project details ↗</a>
          )}
          <p className="rx-fine">{tower.provenance} Levels are the reconstruction’s, counted above the podium.</p>
        </aside>
      )}

      {/* ── Nav panels ───────────────────────────────────────────────── */}
      {hero && panel && (
        <aside className={`rx-panel rx-detail rx-info${touch && !mobilePanelsOpen ? " rx-mobile-collapsed" : ""}`} aria-label={panel}>
          {touch && <button type="button" className="rx-panel-toggle" onClick={() => setMobilePanelsOpen((v) => !v)}>{mobilePanelsOpen ? "Collapse panel" : "Show panel"}</button>}
          <button type="button" className="rx-close" onClick={() => setPanel(null)} aria-label="Close">✕</button>
          {panel === "residences" && (
            <>
              <p className="rx-eyebrow">Residences</p>
              <h2 className="rx-level">Show residence</h2>
              <p className="rx-body">{copy.residenceNotice}</p>
              <p className="rx-body">Real layouts will replace it once REEF supplies floor plans and a unit schedule, with written permission to publish them.</p>
              {tower && props.projectHref?.(tower.id) && (
                <a className="rx-link" {...linkProps(props.projectHref(tower.id))}>{tower.label}: published configurations and prices ↗</a>
              )}
            </>
          )}
          {panel === "amenities" && (
            <>
              <p className="rx-eyebrow">Amenities · from REEF’s project pages</p>
              <h2 className="rx-level">{tower ? tower.label : "Choose a tower"}</h2>
              {tower ? (
                <ul className="rx-list">{(props.amenities[tower.id] ?? []).map((a) => <li key={a}>{a}</li>)}</ul>
              ) : (
                <div className="rx-towers">{towers.map((t) => <button key={t.id} type="button" className="rx-tower" onClick={() => { setSelected(t.id); engineRef.current?.selectTower(t.id); }}><span className="rx-tower-name">{t.label.replace("REEF ", "")}</span><span className="rx-tower-meta">{t.district}</span></button>)}</div>
              )}
            </>
          )}
          {panel === "location" && (
            <>
              <p className="rx-eyebrow">Location</p>
              <h2 className="rx-level">Four districts</h2>
              <ul className="rx-list">{towers.map((t) => <li key={t.id}><strong>{t.label}</strong> — {t.district}, Dubai</li>)}</ul>
              <p className="rx-body">{copy.collectionNotice}</p>
            </>
          )}
          {panel === "about" && (
            <>
              <p className="rx-eyebrow">About this view</p>
              <ul className="rx-list"><li>{copy.collectionNotice}</li><li>{copy.provenance}</li><li>{copy.sceneryNotice}</li><li>{copy.residenceNotice}</li></ul>
            </>
          )}
        </aside>
      )}

      {hero && (
        <aside className={`rx-panel rx-controls${touch && !mobilePanelsOpen ? " rx-mobile-collapsed" : ""}`} aria-label="Experience controls">
          {touch && <button type="button" className="rx-panel-toggle" onClick={() => setMobilePanelsOpen((v) => !v)}>{mobilePanelsOpen ? "Collapse controls" : "Show controls"}</button>}
          <p className="rx-eyebrow">View controls</p>
          <label className="rx-control-label">Interior style
            <select value={style} onChange={(e) => changeStyle(e.target.value as ExperienceStyle)}>
              <option value="modern">Modern contemporary</option>
              <option value="scandinavian">Scandinavian</option>
              <option value="warm-luxury">Warm luxury</option>
            </select>
          </label>
          <label className="rx-control-label">Illustrative lighting
            <select value={time} onChange={(e) => changeTime(e.target.value as ExperienceTime)}>
              <option value="morning">Morning</option>
              <option value="day">Daytime</option>
              <option value="golden-hour">Golden-hour sunset</option>
              <option value="night">Night</option>
            </select>
          </label>
          <p className="rx-fine">Lighting is illustrative and not a verified solar-exposure study. Material changes preserve the structural geometry and collision map.</p>
        </aside>
      )}

      {hero && !exteriorTour && (
        <button type="button" className="rx-exterior-tour" onClick={() => engineRef.current?.startExteriorTour()}>Start exterior tour</button>
      )}
      {hero && exteriorTour && (
        <div className="rx-tour-hud rx-exterior-tour-hud" role="status">
          <span className="rx-eyebrow">Exterior collection flyover · {exteriorTour.step + 1}/{exteriorTour.total}</span>
          <strong>{exteriorTour.active ? "REEF collection view" : "Overview ready"}</strong>
          <div className="rx-row">
            {exteriorTour.active ? (
              <button type="button" className="rx-ghost" onClick={() => { if (exteriorTour.paused) { engineRef.current?.resumeExteriorTour(); } else { engineRef.current?.pauseExteriorTour(); } }}>{exteriorTour.paused ? "Resume" : "Pause"}</button>
            ) : <button type="button" className="rx-ghost" onClick={() => engineRef.current?.replayExteriorTour()}>Replay</button>}
            <button type="button" className="rx-ghost" onClick={() => { engineRef.current?.exitExteriorTour(); setExteriorTour(null); }}>Exit</button>
            <button type="button" className="rx-ghost" onClick={() => { engineRef.current?.exitExteriorTour(); selectTower(towers[2]?.id ?? null); }}>Explore tower</button>
          </div>
        </div>
      )}

      {/* ── Hints and notices ────────────────────────────────────────── */}
      {hero && phase === "hero" && !pick && (
        <p className="rx-hint">{hover ? `${hover.towerLabel} · Level ${hover.level}` : hint}</p>
      )}
      {!inside && (
        <footer className="rx-foot">
          <button type="button" onClick={() => setPanel(panel === "about" ? null : "about")}>About this view</button>
          <span>Approximate reconstructions · generated scenery · illustrative interior</span>
          <button type="button" onClick={() => setQuality(quality === "lite" ? "full" : "lite")} aria-pressed={quality === "lite"}>
            {quality === "lite" ? "Lite mode · on" : "Lite mode"}
          </button>
        </footer>
      )}

      {/* ── Loading and errors ───────────────────────────────────────── */}
      {phase === "loading" && (
        <div className="rx-loading" role="status">
          <p className="rx-eyebrow">Loading the REEF collection</p>
          <div className="rx-bar"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          <p className="rx-fine">{Math.round(progress * towers.length)} of {towers.length} towers</p>
        </div>
      )}
      {phase === "error" && (
        <div className="rx-loading" role="alert">
          <p className="rx-title rx-small">The 3D view couldn’t load</p>
          <p className="rx-body">{phaseNote ?? "Please try again."}</p>
          <div className="rx-row">
            <button type="button" className="rx-go" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
            {quality !== "lite" && <button type="button" className="rx-ghost" onClick={() => setQuality("lite")}>Try lite mode</button>}
            <button type="button" className="rx-ghost" onClick={props.onExit}>Leave</button>
          </div>
        </div>
      )}
      {phase === "hero" && phaseNote && <p className="rx-toast" role="status">{phaseNote}</p>}
      {flying && interiorProgress !== null && interiorProgress < 1 && (
        <div className="rx-loading rx-quiet" role="status">
          <p className="rx-eyebrow">Opening the show residence · {Math.round(interiorProgress * 100)}%</p>
        </div>
      )}

      {/* ── Interior HUD ─────────────────────────────────────────────── */}
      {inside && (
        <>
          <div className="rx-banner" role="note">{copy.residenceLabel}</div>
          <button type="button" className="rx-back" onClick={openDollhouse}>← Back to dollhouse</button>
          <button type="button" className="rx-back rx-back-secondary" onClick={exitInterior}>Towers</button>
          {room && (
            <div key={room.key} className="rx-room" aria-live="polite">
              <span className="rx-room-eyebrow">Show residence · illustrative</span>
              <span className="rx-room-name">{room.name}</span>
            </div>
          )}
          <div className="rx-corner">
            <span className="rx-corner-eyebrow">
              {enteredLevel ? `${enteredLevel.towerLabel} · Level ${enteredLevel.level} · ` : ""}Show residence
            </span>
            <span className="rx-corner-title">Illustrative residence</span>
            <span className="rx-corner-note">Generated sample interior · not a REEF unit or floor plan · the view outside is generated</span>
          </div>
          <p className="rx-hint rx-hint-walk">{walkHint}</p>
          {tourRoom && (
            <div className="rx-tour-hud" role="status">
              <span className="rx-eyebrow">Guided interior tour · {tourRoom.index + 1}/{tourRoom.total}</span>
              <strong>{tourRoom.name}</strong>
              <div className="rx-row">
                <button type="button" className="rx-ghost" onClick={() => { engineRef.current?.previousTourRoom(); setTourPaused(false); }}>Previous</button>
                <button type="button" className="rx-ghost" onClick={() => { if (tourPaused) { engineRef.current?.resumeTour(); setTourPaused(false); } else { engineRef.current?.pauseTour(); setTourPaused(true); } }}>{tourPaused ? "Resume" : "Pause"}</button>
                <button type="button" className="rx-ghost" onClick={() => { engineRef.current?.nextTourRoom(); setTourPaused(false); }}>Next</button>
                <button type="button" className="rx-ghost" onClick={() => { engineRef.current?.exitTour(); setTourRoom(null); setTourPaused(false); }}>Exit tour</button>
              </div>
            </div>
          )}
          {touch && <Joystick onMove={(x, y) => engineRef.current?.setMoveInput(x, y)} />}
        </>
      )}
      {dollhouse && (
        <>
          <div className="rx-banner rx-dollhouse-banner" role="note">Illustrative residence dollhouse · roofless view</div>
          <button type="button" className="rx-back" onClick={leaveDollhouse}>← Back to the towers</button>
          <aside className="rx-panel rx-dollhouse-panel" aria-label="Dollhouse rooms">
            <p className="rx-eyebrow">Show residence · dollhouse</p>
            <h2 className="rx-level">Choose a room</h2>
            <p className="rx-body">Orbit, rotate or zoom the roofless residence. Tap a room to enter it.</p>
            <div className="rx-dollhouse-rooms">
              {dollhouseRooms.map((r) => <button key={r.id} type="button" className={dollhouseRoom?.id === r.id ? "is-active" : ""} onClick={() => engineRef.current?.selectDollhouseRoom(r.id)}>{r.name}</button>)}
            </div>
            <p className="rx-fine">The structural shell and collision map are unchanged. This is an illustrative sample residence.</p>
          </aside>
          <p className="rx-hint rx-dollhouse-hint">Drag to orbit · Scroll or pinch to zoom · Tap a room to enter</p>
        </>
      )}
    </div>
  );
}

function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);
  const R = 48;
  const end = () => {
    origin.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };
  const move = (e: ReactPointerEvent) => {
    const o = origin.current;
    if (!o || e.pointerId !== o.id) return;
    let dx = e.clientX - o.x;
    let dy = e.clientY - o.y;
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx = (dx / d) * R;
      dy = (dy / d) * R;
    }
    setKnob({ x: dx, y: dy });
    onMove(dx / R, -dy / R);
  };
  return (
    <div
      className="rx-stick"
      role="slider"
      aria-label="Walk"
      aria-valuenow={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        origin.current = { x: r.left + r.width / 2, y: r.top + r.height / 2, id: e.pointerId };
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span className="rx-stick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
