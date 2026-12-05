/**
 * Data the REEF 3D experience engine runs on. Shared verbatim by the website
 * and the mobile app; each supplies its own tower list (src/lib/experience/
 * reef-scene.ts here).
 */
import type { WalkmapData } from "./walkmap.ts";

/** Scene metres per model unit. Every REEF reconstruction was exported at 1 unit ≈ 10 m. */
export const MODEL_SCALE = 10;

export type TowerLevels = {
  /** glTF y of the ground (the model's lowest point), model units. */
  groundY: number;
  /** glTF y of the first residential slab, model units. */
  residentialBaseY: number;
  /** Floor-to-floor height of the residential levels, model units. */
  levelStep: number;
  /** Residential levels as modelled. */
  levels: number;
};

export type TowerSpec = {
  /** Stable id, e.g. "reef-996". */
  id: string;
  /** Display name, e.g. "REEF 996". */
  label: string;
  /** Where the real building stands (shown, because the staging does not). */
  district: string;
  /** Developer-published completion, or null. */
  completion: string | null;
  /** Developer-published residence count, or null. */
  residences: number | null;
  modelUrl: string;
  /** Approximate-model notice shown with the tower. */
  provenance: string;
  levels: TowerLevels;
  /** Collection staging in scene metres. Not the real position. */
  placement: { x: number; z: number; yawDeg: number };
};

export type ResidenceLight = {
  id: string;
  kind: string;
  position: [number, number, number];
  color: [number, number, number];
  watts: number;
};

export type ResidenceMeta = {
  id: string;
  /** Mandatory on-screen label. */
  label: string;
  synthetic: true;
  notice: string;
  ceilingHeightM: number;
  eyeHeightM: number;
  spawn: { x: number; z: number; yawDeg: number };
  rooms: { id: string; name: string; polygon: [number, number][] }[];
  zones?: { id: string; name: string; polygon: [number, number][] }[];
  lights: ResidenceLight[];
  walkmap: WalkmapData;
  variants: Record<string, { file: string; bytes: number; sha256: string }>;
};

export type ExperienceQuality = "full" | "lite";

export type ExperienceStyle = "modern" | "scandinavian" | "warm-luxury";
export type ExperienceTime = "morning" | "day" | "golden-hour" | "night";

export type ExperiencePhase = "loading" | "hero" | "flying" | "dollhouse" | "interior" | "error";

export type PickedLevel = {
  towerId: string;
  towerLabel: string;
  level: number;
};

export type ExperienceCallbacks = {
  onPhase?(phase: ExperiencePhase, detail?: string): void;
  /** 0–1 while the exterior loads. */
  onProgress?(fraction: number): void;
  onHover?(pick: PickedLevel | null): void;
  /** A floor was clicked (or cleared). */
  onPick?(pick: PickedLevel | null): void;
  onTowerSelect?(towerId: string | null): void;
  /** Interior: the room the visitor is in changed. */
  onRoom?(room: { id: string; name: string }): void;
  /** Interior download progress, 0–1. */
  onInteriorProgress?(fraction: number): void;
  /** Interior: pointer lock gained or lost (desktop). */
  onPointerLock?(locked: boolean): void;
  onTourRoom?(room: { id: string; name: string; index: number; total: number } | null): void;
  onDollhouseRoom?(room: { id: string; name: string } | null): void;
  onExteriorTour?(state: { active: boolean; paused: boolean; step: number; total: number } | null): void;
};

export type ExperienceOptions = {
  towers: readonly TowerSpec[];
  residence: { metaUrl: string; glbUrl: (meta: ResidenceMeta) => string };
  quality: ExperienceQuality;
  reducedMotion: boolean;
  /** Touch-first device: no pointer lock; joystick and tap-to-walk. */
  touch: boolean;
  canvasLabel: string;
  callbacks: ExperienceCallbacks;
};

export type ExperienceHandle = {
  /** Frame a tower (null: the whole collection). */
  selectTower(id: string | null): void;
  /** Pin a level as if it had been clicked. */
  pickLevel(towerId: string, level: number): void;
  clearPick(): void;
  /** Fly into the picked level and walk the show residence. */
  stepInside(): Promise<void>;
  exitInterior(): void;
  /** Virtual joystick, each axis −1…1 (x right, y forward). */
  setMoveInput(x: number, y: number): void;
  setLighting(time: ExperienceTime): void;
  setStyle(style: ExperienceStyle): void;
  startTour(): void;
  pauseTour(): void;
  resumeTour(): void;
  nextTourRoom(): void;
  previousTourRoom(): void;
  exitTour(): void;
  enterDollhouse(): Promise<void>;
  exitDollhouse(): void;
  selectDollhouseRoom(roomId: string): void;
  startExteriorTour(): void;
  pauseExteriorTour(): void;
  resumeExteriorTour(): void;
  replayExteriorTour(): void;
  exitExteriorTour(): void;
  /** Screen-space anchors: the engine positions these elements every frame. */
  bindTowerLabel(id: string, element: HTMLElement | null): void;
  bindCallout(element: HTMLElement | null): void;
  /** The walkable residence's metadata, once loaded. */
  residenceMeta(): ResidenceMeta | null;
  destroy(): void;
};
