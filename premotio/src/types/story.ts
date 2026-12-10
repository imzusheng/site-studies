/**
 * Shared TypeScript contracts for the premotio.com master scroll choreography,
 * persistent WebGL2 StoryScene engine, and synchronized DOM sections.
 *
 * Derived directly from premotio.com production forensics (ce-story-timeline.js & au-part2-components.js).
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
export type Quat = [number, number, number, number];

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

/** Named `[data-story="..."]` DOM layout anchors measured each frame for WebGL projection. */
export type StoryAnchorName =
  | 'wall'
  | 'categories'
  | 'panel'
  | 'panel-later'
  | 'agents-panel'
  | 'agents-frame'
  | 'agents-shot'
  | 'agents-picture'
  | 'devices-phone'
  | 'export-room'
  | 'start';

export interface AgentsAnchorRects {
  panel: Rect;
  frame: Rect;
  shot: Rect;
  picture: Rect;
}

export interface StoryAnchorRects {
  wall: Rect | null;
  field: Rect | null;
  panel: Rect | null;
  later: Rect | null;
  agents: AgentsAnchorRects | null;
  phone: Rect | null;
  stage: Rect | null;
  start: Rect | null;
}

/** The 9 sticky-pinned sections inside `.story__stage` in exact DOM order. */
export type PinnedSectionName =
  | 'hero'
  | 'library'
  | 'categories'
  | 'shortcut'
  | 'customization'
  | 'distortion'
  | 'agents'
  | 'devices'
  | 'export';

export type StorySceneStatus = 'waiting' | 'on' | 'failed';

export type LoaderState = 'on' | 'going' | 'done';

export interface LoaderProgress {
  state: LoaderState;
  started: boolean;
  nav: boolean;
  progress: number;
}

export interface PointerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
}

/** 7 interactive preset categories shown in Section 3 (Categories). */
export type CategoryId =
  | 'ring'
  | 'rings'
  | 'grids'
  | 'roll'
  | 'fields'
  | 'scale'
  | 'trail';

export interface CategoryItem {
  id: CategoryId;
  label: string;
  index: number;
}

/** 4 background swatch choices in Section 5 (Customization step 03). */
export type CustomizationSwatch = 'black' | 'cream' | 'purple' | 'red';

export interface CustomizationStepItem {
  index: number;
  number: string;
  title: string;
  text: string;
}

export interface CustomizationState {
  /** Entry progress [0..1] over K.custom */
  comes: number;
  /** Continuous step coordinate (0..7+ extending into Distortion/Agents) */
  step: number;
  /** Active snapped step index (0..3) with hysteresis */
  activeStep: number;
  /** Continuous swatch ring offset (0..3) */
  swatchProgress: number;
}

/** Optical distortion modes in Section 6 (Distortion). */
export type DistortionMode = 'off' | 'flare' | 'prism' | 'bend';

export type DistortionShaderMode = 'bend' | 'prism' | 'flare' | 'tunnel';

export type DistortionLook = Record<DistortionShaderMode, Vec3>;

export interface DistortionState {
  /** Normalized progress [0..1] through Distortion section */
  progress: number;
  /** Calming/lightening progress [0..1] as Agents enters */
  lightens: number;
  /** Continuous switch pill index (0=Off, 1=Flare, 2=Prism, 3=Bend) */
  mode: number;
  /** Displayed percentage amount (0..300) */
  amount: number;
  /** Shader uniform tuples [strength, reach, smear+split] per distortion mode */
  look: DistortionLook;
  /** Scrim opacity [0..0.2] */
  scrimOpacity: number;
}

/** Section 7 (Agents / MCP) stages & turn definitions. */
export type AgentStage =
  | 'intro'
  | 'growing'
  | 'turn-0'
  | 'turn-1'
  | 'turn-2'
  | 'turn-3'
  | 'leaving';

export interface AgentTurnTiming {
  types: Vec2;
  sends: Vec2;
  replies: Vec2;
  changes: Vec2;
}

export interface AgentTurnConfig {
  prompt: string;
  thumb: string;
  tool: string;
  detail: string;
  reply: string;
  toast: string;
  /** Normalized rect [left, top, width, height] within shot */
  outline: Vec4;
  /** Normalized cursor target [x, y] within shot */
  at: Vec2;
}

/** Section 8 (Devices) 3D iPhone state. */
export interface PhonePose {
  x: number;
  y: number;
  z: number;
  turn: number;
  tilt: number;
  lean: number;
}

export interface DevicesState {
  progress: number;
  distance: number;
  phones: [PhonePose, PhonePose, PhonePose];
  /** Rising bottom-sheet shader uniform [0..1] */
  sheet: number;
  warp: { k: number; z: number };
}

/** Section 9 (Export) aspect ratio formats and 240Hz spring jelly state. */
export type ExportFormat = '3:4' | '4:5' | '9:16' | '1:1' | '4:3' | '16:9';

export interface ExportJellyState {
  /** Spring-smoothed format index (0 = 9:16, 1 = 1:1, 2 = 16:9) */
  f: number;
  /** Spring-smoothed exit explosion progress [0..1] */
  out: number;
}

/** Section 10 (Pricing) types. */
export type BillingPeriod = 'month' | 'year';

export interface PricingPlan {
  name: string;
  title: string;
  price: [number, number];
  note: [string, string];
  features: string[];
  action: string;
  opens?: 'signin' | 'upgrade';
  pro?: boolean;
}

/** WebGL instanced card pose & lens camera structures. */
export interface LensState {
  zoom: number;
  shift: Vec2;
}

export interface CardTubeState {
  along: number;
  heading: number;
  roll: number;
  size: number;
  pushed: Vec2;
  toward: number;
}

export interface CardDrumState {
  middle: number;
  flat: number;
  radius: number;
  shade: number;
  weight: number;
}

export interface CardPose {
  key: number;
  picture: number;
  at: Vec3;
  q: Quat;
  size: number;
  bend: number;
  axis: number;
  flutter: number;
  phase: number;
  corner: number;
  clip: number;
  haze: number;
  shape: Vec2 | null;
  tube: CardTubeState | null;
  drum?: CardDrumState;
  lens?: LensState;
  shows?: number;
  felt?: Vec3;
}

/** Scroll stretch / pan zone registered on `.story`. */
export interface ScrollStretchZone {
  from: number;
  to: number;
  px: number;
  by: number;
  back?: number;
}

export interface StorySectionMeta {
  name: PinnedSectionName;
  from: number;
  at: number;
  till?: number;
  back?: number;
}

/** Per-frame synchronized state shared between the scroll controller, DOM sections, and WebGL StoryScene. */
export interface StoryFrame {
  /** Smoothed master scroll position in base height units (0..ut) */
  heights: number;
  /** Hero -> Library normalized progress [0..1] */
  progress: number;
  /** Library wall -> Categories transition progress [0..1] */
  over: number;
  /** Continuous category index (0..7) */
  pick: number;
  /** Hysteresis-snapped active category index (0..6) */
  on: number;
  /** Library wall vertical slide velocity factor [0..1] */
  slide: number;
  /** Index (0..8) of currently active pinned section */
  activeSectionIndex: number;
  /** Name of currently active pinned section */
  activeSection: PinnedSectionName;
  /** Spring-smoothed Export format & exit values */
  jelly: ExportJellyState;
  /** Current measured DOM anchor rects for WebGL alignment */
  anchors: StoryAnchorRects;
}

/** Imperative controller interface exposed by the master scroll/story orchestrator. */
export interface StoryController {
  getFrame: () => StoryFrame;
  subscribe: (listener: (frame: StoryFrame) => void) => () => void;
  scrollToHeights: (heights: number, onComplete?: () => void) => void;
  scrollToCategory: (categoryIndex: number) => void;
  scrollToCustomizationStep: (stepOffset: number) => void;
  scrollToHash: (hash: string) => boolean;
  setJelly: (jelly: ExportJellyState) => void;
  getSceneStatus: () => StorySceneStatus;
  setSceneStatus: (status: StorySceneStatus) => void;
  getReadyProgress: () => number;
  setReadyProgress: (ratio: number) => void;
}
