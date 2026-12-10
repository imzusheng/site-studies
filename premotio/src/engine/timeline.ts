/**
 * Master scroll choreography & timeline math for premotio.com.
 * Ported verbatim from production `ce-story-timeline.js` and `au-part1-engine.js` (Distortion).
 */
import type {
  AgentsAnchorRects,
  AgentStage,
  AgentTurnTiming,
  CategoryItem,
  CustomizationState,
  DevicesState,
  DistortionLook,
  DistortionMode,
  DistortionShaderMode,
  DistortionState,
  ExportJellyState,
  PhonePose,
  PinnedSectionName,
  Rect,
  ScrollStretchZone,
  StoryAnchorRects,
  StoryFrame,
  StorySectionMeta,
  Vec2,
  Vec3,
  Vec4,
  ViewportSize,
} from '../types/story';
import { clamp, cubicInOut, hermite, lerp, quintic, rangeProgress, smoothstep } from './math';

export const UNIT_HEIGHT_RATIO = 1.4; // wn = 1.4
export const POSTER_ASPECT = 720 / 1019; // rn

export const SCROLL_CLAMP = {
  knee: 0.08,
  most: 0.16,
} as const;

export const HERO_TIMING = {
  scroll: 3,
  freeze: [0, 0.04] as Vec2,
  lens: [0, 0.2] as Vec2,
  carousel: [0.04, 0.34] as Vec2,
  land: [0.42, 0.94] as Vec2,
  fly: 0.16,
  mask: [0.7, 0.97] as Vec2,
} as const;

export const HERO_WORDS_TIMING = {
  hero: [0.03, 0.17] as Vec2,
  library: [HERO_TIMING.mask[0] + 0.1, HERO_TIMING.mask[1]] as Vec2,
} as const;

export const STORY_DURATIONS = {
  stays: 1.32,
  over: 2,
  each: 0.5,
  back: 0.1,
  shortcut: 1.95,
  custom: 1,
  step: 0.5,
  wall: 1.5,
  distort: 3,
  agents: 5.5,
  devices: 2.99,
  export: 2.2,
  last: 0.44,
  handover: 0.1 + SCROLL_CLAMP.most,
} as const;

// Cumulative base section boundaries (in base height units, 1 unit = 1.4 * innerHeight before stretch)
export const BOUNDARY_CATEGORIES_END =
  HERO_TIMING.scroll + STORY_DURATIONS.stays + STORY_DURATIONS.over + 7 * STORY_DURATIONS.each; // En = 9.82
export const BOUNDARY_SHORTCUT_END = BOUNDARY_CATEGORIES_END + STORY_DURATIONS.shortcut; // Dn = 11.77
export const BOUNDARY_CUSTOMIZATION_END =
  BOUNDARY_SHORTCUT_END +
  STORY_DURATIONS.custom +
  4 * STORY_DURATIONS.step +
  STORY_DURATIONS.wall; // On = 16.27
export const BOUNDARY_DISTORTION_END = BOUNDARY_CUSTOMIZATION_END + STORY_DURATIONS.distort; // kn = 19.27
export const BOUNDARY_AGENTS_END = BOUNDARY_DISTORTION_END + STORY_DURATIONS.agents; // An = 24.77
export const BOUNDARY_DEVICES_END = BOUNDARY_AGENTS_END + STORY_DURATIONS.devices; // jn = 27.76
export const TOTAL_BASE_HEIGHTS =
  BOUNDARY_DEVICES_END +
  STORY_DURATIONS.export +
  STORY_DURATIONS.last +
  STORY_DURATIONS.handover; // Mn = 30.66

export const CATEGORIES_WORDS_TIMING = {
  library: [-0.1125, 0.1375] as Vec2,
  words: [0.75, 1] as Vec2,
} as const;

export const SHORTCUT_WORDS_TIMING = {
  categories: [0, 0.25] as Vec2,
  title: [0.15, 0.45] as Vec2,
} as const;

export const CUSTOMIZATION_STEPS_IN: Vec2 = [0.65, 1];

export const CATEGORIES_ITEMS: readonly CategoryItem[] = [
  { id: 'ring', label: 'Carousels', index: 0 },
  { id: 'rings', label: 'Rings', index: 1 },
  { id: 'grids', label: 'Grids', index: 2 },
  { id: 'roll', label: 'Rolls', index: 3 },
  { id: 'fields', label: 'Fields', index: 4 },
  { id: 'scale', label: 'Reveals', index: 5 },
  { id: 'trail', label: 'Trails', index: 6 },
];

export const CUSTOMIZATION_LAYOUT = {
  panel: 755 / 698,
  shot: [680.4 / 755, 2880 / 1536] as Vec2,
  corners: {
    panel: 20 / 755,
    shot: 12 / 680.4,
  },
  stage: [1037 / 2880, 152 / 1536, 726 / 2880, 1026 / 1536] as Vec4,
  track: [632 / 2880, 1400 / 1536, 1536 / 2880, 104 / 1536] as Vec4,
  rises: [0, 0.3] as Vec2,
  sets: [-2, -2 + 0.34 * (1.5 / STORY_DURATIONS.step)] as Vec2,
  takes: 0.22 * (1.5 / STORY_DURATIONS.step),
  stack: { fit: 0.86 },
  zone: { lights: [0.5, 0.9] as Vec2, goes: 0.2 },
  lays: [0.1, 0.5] as Vec2,
  lane: { card: 0.62, gap: 0.06, hold: 0.25, moves: 6 },
  zooms: [1, 1.4] as Vec2,
  fill: 0.86,
  back: [3, 3.3] as Vec2,
  backs: [
    [2.05, 2.3],
    [2.37, 2.62],
    [2.69, 2.94],
  ] as readonly Vec2[],
  push: [3.35, 3.65] as Vec2,
  rosette: { card: 0.32, out: 0.18 },
  spins: [3.55, 4.4] as Vec2,
  spin: 60,
  rests: [4.1, 4.9] as Vec2,
  walls: [4.2, 5] as Vec2,
  wall: { card: 370.8 / 1080, gap: 27 / 1080, columns: 5, rows: 5, speed: 0.5, gathers: 0.6 },
  unfills: [4.2, 4.7] as Vec2,
  deep: [7, 8.8] as Vec2,
  agents: {
    moves: 0.01,
    undeep: [0.02, 0.2] as Vec2,
    grow: [0.29, 0.42] as Vec2,
    opens: [0.36, 0.48] as Vec2,
    fades: 0.02,
    turns: [
      { types: [0.3, 0.36], sends: [0.36, 0.4], replies: [0.48, 0.5], changes: [0.5, 0.55] },
      { types: [0.52, 0.58], sends: [0.59, 0.62], replies: [0.62, 0.64], changes: [0.64, 0.7] },
      { types: [0.68, 0.74], sends: [0.75, 0.78], replies: [0.78, 0.8], changes: [0.8, 0.86] },
      { types: [0.85, 0.9], sends: [0.91, 0.94], replies: [0.94, 0.96], changes: [0.96, 0.99] },
    ] as readonly AgentTurnTiming[],
    ring: { count: 16, radius: 0.36, card: 0.17, tilt: [50, -28] as Vec2, pace: 3 },
    carousel: { count: 10, radius: 0.32, card: 0.22, tilt: 8, lift: 0.05, pace: 1.2 },
    whip: 1.8,
  },
} as const;

export const AGENTS_EDITOR_LAYOUT = {
  aspect: 1440 / 900,
  stage: [458.125 / 1440, 76 / 900, 483.75 / 1440, 645 / 900] as Vec4,
  sound: [473.125 / 1440, 76 / 900, 453.75 / 1440, 605 / 900] as Vec4,
  corner: 8 / 868,
} as const;

export const DISTORTION_MODES_ORDER: readonly DistortionMode[] = ['off', 'flare', 'prism', 'bend'];

export const DISTORTION_CONFIG = {
  looks: {
    bend: { reach: 45, smear: 18, split: 12 },
    prism: { reach: 55, smear: 30, split: 40 },
    flare: { reach: 42, smear: 44, split: 32 },
    tunnel: { reach: 45, smear: 10, split: 6 },
  },
  modes: [
    { mode: 'bend' as DistortionShaderMode, keys: [[0, 0], [0.3, 190], [0.45, 137]] as readonly Vec2[] },
    { mode: 'prism' as DistortionShaderMode, keys: [[0.45, 163], [0.54, 219], [0.62, 159]] as readonly Vec2[] },
    { mode: 'flare' as DistortionShaderMode, keys: [[0.62, 203], [0.71, 260], [0.8, 187]] as readonly Vec2[] },
    { mode: 'tunnel' as DistortionShaderMode, keys: [[0.8, 88], [0.9, 120], [1, 87]] as readonly Vec2[] },
  ],
  blends: 0.08,
  calms: [0, 0.07] as Vec2,
  dark: [0.08, 0.3] as Vec2,
  lightens: [0, 0.05] as Vec2,
  bendScale: 1.2,
  maxAmount: 300,
} as const;

const DEVICES_SCALE = 3 / STORY_DURATIONS.devices; // Vr

export const DEVICES_CONFIG = {
  clear: [0, 0.08 * DEVICES_SCALE] as Vec2,
  warp: {
    cut: 0.24 * DEVICES_SCALE,
    lead: 0.16 * DEVICES_SCALE,
    tail: 0.24 * DEVICES_SCALE,
    k: 22,
    zoom: 1.3,
  },
  shot: [0.24 * DEVICES_SCALE, 0.9333 * DEVICES_SCALE] as Vec2,
  frames: 360,
  words: [0.47 * DEVICES_SCALE, 0.57 * DEVICES_SCALE] as Vec2,
  sheet: [0.6 * DEVICES_SCALE, 0.78 * DEVICES_SCALE] as Vec2,
  phone: 1.466,
  fov: 2 * Math.atan((18 / 70) * (9 / 16)),
  alive: {
    from: [0.52 * DEVICES_SCALE, 0.6 * DEVICES_SCALE] as Vec2,
    rise: 0.015,
    period: 5,
    sway: 0.8,
    turn: 8,
    tilt: 5,
    follow: 10,
  },
  aspect: 16 / 9,
  apart: 0.55,
} as const;

const EXPORT_END_BASE = 1 + STORY_DURATIONS.last / STORY_DURATIONS.export; // ei = 1.2

export const EXPORT_CONFIG = {
  leave: [0, 0.1] as Vec2,
  enter: [0.1, 0.2] as Vec2,
  words: [0.125, 0.275] as Vec2,
  rows: [
    [0.165, 0.255],
    [0.19, 0.28],
  ] as readonly Vec2[],
  formats: {
    square: [0.355, 0.535] as Vec2,
    wide: [0.685, 0.865] as Vec2,
  },
  out: [EXPORT_END_BASE, EXPORT_END_BASE + 0.18] as Vec2,
  shrink: 0.2,
  unwords: [EXPORT_END_BASE, EXPORT_END_BASE + 0.15] as Vec2,
  unrows: [
    [EXPORT_END_BASE, EXPORT_END_BASE + 0.1],
    [EXPORT_END_BASE + 0.025, EXPORT_END_BASE + 0.125],
  ] as readonly Vec2[],
  shapes: [
    [305.94 / 544, 1],
    [439.79 / 544, 439.79 / 544],
    [535.4 / 544, 301.16 / 544],
  ] as readonly Vec2[],
  round: 20 / 544,
  ring: {
    count: 22,
    radius: 0.35,
    fill: 0.96,
    tip: 26,
    roll: -8,
    pace: 1,
  },
  shape: [POSTER_ASPECT, 1] as Vec2,
} as const;

export const PINNED_SECTIONS: readonly StorySectionMeta[] = [
  { name: 'hero', from: 0, at: 0 },
  {
    name: 'library',
    from: HERO_TIMING.scroll * HERO_WORDS_TIMING.library[0],
    at: HERO_TIMING.scroll,
    till: HERO_TIMING.scroll + STORY_DURATIONS.stays,
    back: 0,
  },
  {
    name: 'categories',
    from: HERO_TIMING.scroll + STORY_DURATIONS.stays + STORY_DURATIONS.over * CATEGORIES_WORDS_TIMING.words[0],
    at: HERO_TIMING.scroll + STORY_DURATIONS.stays + STORY_DURATIONS.over,
  },
  {
    name: 'shortcut',
    from: BOUNDARY_CATEGORIES_END + STORY_DURATIONS.shortcut * SHORTCUT_WORDS_TIMING.title[0],
    at: BOUNDARY_CATEGORIES_END + STORY_DURATIONS.shortcut / 2,
  },
  {
    name: 'customization',
    from: BOUNDARY_SHORTCUT_END,
    at: BOUNDARY_SHORTCUT_END + STORY_DURATIONS.custom,
  },
  {
    name: 'distortion',
    from: BOUNDARY_CUSTOMIZATION_END,
    at: BOUNDARY_CUSTOMIZATION_END + STORY_DURATIONS.distort * 0.32,
  },
  {
    name: 'agents',
    from: BOUNDARY_DISTORTION_END,
    at: BOUNDARY_DISTORTION_END + STORY_DURATIONS.agents * 0.26,
    till: BOUNDARY_DISTORTION_END + STORY_DURATIONS.agents * CUSTOMIZATION_LAYOUT.agents.grow[0],
  },
  {
    name: 'devices',
    from: BOUNDARY_AGENTS_END + STORY_DURATIONS.devices * DEVICES_CONFIG.warp.cut,
    at: BOUNDARY_AGENTS_END + STORY_DURATIONS.devices * DEVICES_CONFIG.words[1],
  },
  {
    name: 'export',
    from: BOUNDARY_DEVICES_END + STORY_DURATIONS.export * EXPORT_CONFIG.leave[1],
    at: BOUNDARY_DEVICES_END + STORY_DURATIONS.export * EXPORT_CONFIG.words[1],
    till: BOUNDARY_DEVICES_END + STORY_DURATIONS.export * EXPORT_CONFIG.formats.wide[1],
  },
];

const customStepAt = (stepIndex: number) =>
  BOUNDARY_SHORTCUT_END + STORY_DURATIONS.custom + stepIndex * STORY_DURATIONS.step;

/** Base slow-stretch zones (`yi` in ce-story-timeline.js). */
export const STORY_STRETCH_ZONES: readonly ScrollStretchZone[] = [
  {
    from: HERO_TIMING.scroll + STORY_DURATIONS.stays + STORY_DURATIONS.over,
    to: BOUNDARY_CATEGORIES_END,
    px: 0,
    by: 1.8,
  },
  { from: customStepAt(0), to: customStepAt(2), px: 0, by: 1.4 },
  { from: customStepAt(2), to: customStepAt(4), px: 0, by: 2.8 },
  { from: customStepAt(4), to: BOUNDARY_CUSTOMIZATION_END, px: 0, by: 1.4 },
  {
    from: BOUNDARY_DISTORTION_END + STORY_DURATIONS.agents * 0.24,
    to: BOUNDARY_DISTORTION_END + STORY_DURATIONS.agents * 0.26,
    px: 0,
    by: 4,
  },
];

// --- Scroll Bijection (rawScroll <-> base heights) ---

export function stretchZoneSpan(zone: ScrollStretchZone, unit: number): number {
  const baseSpan = (zone.to - zone.from) * (zone.by ?? 1);
  if (unit <= 0) return baseSpan;
  const pxSpan = zone.back === undefined ? zone.px / unit : (2 * zone.px) / unit + zone.back;
  return Math.max(baseSpan, pxSpan);
}

function zonePanPixels(zone: ScrollStretchZone, localRaw: number, span: number, unit: number): number {
  if (zone.px <= 0 || span <= 0) return 0;
  if (zone.back === undefined) {
    return (localRaw / span) * zone.px;
  }
  return Math.max(0, Math.min(zone.px, localRaw * unit, (span - localRaw) * unit));
}

/** Sum of extra heights added by stretch/tall zones (`Ot`). */
export function computeExtraStretchHeights(
  zones: readonly ScrollStretchZone[],
  unit: number
): number {
  return zones.reduce((acc, z) => acc + stretchZoneSpan(z, unit) - (z.to - z.from), 0);
}

/** Exact CSS `--pinned` value (51.226 on desktop without tall overflows). */
export const PINNED_SVH_TOTAL =
  (TOTAL_BASE_HEIGHTS + computeExtraStretchHeights(STORY_STRETCH_ZONES, 1)) * UNIT_HEIGHT_RATIO;

/** Exact CSS `--library` mark value (4.2 svh). */
export const LIBRARY_MARK_SVH = HERO_TIMING.scroll * UNIT_HEIGHT_RATIO;

export function getUnitHeight(innerHeight = typeof window !== 'undefined' ? window.innerHeight : 900): number {
  return UNIT_HEIGHT_RATIO * innerHeight;
}

/**
 * Forward mapping from raw scroll (in `unit` multiples) to base story `heights` + `[data-tall]` pans (`Et`).
 */
export function rawScrollToHeights(
  rawInUnits: number,
  zones: readonly ScrollStretchZone[],
  unit: number
): { heights: number; pans: number[] } {
  const pans = zones.map(() => 0);
  let offset = 0;

  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    const startRaw = zone.from + offset;
    if (rawInUnits <= startRaw) break;
    const span = stretchZoneSpan(zone, unit);
    if (rawInUnits < startRaw + span) {
      const local = rawInUnits - startRaw;
      const t = span > 0 ? local / span : 0;
      pans[i] = zonePanPixels(zone, local, span, unit);
      return {
        heights: zone.from + t * (zone.to - zone.from),
        pans,
      };
    }
    pans[i] = zone.back === undefined ? zone.px : 0;
    offset += span - (zone.to - zone.from);
  }

  return {
    heights: rawInUnits - offset,
    pans,
  };
}

/**
 * Inverse mapping from base story `heights` to raw scroll in `unit` multiples (`Dt`).
 */
export function heightsToRawScroll(
  heights: number,
  zones: readonly ScrollStretchZone[],
  unit: number
): number {
  let offset = 0;
  for (const zone of zones) {
    if (heights <= zone.from) break;
    const span = stretchZoneSpan(zone, unit);
    if (heights < zone.to) {
      const t = zone.to > zone.from ? (heights - zone.from) / (zone.to - zone.from) : 0;
      return zone.from + offset + t * span;
    }
    offset += span - (zone.to - zone.from);
  }
  return heights + offset;
}

// --- Per-Section State Evaluators ---

const SLIDE_WINDOW: Vec2 = [
  HERO_TIMING.land[1] * HERO_TIMING.scroll,
  HERO_TIMING.scroll + STORY_DURATIONS.stays + 0.05 * STORY_DURATIONS.over,
];
const SLIDE_RAMP = 0.15;
const SLIDE_CORE = HERO_TIMING.scroll * (1 - HERO_TIMING.land[1]) + 0.4 + 0.05 * STORY_DURATIONS.over;
const SLIDE_LEAD = 0.15;

export function computeLibrarySlide(heights: number): number {
  const distFromEnd = SLIDE_WINDOW[1] - heights;
  const totalSpan = SLIDE_WINDOW[1] - SLIDE_WINDOW[0];
  const clamped = clamp(distFromEnd, 0, totalSpan);

  let y: number;
  if (totalSpan <= SLIDE_CORE) {
    y = 1 - clamped / totalSpan;
  } else if (clamped <= SLIDE_LEAD) {
    y = 1 - clamped / SLIDE_CORE;
  } else {
    const r = (totalSpan - SLIDE_LEAD) / (SLIDE_CORE - SLIDE_LEAD);
    const i = (clamped - SLIDE_LEAD) / (totalSpan - SLIDE_LEAD);
    y = i >= 1 ? 0 : 1 - (SLIDE_LEAD + (SLIDE_CORE - SLIDE_LEAD) * (1 - (1 - i) ** r)) / SLIDE_CORE;
  }

  const n = clamp(y, 0, 1);
  if (n >= 1) return 1;
  const rampIntegral = (u: number) => SLIDE_RAMP * (u ** 3 - u ** 4 / 2);
  const val =
    rampIntegral(Math.min(n, SLIDE_RAMP) / SLIDE_RAMP) +
    Math.max(0, Math.min(n, 0.85) - SLIDE_RAMP) +
    (n > 0.85 ? SLIDE_RAMP / 2 - rampIntegral((1 - n) / SLIDE_RAMP) : 0);
  return val / 0.85;
}

export function computeBaseProgress(heights: number): {
  progress: number;
  slide: number;
  over: number;
  pick: number;
} {
  const afterHero = Math.max(0, heights - HERO_TIMING.scroll);
  return {
    progress: clamp(heights / HERO_TIMING.scroll, 0, 1),
    slide: computeLibrarySlide(heights),
    over: clamp((afterHero - STORY_DURATIONS.stays) / STORY_DURATIONS.over, 0, 1),
    pick: (afterHero - STORY_DURATIONS.stays - STORY_DURATIONS.over) / STORY_DURATIONS.each,
  };
}

export function snapCategoryWithHysteresis(pick: number, prevOn: number): number {
  let n = clamp(prevOn, 0, 6);
  while (n < 6 && pick >= n + 1) n++;
  while (n > 0 && pick < n - STORY_DURATIONS.back) n--;
  return n;
}

export function snapCustomizationStep(step: number, prevStep: number): number {
  let n = clamp(prevStep, 0, 3);
  while (n < 3 && step >= n + 1) n++;
  while (n > 0 && step < n - STORY_DURATIONS.back) n--;
  return n;
}

export function computeShortcutProgress(heights: number): number {
  return clamp((heights - BOUNDARY_CATEGORIES_END) / STORY_DURATIONS.shortcut, 0, 1);
}

export function computeCustomizationSwatchProgress(step: number): number {
  return CUSTOMIZATION_LAYOUT.backs.reduce(
    (sum, range) => sum + quintic(rangeProgress(step, range)),
    0
  );
}

export function computeCustomizationState(heights: number, prevActiveStep = 0): CustomizationState {
  const comes = clamp((heights - BOUNDARY_SHORTCUT_END) / STORY_DURATIONS.custom, 0, 1);
  const step = (heights - BOUNDARY_SHORTCUT_END - STORY_DURATIONS.custom) / STORY_DURATIONS.step;
  return {
    comes,
    step,
    activeStep: snapCustomizationStep(step, prevActiveStep),
    swatchProgress: computeCustomizationSwatchProgress(step),
  };
}

export function agentsProgressToCustomStep(agentProgress: number): number {
  return (
    4 +
    (STORY_DURATIONS.wall + STORY_DURATIONS.distort + agentProgress * STORY_DURATIONS.agents) /
      STORY_DURATIONS.step
  );
}

export function computeAgentsProgress(heights: number): number {
  return clamp((heights - BOUNDARY_DISTORTION_END) / STORY_DURATIONS.agents, 0, 1);
}

// --- Customization & Agents Editor Rect Projection (`Nr` / `jr` / `Mr` / `Ar`) ---

function rectCenter(r: Rect): Vec2 {
  return [r.left + r.width / 2, r.top + r.height / 2];
}

function rectFromCenter([cx, cy]: Vec2, width: number, height: number): Rect {
  return { left: cx - width / 2, top: cy - height / 2, width, height };
}

function lerpRect(a: Rect, b: Rect, t: number): Rect {
  return {
    left: lerp(a.left, b.left, t),
    top: lerp(a.top, b.top, t),
    width: lerp(a.width, b.width, t),
    height: lerp(a.height, b.height, t),
  };
}

function subRect(parent: Rect, [x, y, w, h]: Vec4): Rect {
  return {
    left: parent.left + x * parent.width,
    top: parent.top + y * parent.height,
    width: w * parent.width,
    height: h * parent.height,
  };
}

export function interpolatePanelAnchor(
  panel: Rect,
  later: Rect,
  step: number,
  agents?: AgentsAnchorRects | null
): Rect {
  if (agents && step >= agentsProgressToCustomStep(CUSTOMIZATION_LAYOUT.agents.moves)) {
    return agents.panel;
  }
  const t = quintic(rangeProgress(step, CUSTOMIZATION_LAYOUT.rests));
  return lerpRect(panel, later, t);
}

export interface CustomizationProjectedRects {
  panel: Rect;
  shot: Rect;
  stage: Rect;
  track: Rect;
  covered: boolean;
  rounded: number;
  corner: number;
}

export function computeCustomizationLayoutRects(
  viewport: ViewportSize,
  panelRect: Rect,
  comes: number,
  step: number,
  agents?: AgentsAnchorRects | null
): CustomizationProjectedRects {
  const a = CUSTOMIZATION_LAYOUT;
  const down = (1 - quintic(rangeProgress(comes, a.rises))) * (viewport.height - panelRect.top + 24);
  const inAgents = Boolean(agents && step >= agentsProgressToCustomStep(a.agents.moves));
  const shotAspect = inAgents ? AGENTS_EDITOR_LAYOUT.aspect : a.shot[1];
  const stageSpec = inAgents ? AGENTS_EDITOR_LAYOUT.stage : a.stage;
  const baseCorner = inAgents ? AGENTS_EDITOR_LAYOUT.corner : a.corners.shot;

  const shotW = a.shot[0] * panelRect.width;
  const shotBase = rectFromCenter(rectCenter(panelRect), shotW, shotW / shotAspect);
  const stageBase = subRect(shotBase, stageSpec);

  const u = (a.fill * panelRect.height) / stageBase.height;
  const [stageCx, stageCy] = rectCenter(stageBase);
  const [panelCx, panelCy] = rectCenter(panelRect);
  const h = u > 1 ? clamp((panelRect.height / shotBase.height - 1) / (u - 1), 0, 1) : 0;
  const backT = quintic(rangeProgress(step, a.back)) * (1 - quintic(rangeProgress(step, a.rests)));
  const near =
    quintic(rangeProgress(step, a.zooms)) *
    (1 - (1 - h) * quintic(rangeProgress(step, a.back))) *
    (1 - quintic(rangeProgress(step, a.rests)));
  const vOff = panelCy - (lerp(stageCy, panelCy, h) + (rectCenter(shotBase)[1] - stageCy) * lerp(1, u, h));
  const fullScale = Math.max(viewport.width / stageBase.width, viewport.height / stageBase.height);
  const undeepRange: Vec2 = [
    agentsProgressToCustomStep(a.agents.undeep[0]),
    agentsProgressToCustomStep(a.agents.undeep[1]),
  ];
  const deepZoom =
    fullScale **
    (quintic(rangeProgress(step, a.deep)) * (1 - quintic(rangeProgress(step, undeepRange))));
  const [pivotX, pivotY]: Vec2 = [
    fullScale === 1 ? stageCx : (viewport.width / 2 - stageCx * fullScale) / (1 - fullScale),
    fullScale === 1 ? stageCy : (viewport.height / 2 - stageCy * fullScale) / (1 - fullScale),
  ];
  const applyDeep = ([px, py]: Vec2): Vec2 => [
    pivotX + (px - pivotX) * deepZoom,
    pivotY + (py - pivotY) * deepZoom,
  ];

  const growRange: Vec2 = [
    agentsProgressToCustomStep(a.agents.grow[0]),
    agentsProgressToCustomStep(a.agents.grow[1]),
  ];
  const growT = agents ? quintic(rangeProgress(step, growRange)) : 0;
  const [shotCx, shotCy] = rectCenter(shotBase);
  const [agentShotCx, agentShotCy] = agents ? rectCenter(agents.shot) : [shotCx, shotCy];
  const growScale = lerp(1, agents ? agents.shot.width / shotBase.width : 1, growT);
  const [gCx, gCy] = [lerp(shotCx, agentShotCx, growT), lerp(shotCy, agentShotCy, growT)];
  const totalScale = lerp(1, u, near) * deepZoom * growScale;
  const [pX, pY] = applyDeep([
    lerp(stageCx, panelCx, near),
    lerp(stageCy, panelCy, near) + vOff * backT + down,
  ]);
  const [mappedCx, mappedCy] = [
    gCx + (pX - shotCx) * growScale,
    gCy + (pY - shotCy) * growScale,
  ];

  const mapPoint = ([px, py]: Vec2): Vec2 => [
    mappedCx + (px - stageCx) * totalScale,
    mappedCy + (py - stageCy) * totalScale,
  ];
  const mapRect = (r: Rect): Rect =>
    rectFromCenter(mapPoint(rectCenter(r)), r.width * totalScale, r.height * totalScale);

  const trackBase = subRect(shotBase, a.track);

  // Late Agents expansion phase
  if (agents && step >= agentsProgressToCustomStep(a.agents.opens[0])) {
    const opensRange: Vec2 = [
      agentsProgressToCustomStep(a.agents.opens[0]),
      agentsProgressToCustomStep(a.agents.opens[1]),
    ];
    const openT = quintic(rangeProgress(step, opensRange));
    const grownShot = lerpRect(shotBase, agents.shot, growT);
    const grownFrame = lerpRect(agents.panel, agents.frame, growT);
    const picture = lerpRect(grownShot, agents.picture, openT);

    const padL = grownShot.left - grownFrame.left;
    const padT = grownShot.top - grownFrame.top;
    const padR = grownFrame.left + grownFrame.width - (grownShot.left + grownShot.width);
    const padB = grownFrame.top + grownFrame.height - (grownShot.top + grownShot.height);
    const latePanel: Rect = {
      left: picture.left - padL * (1 - openT),
      top: picture.top - padT * (1 - openT),
      width: picture.width + (padL + padR) * (1 - openT),
      height: picture.height + (padT + padB) * (1 - openT),
    };

    const soundTurn = a.agents.turns[3].changes;
    const soundRange: Vec2 = [
      agentsProgressToCustomStep(soundTurn[0] + a.agents.fades),
      agentsProgressToCustomStep(soundTurn[1]),
    ];
    const soundT = quintic(rangeProgress(step, soundRange));
    const stageVec: Vec4 = [
      lerp(AGENTS_EDITOR_LAYOUT.stage[0], AGENTS_EDITOR_LAYOUT.sound[0], soundT),
      lerp(AGENTS_EDITOR_LAYOUT.stage[1], AGENTS_EDITOR_LAYOUT.sound[1], soundT),
      lerp(AGENTS_EDITOR_LAYOUT.stage[2], AGENTS_EDITOR_LAYOUT.sound[2], soundT),
      lerp(AGENTS_EDITOR_LAYOUT.stage[3], AGENTS_EDITOR_LAYOUT.sound[3], soundT),
    ];
    const lateStage = subRect(picture, stageVec);
    const lateScale = lateStage.height / stageBase.height;
    const [lsCx, lsCy] = rectCenter(lateStage);
    const lateMapRect = (r: Rect): Rect => {
      const [rx, ry] = rectCenter(r);
      return rectFromCenter(
        [lsCx + (rx - stageCx) * lateScale, lsCy + (ry - stageCy) * lateScale],
        r.width * lateScale,
        r.height * lateScale
      );
    };

    return {
      panel: latePanel,
      shot: picture,
      stage: lateStage,
      track: lateMapRect(trackBase),
      covered: openT >= 1,
      rounded: lerp(a.corners.panel * grownFrame.width, AGENTS_EDITOR_LAYOUT.corner * picture.width, openT),
      corner: AGENTS_EDITOR_LAYOUT.corner,
    };
  }

  const shiftedPanel: Rect = { ...panelRect, top: panelRect.top + down };
  const deepPanel = rectFromCenter(
    applyDeep(rectCenter(shiftedPanel)),
    shiftedPanel.width * deepZoom,
    shiftedPanel.height * deepZoom
  );
  const panelOut = agents && growT > 0 ? lerpRect(deepPanel, agents.frame, growT) : deepPanel;

  return {
    panel: panelOut,
    shot: mapRect(shotBase),
    stage: mapRect(stageBase),
    track: mapRect(trackBase),
    covered: false,
    rounded: a.corners.panel * panelOut.width,
    corner: baseCorner,
  };
}

// --- Distortion Evaluator (`bv` + `xv`) ---

function evalKeyframes(keys: readonly Vec2[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [prev, next] = [keys[i - 1], keys[i]];
    if (t <= next[0]) {
      return lerp(prev[1], next[1], quintic((t - prev[0]) / (next[0] - prev[0])));
    }
  }
  return keys[keys.length - 1][1];
}

export function computeDistortionState(heights: number): DistortionState {
  const progress = clamp((heights - BOUNDARY_CUSTOMIZATION_END) / STORY_DURATIONS.distort, 0, 1);
  const agentP = computeAgentsProgress(heights);
  const lightens = rangeProgress(agentP, DISTORTION_CONFIG.lightens);
  const calmFactor = 1 - quintic(rangeProgress(agentP, DISTORTION_CONFIG.calms));

  const look: DistortionLook = {
    bend: [0, 0, 0],
    prism: [0, 0, 0],
    flare: [0, 0, 0],
    tunnel: [0, 0, 0],
  };

  const modes = DISTORTION_CONFIG.modes;
  const weights = modes.map((entry, idx) => {
    const start = idx === 0 ? -Infinity : entry.keys[0][0];
    const next = modes[idx + 1];
    const end = next ? next.keys[0][0] : Infinity;
    const enter = idx === 0 ? 1 : quintic((progress - start + DISTORTION_CONFIG.blends / 2) / DISTORTION_CONFIG.blends);
    const leave = next ? quintic((progress - end + DISTORTION_CONFIG.blends / 2) / DISTORTION_CONFIG.blends) : 0;
    return enter * (1 - leave);
  });

  let modeIndex = 0;
  let amount = 0;

  for (let i = 0; i < modes.length; i++) {
    const w = weights[i];
    const entry = modes[i];
    const val = evalKeyframes(entry.keys, progress);
    const { reach, smear, split } = DISTORTION_CONFIG.looks[entry.mode];
    const strength =
      entry.mode === 'bend' || entry.mode === 'tunnel'
        ? (val / 100) * DISTORTION_CONFIG.bendScale
        : val / 100;
    const ray =
      ((smear + split) / 1080) *
      (entry.mode === 'prism' ? val / 100 : Math.min(1, val / 100));

    look[entry.mode] = [strength * w * calmFactor, (reach / 100) * calmFactor, ray * w * calmFactor];
    const uiMode: DistortionMode = entry.mode === 'tunnel' ? 'bend' : entry.mode;
    modeIndex += w * DISTORTION_MODES_ORDER.indexOf(uiMode);
    amount += w * val;
  }

  return {
    progress,
    lightens,
    mode: modeIndex,
    amount: progress <= 0 ? 0 : amount,
    look,
    scrimOpacity: 0.2 * rangeProgress(progress, DISTORTION_CONFIG.dark) * (1 - lightens),
  };
}

// --- Agents Evaluator ---

export interface AgentsComputedState {
  progress: number;
  devicesClear: number;
  visible: boolean;
  open: number;
  late: number;
  chatCome: number;
  wordsFadeOut: number;
  stage: AgentStage;
  activeTurnIndex: number;
}

export function computeAgentsState(heights: number): AgentsComputedState {
  const progress = computeAgentsProgress(heights);
  const devProgress = computeDevicesProgress(heights);
  const devicesClear = quintic(rangeProgress(devProgress, DEVICES_CONFIG.clear));
  const open = quintic(rangeProgress(progress, CUSTOMIZATION_LAYOUT.agents.grow));
  const late = quintic(rangeProgress(progress, CUSTOMIZATION_LAYOUT.agents.opens));
  const chatCome = quintic(rangeProgress(progress, [0.17, 0.24]));
  const wordsFadeOut = quintic(rangeProgress(progress, [0.38, 0.45]));
  const turns = CUSTOMIZATION_LAYOUT.agents.turns;

  let activeTurnIndex = -1;
  for (let i = 0; i < turns.length; i++) {
    if (progress >= turns[i].types[0]) activeTurnIndex = i;
  }

  let stage: AgentStage = 'intro';
  if (devicesClear > 0) stage = 'leaving';
  else if (activeTurnIndex >= 0) stage = `turn-${activeTurnIndex}` as AgentStage;
  else if (open > 0) stage = 'growing';

  return {
    progress,
    devicesClear,
    visible: progress > 0 && devicesClear < 1,
    open,
    late,
    chatCome,
    wordsFadeOut,
    stage,
    activeTurnIndex,
  };
}

// --- Devices Evaluator (`Xr`, `$r`) ---

const DEG = Math.PI / 180;
const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;
const easeOutSine = (t: number) => Math.sin((t * Math.PI) / 2);
const easeInCubic = (t: number) => t ** 3;

function evalFrameRange(
  frame: number,
  startFrame: number,
  endFrame: number,
  fromVal: number,
  toVal: number,
  ease: (t: number) => number
): number {
  return lerp(fromVal, toVal, ease(clamp((frame - startFrame) / (endFrame - startFrame), 0, 1)));
}

export function computeDevicesProgress(heights: number): number {
  return clamp((heights - BOUNDARY_AGENTS_END) / STORY_DURATIONS.devices, 0, 1);
}

export function computeDevicesWarp(devProgress: number): { k: number; z: number } {
  const { cut, lead, tail, k, zoom } = DEVICES_CONFIG.warp;
  if (devProgress < cut - lead || devProgress >= cut + tail) {
    return { k: 0, z: 1 };
  }
  if (devProgress < cut) {
    const t = (devProgress - (cut - lead)) / lead;
    return { k: k * t ** 4, z: 1 + zoom * t ** 2.6 };
  }
  const t = (devProgress - cut) / tail;
  return { k: k * (1 - t) ** 4.2, z: 1 + 0.1 * (1 - t) ** 3 };
}

export function computeDevicesState(
  heights: number,
  viewport: ViewportSize,
  phoneRect: Rect | null
): DevicesState {
  const progress = computeDevicesProgress(heights);
  const warp = computeDevicesWarp(progress);
  const r = DEVICES_CONFIG;
  const frame = 1 + (r.frames - 1) * rangeProgress(progress, r.shot);

  const safePhone = phoneRect ?? {
    left: viewport.width * 0.4,
    top: viewport.height * 0.1,
    width: viewport.height * 0.8 * (303 / 616),
    height: viewport.height * 0.8,
  };

  const targetDist =
    (r.phone * viewport.height) / (2 * Math.tan(r.fov / 2) * Math.max(1, safePhone.height));
  const worldPerPx = (2 * targetDist * Math.tan(r.fov / 2)) / Math.max(1, viewport.height);
  const targetX = (safePhone.left + safePhone.width / 2 - viewport.width / 2) * worldPerPx;
  const targetY = -(safePhone.top + safePhone.height / 2 - viewport.height / 2) * worldPerPx;

  const focusT = cubicInOut(clamp((frame - 76) / 94, 0, 1));
  const distance =
    frame < 76
      ? evalFrameRange(frame, 1, 76, 8.8, 8.2, (t) => t)
      : lerp(8.2, targetDist, focusT);

  const centerPhone: PhonePose = {
    x: targetX * focusT,
    y: targetY * focusT,
    z: 0,
    turn: evalFrameRange(frame, 1, 158, -520 * DEG, 0, easeOutQuart),
    tilt: evalFrameRange(frame, 1, 158, 10 * DEG, 0, easeOutQuart),
    lean: 0,
  };

  const aspectSpread = clamp(viewport.width / Math.max(1, viewport.height) / r.aspect, r.apart, 1);
  const buildSidePhone = (startX: number, leanDeg: number, endTurnDeg: number, exitX: number): PhonePose => {
    const peelT = easeInCubic(clamp((frame - 72) / 78, 0, 1));
    return {
      x: lerp(startX * aspectSpread, exitX, peelT),
      y: 0,
      z: -lerp(0.35, 1.2, peelT),
      turn: evalFrameRange(frame, 1, 240, (endTurnDeg - 470) * DEG, endTurnDeg * DEG, easeOutSine),
      tilt: evalFrameRange(frame, 1, 240, 8 * DEG, 4 * DEG, easeOutSine),
      lean: leanDeg * DEG,
    };
  };

  return {
    progress,
    distance,
    phones: [
      centerPhone,
      buildSidePhone(-1.28, -5, 120, -4.6),
      buildSidePhone(1.28, 6, 300, 4.6),
    ],
    sheet: cubicInOut(rangeProgress(progress, r.sheet)),
    warp,
  };
}

// --- Export Evaluator (`zn`, `ui`, `di`, `fi`, `ci`, `si`) ---

export function computeExportProgress(heights: number): number {
  return Math.max(0, (heights - BOUNDARY_DEVICES_END) / STORY_DURATIONS.export);
}

export function computeExportPhoneLeaveTurn(exportProgress: number): number {
  const t = rangeProgress(exportProgress, EXPORT_CONFIG.leave);
  return (Math.PI / 2) * t * t;
}

export function computeExportFrameEnterTurn(exportProgress: number): number {
  const t = 1 - rangeProgress(exportProgress, EXPORT_CONFIG.enter);
  return -(Math.PI / 2) * t * t;
}

export function computeExportTargets(exportProgress: number): ExportJellyState {
  const f =
    hermite(rangeProgress(exportProgress, EXPORT_CONFIG.formats.square)) +
    hermite(rangeProgress(exportProgress, EXPORT_CONFIG.formats.wide));
  const out = hermite(rangeProgress(exportProgress, EXPORT_CONFIG.out));
  return { f, out };
}

export function computeExportShapeRatio(f: number): Vec2 {
  const idx = clamp(Math.floor(f), 0, 1);
  const a = EXPORT_CONFIG.shapes[idx];
  const b = EXPORT_CONFIG.shapes[idx + 1];
  const frac = f - idx;
  return [lerp(a[0], b[0], frac), lerp(a[1], b[1], frac)];
}

export interface ExportComputedState {
  progress: number;
  visible: boolean;
  wordsOpacity: number;
  frameScale: number;
  holeWidthRatio: number;
  holeHeightRatio: number;
  aspectSwitchIndex: number;
  rowOpacities: [number, number];
  rowTranslateY: [number, number];
}

const ASPECT_OPTION_STOPS = [2, 3, 5] as const; // 9:16 -> 1:1 -> 16:9 inside [3:4, 4:5, 9:16, 1:1, 4:3, 16:9]

export function computeExportState(heights: number, jelly: ExportJellyState): ExportComputedState {
  const progress = computeExportProgress(heights);
  const targets = computeExportTargets(progress);
  const remain = clamp(1 - targets.out, 0, 1);
  const visible = progress >= EXPORT_CONFIG.enter[0] && (progress < EXPORT_CONFIG.out[0] || remain > 0.002);

  const [wRatio, hRatio] = computeExportShapeRatio(jelly.f);
  const enterTurn = computeExportFrameEnterTurn(progress);
  const holeWidthRatio = wRatio * Math.abs(Math.cos(enterTurn));
  const holeHeightRatio = hRatio;

  const fIdx = clamp(Math.floor(jelly.f), 0, 1);
  const aspectSwitchIndex =
    ASPECT_OPTION_STOPS[fIdx] +
    (ASPECT_OPTION_STOPS[fIdx + 1] - ASPECT_OPTION_STOPS[fIdx]) * (jelly.f - fIdx);

  const r0In = hermite(rangeProgress(progress, EXPORT_CONFIG.rows[0]));
  const r0Out = hermite(rangeProgress(progress, EXPORT_CONFIG.unrows[0]));
  const r1In = hermite(rangeProgress(progress, EXPORT_CONFIG.rows[1]));
  const r1Out = hermite(rangeProgress(progress, EXPORT_CONFIG.unrows[1]));

  return {
    progress,
    visible,
    wordsOpacity: rangeProgress(progress, EXPORT_CONFIG.words) * remain,
    frameScale: 1 - EXPORT_CONFIG.shrink * jelly.out,
    holeWidthRatio,
    holeHeightRatio,
    aspectSwitchIndex,
    rowOpacities: [r0In * (1 - r0Out), r1In * (1 - r1Out)],
    rowTranslateY: [(1 - r0In) * 60 - r0Out * 40, (1 - r1In) * 60 - r1Out * 40],
  };
}

// --- Active Section & Unified StoryFrame ---

export function computeActiveSectionIndex(heights: number): number {
  let active = 0;
  for (let i = 0; i < PINNED_SECTIONS.length; i++) {
    if (heights >= PINNED_SECTIONS[i].from) active = i;
  }
  return active;
}

export function createEmptyAnchors(): StoryAnchorRects {
  return {
    wall: null,
    field: null,
    panel: null,
    later: null,
    agents: null,
    phone: null,
    stage: null,
    start: null,
  };
}

export function computeStoryFrame(
  heights: number,
  prevFrame: StoryFrame | null,
  anchors: StoryAnchorRects
): StoryFrame {
  const base = computeBaseProgress(heights);
  const pick = Math.min(base.pick, 7);
  const on = snapCategoryWithHysteresis(pick, prevFrame?.on ?? 0);
  const activeSectionIndex = computeActiveSectionIndex(heights);
  const activeSection: PinnedSectionName = PINNED_SECTIONS[activeSectionIndex]?.name ?? 'hero';

  return {
    heights,
    progress: base.progress,
    over: base.over,
    pick,
    on,
    slide: base.slide,
    activeSectionIndex,
    activeSection,
    jelly: prevFrame?.jelly ?? { f: 0, out: 0 },
    anchors,
  };
}

/** Smoothly evaluates Hero freeze factor (1 at scroll=0 -> 0 at progress=0.04). */
export function computeHeroFreeze(progress: number): number {
  return 1 - smoothstep(HERO_TIMING.freeze[0], HERO_TIMING.freeze[1], progress);
}

/** Target base heights for clicking category `index` (0..6). */
export function getCategoryTargetHeights(index: number): number {
  const clamped = clamp(index, 0, 6);
  return (
    HERO_TIMING.scroll +
    STORY_DURATIONS.stays +
    STORY_DURATIONS.over +
    (clamped + 0.5) * STORY_DURATIONS.each
  );
}

/** Target base heights for clicking customization step/swatch offset. */
export function getCustomizationTargetHeights(stepOffset: number): number {
  return BOUNDARY_SHORTCUT_END + STORY_DURATIONS.custom + stepOffset * STORY_DURATIONS.step;
}

/** Exact customization step offset for clicking swatch index (0=black, 1=cream, 2=purple, 3=red). */
export function getCustomizationSwatchTargetOffset(swatchIndex: number): number {
  const eps = 0.03;
  if (swatchIndex <= 0) return CUSTOMIZATION_LAYOUT.backs[0][0] - eps;
  const prev = CUSTOMIZATION_LAYOUT.backs[clamp(swatchIndex - 1, 0, 2)];
  return prev[1] + eps;
}
