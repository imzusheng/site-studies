import type {
  CardDrumState,
  CardPose,
  LensState,
  PointerState,
  Quat,
  Rect,
  Vec2,
  Vec3,
  ViewportSize,
} from '../../types/story';

// ============================================================================
// Core Scene & Timeline Constants (verbatim from premotio.com forensics)
// ============================================================================

export const FOCAL = 1000; // V / Xt
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // Zt / ge
export const RAIL_EXP = 0.6; // Qt / oe
export const RAIL_OFF = 0.35; // $t / ft
export const RING_MAG = 0.55; // en / ve
export const NEAR_RANGE: Vec2 = [0.7, 1.2]; // tn / be
export const TORUS_ANGLE = (50 * Math.PI) / 180; // nn / B
export const CARD_ASPECT = 720 / 1019; // rn

export const HERO_TIMING = {
  scroll: 3,
  freeze: [0, 0.04] as Vec2,
  lens: [0, 0.2] as Vec2,
  carousel: [0.04, 0.34] as Vec2,
  land: [0.42, 0.94] as Vec2,
  fly: 0.16,
  mask: [0.7, 0.97] as Vec2,
};

export const HERO_WORDS = {
  hero: [0.03, 0.17] as Vec2,
  library: [HERO_TIMING.mask[0] + 0.1, HERO_TIMING.mask[1]] as Vec2,
};

export const HERO_LAND_LAUNCH = HERO_TIMING.land[1] - HERO_TIMING.fly; // ir / R = 0.78

export const TIMING_K = {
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
  handover: 0.1 + 0.16,
};

export const H_SHORTCUT_START = HERO_TIMING.scroll + TIMING_K.stays + TIMING_K.over + 7 * TIMING_K.each; // En = 9.82
export const H_CUSTOM_START = H_SHORTCUT_START + TIMING_K.shortcut; // Dn = 11.77
export const H_DISTORT_START = H_CUSTOM_START + TIMING_K.custom + 4 * TIMING_K.step + TIMING_K.wall; // On = 16.27
export const H_AGENTS_START = H_DISTORT_START + TIMING_K.distort; // kn = 19.27
export const H_DEVICES_START = H_AGENTS_START + TIMING_K.agents; // An = 24.77
export const H_EXPORT_START = H_DEVICES_START + TIMING_K.devices; // jn = 27.76

export const OVER_START_OFFSET = 0.025; // Hn / tt

export const PAPER_BAKE_CFG = {
  pace: 1,
  steps: 200,
  fade: 0.15,
};

export const SLIDE_RANGE: Vec2 = [
  HERO_TIMING.land[1] * HERO_TIMING.scroll,
  HERO_TIMING.scroll + TIMING_K.stays + 0.05 * TIMING_K.over,
]; // Gn / Ue

const SLIDE_RAMP = 0.15; // Kn
const SLIDE_REF = HERO_TIMING.scroll * (1 - HERO_TIMING.land[1]) + 0.4 + 0.05 * TIMING_K.over; // qn
const SLIDE_HOLD = 0.15; // Jn

export const CUSTOM_TEXTURES = [
  'panel-dark',
  'shot',
  'black',
  'drop',
  'drop-lit',
  'cream',
  'purple',
  'red',
  'editor-2',
  'editor-3',
  'editor-4',
  'editor-5',
  'editor-6',
] as const;

export const CUSTOM_TEX_INDEX: Record<string, number> = Object.fromEntries(
  CUSTOM_TEXTURES.map((name, i) => [name, 9 + i]),
);

// ============================================================================
// Scalar, Vector & Quaternion Math
// ============================================================================

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function remap(v: number, range: Vec2): number {
  return clamp((v - range[0]) / (range[1] - range[0]), 0, 1);
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export function easeInOutCubicRange(v: number, range: Vec2): number {
  return easeInOutCubic((v - range[0]) / (range[1] - range[0]));
}

export function quintic(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (6 * x - 15) + 10);
}

export function septic(t: number): number {
  const x = clamp(t, 0, 1);
  return x ** 4 * (35 - 84 * x + 70 * x * x - 20 * x ** 3);
}

export function heroFreezeFactor(progress: number): number {
  return 1 - smoothstep(HERO_TIMING.freeze[0], HERO_TIMING.freeze[1], progress);
}

function slideRaw(d: number): number {
  const total = SLIDE_RANGE[1] - SLIDE_RANGE[0];
  const n = clamp(d, 0, total);
  if (total <= SLIDE_REF) return 1 - n / total;
  if (n <= SLIDE_HOLD) return 1 - n / SLIDE_REF;
  const r = (total - SLIDE_HOLD) / (SLIDE_REF - SLIDE_HOLD);
  const i = (n - SLIDE_HOLD) / (total - SLIDE_HOLD);
  return i >= 1 ? 0 : 1 - (SLIDE_HOLD + (SLIDE_REF - SLIDE_HOLD) * (1 - (1 - i) ** r)) / SLIDE_REF;
}

function slideEase(x: number): number {
  const t = SLIDE_RAMP;
  const n = clamp(x, 0, 1);
  const ramp = (u: number) => t * (u ** 3 - (u ** 4) / 2);
  const val =
    ramp(Math.min(n, t) / t) +
    Math.max(0, Math.min(n, 0.85) - t) +
    (n > 0.85 ? t / 2 - ramp((1 - n) / t) : 0);
  return n >= 1 ? 1 : val / 0.85;
}

export function evalStoryBasic(heights: number): {
  progress: number;
  slide: number;
  over: number;
  pick: number;
} {
  const afterHero = Math.max(0, heights - HERO_TIMING.scroll);
  return {
    progress: clamp(heights / HERO_TIMING.scroll, 0, 1),
    slide: slideEase(slideRaw(SLIDE_RANGE[1] - heights)),
    over: clamp((afterHero - TIMING_K.stays) / TIMING_K.over, 0, 1),
    pick: (afterHero - TIMING_K.stays - TIMING_K.over) / TIMING_K.each,
  };
}

export function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 1831565813) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function convexHull2D(points: Vec2[]): Vec2[] {
  const cross = (a: Vec2, b: Vec2, c: Vec2) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const build = (pts: Vec2[]) => {
    const out: Vec2[] = [];
    for (const p of pts) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) {
        out.pop();
      }
      out.push(p);
    }
    return out;
  };
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const rev = [...sorted].reverse();
  return [...build(sorted).slice(0, -1), ...build(rev).slice(0, -1)];
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function scale3(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

export function norm3(v: Vec3): Vec3 {
  return scale3(v, 1 / Math.max(1e-12, Math.sqrt(dot3(v, v))));
}

export function qMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function qNorm(q: Quat): Quat {
  const h = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / h, q[1] / h, q[2] / h, q[3] / h];
}

export function qRot(q: Quat, v: Vec3): Vec3 {
  const qv: Vec3 = [q[0], q[1], q[2]];
  const t = scale3(cross3(qv, v), 2);
  const u = cross3(qv, t);
  return [v[0] + q[3] * t[0] + u[0], v[1] + q[3] * t[1] + u[1], v[2] + q[3] * t[2] + u[2]];
}

export function qEuler(rx: number, ry: number, rz: number): Quat {
  const cx = Math.cos(rx / 2);
  const cy = Math.cos(ry / 2);
  const cz = Math.cos(rz / 2);
  const sx = Math.sin(rx / 2);
  const sy = Math.sin(ry / 2);
  const sz = Math.sin(rz / 2);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

export function qAxisAngle(v: Vec3): Quat {
  const len = Math.sqrt(dot3(v, v));
  if (len < 1e-9) return [0, 0, 0, 1];
  const s = Math.sin(len / 2) / len;
  return [v[0] * s, v[1] * s, v[2] * s, Math.cos(len / 2)];
}

export function qNlerp(a: Quat, b: Quat, t: number): Quat {
  const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qNorm([
    a[0] * (1 - t) + b[0] * sign * t,
    a[1] * (1 - t) + b[1] * sign * t,
    a[2] * (1 - t) + b[2] * sign * t,
    a[3] * (1 - t) + b[3] * sign * t,
  ]);
}

export function qSlerp(a: Quat, b: Quat, t: number): Quat {
  const angle = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], -1, 1));
  if (Math.sin(angle) < 1e-6) {
    return qNorm([
      a[0] * (1 - t) + b[0] * t,
      a[1] * (1 - t) + b[1] * t,
      a[2] * (1 - t) + b[2] * t,
      a[3] * (1 - t) + b[3] * t,
    ]);
  }
  const s0 = Math.sin((1 - t) * angle) / Math.sin(angle);
  const s1 = Math.sin(t * angle) / Math.sin(angle);
  return [
    a[0] * s0 + b[0] * s1,
    a[1] * s0 + b[1] * s1,
    a[2] * s0 + b[2] * s1,
    a[3] * s0 + b[3] * s1,
  ];
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function wrapHalfAngle(a: number): number {
  return Math.atan2(Math.sin(2 * a), Math.cos(2 * a)) / 2;
}

export function angleDiff(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

// ============================================================================
// Drum Geometry & Card Pose Helpers
// ============================================================================

export function drumProfile(y: number, flat: number, radius: number): Vec3 {
  const over = Math.abs(y) - flat;
  if (over <= 0) return [y, 0, 0];
  const turn = Math.min(over / radius, Math.PI / 2);
  return [
    Math.sign(y) * (flat + radius * Math.sin(turn)),
    -radius * (1 - Math.cos(turn)),
    Math.sign(y) * turn,
  ];
}

export function drumOffset(drum: CardDrumState, dy: number): Vec2 {
  const [m0, m1, m2] = drumProfile(drum.middle, drum.flat, drum.radius);
  const [p0, p1] = drumProfile(drum.middle + dy, drum.flat, drum.radius);
  const s = p0 - m0;
  const c = p1 - m1;
  const cos = Math.cos(m2);
  const sin = Math.sin(m2);
  return [lerp(dy, s * cos - c * sin, drum.weight), lerp(0, s * sin + c * cos, drum.weight)];
}

export function makeCard(
  key: number,
  picture: number,
  at: Vec3,
  q: Quat,
  size: number,
): CardPose {
  return {
    key,
    picture,
    at,
    q,
    size,
    bend: 0,
    axis: 0,
    flutter: 0,
    phase: 0,
    corner: 0,
    clip: 0,
    haze: 0,
    shape: null,
    tube: null,
  };
}

export interface HeroSheetPose {
  n: number;
  picture: number;
  m: number;
  wrapped: boolean;
  s: number;
  toward: number;
  angle: number;
  roll: number;
  phase: number;
  axis: number;
  pushed: Vec2;
  shows?: number;
  x: number;
  y: number;
  q: Quat;
  bend: number;
  flutter: number;
}

export function sheetToCard(sheet: HeroSheetPose, cardSize: number): CardPose {
  const base = makeCard(
    sheet.n,
    sheet.picture,
    [sheet.x / sheet.m, -sheet.y / sheet.m, FOCAL - FOCAL / sheet.m],
    sheet.q,
    cardSize,
  );
  base.bend = sheet.bend;
  base.axis = sheet.axis;
  base.flutter = sheet.flutter;
  base.phase = sheet.phase;
  if (sheet.shows !== undefined) base.shows = sheet.shows;
  if (sheet.toward < 1) {
    base.tube = {
      along: sheet.s,
      heading: sheet.angle,
      roll: sheet.roll,
      size: cardSize,
      pushed: [sheet.pushed[0] / sheet.m, -sheet.pushed[1] / sheet.m],
      toward: sheet.toward,
    };
  }
  return base;
}

export function lerpCard(a: CardPose, b: CardPose, t: number): CardPose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const at: Vec3 = [
    lerp(a.at[0], b.at[0], t),
    lerp(a.at[1], b.at[1], t),
    lerp(a.at[2], b.at[2], t),
  ];
  const q = qNlerp(a.q, b.q, t);
  const res: CardPose = {
    key: a.key,
    picture: a.picture,
    at,
    q,
    size: lerp(a.size, b.size, t),
    bend: lerp(a.bend, b.bend, t),
    axis: a.axis + (angleDiff(2 * a.axis, 2 * b.axis) / 2) * t,
    flutter: lerp(a.flutter, b.flutter, t),
    phase: a.phase + angleDiff(a.phase, b.phase) * t,
    corner: lerp(a.corner, b.corner, t),
    clip: lerp(a.clip, b.clip, t),
    haze: lerp(a.haze, b.haze, t),
    shape:
      a.shape && b.shape
        ? [lerp(a.shape[0], b.shape[0], t), lerp(a.shape[1], b.shape[1], t)]
        : a.shape,
    tube: a.tube ? { ...a.tube, toward: lerp(a.tube.toward, 1, t) } : null,
  };
  if (a.shows !== undefined || b.shows !== undefined) {
    res.shows = lerp(a.shows ?? 1, b.shows ?? 1, t);
  }
  if (b.drum) {
    res.drum = {
      ...b.drum,
      middle: a.drum ? lerp(a.drum.middle, b.drum.middle, t) : b.drum.middle,
      weight: lerp(a.drum?.weight ?? 0, b.drum.weight, t),
    };
  } else if (a.drum) {
    res.drum = {
      ...a.drum,
      weight: lerp(a.drum.weight, 0, t),
    };
  }
  return res;
}

function cardPoint(card: CardPose, w: number, h: number, sx: number, sy: number): Vec3 {
  const dy = (sy * h * card.size) / 2;
  const [y, z] = card.drum ? drumOffset(card.drum, dy) : [dy, 0];
  const rot = qRot(card.q, [(sx * w * card.size) / 2, y, z]);
  return [card.at[0] + rot[0], card.at[1] + rot[1], card.at[2] + rot[2]];
}

export function cardCorners(card: CardPose, w: number, h: number): Vec3[] {
  return [
    cardPoint(card, w, h, -1, -1),
    cardPoint(card, w, h, 1, -1),
    cardPoint(card, w, h, 1, 1),
    cardPoint(card, w, h, -1, 1),
  ];
}

export function cardOutline(card: CardPose, w: number, h: number, segs: number): Vec3[] {
  const ys = Array.from({ length: segs + 1 }, (_, i) => -1 + (2 * i) / segs);
  return [
    ...ys.map((y) => cardPoint(card, w, h, 1, y)),
    ...[...ys].reverse().map((y) => cardPoint(card, w, h, -1, y)),
  ];
}

// ============================================================================
// Paper Air-Bend Physics (dm, fm, gm, Sm, Cm)
// ============================================================================

export interface PaperAirState {
  at: Vec3;
  bend: number;
  bends: number;
  axis: number;
  flutter: number;
  flutters: number;
  phase: number;
  line?: number;
  aim?: number;
}

const AIR_CFG = {
  full: 2400,
  bend: 1.1,
  flutter: 0.05,
  takes: 10,
  lets: 5,
  swing: 4,
};

function stepAirSpring(val: number, vel: number, target: number, dt: number): [number, number] {
  const k = Math.abs(target) > Math.abs(val) ? AIR_CFG.takes : AIR_CFG.lets;
  const a = val - target;
  const o = vel + k * a;
  const e = Math.exp(-k * dt);
  return [target + (a + o * dt) * e, (vel - k * o * dt) * e];
}

export function stepPaperAir(
  prev: PaperAirState | undefined,
  at: Vec3,
  q: Quat,
  dt: number,
  scale = 1,
): PaperAirState {
  if (!prev) {
    return { at, bend: 0, bends: 0, axis: 0, flutter: 0, flutters: 0, phase: 0 };
  }
  if (dt <= 0) {
    return { ...prev, at };
  }
  const inv = scale / dt;
  const vel: Vec3 = [
    (at[0] - prev.at[0]) * inv,
    (at[1] - prev.at[1]) * inv,
    (at[2] - prev.at[2]) * inv,
  ];
  const speed = Math.hypot(vel[0], vel[1], vel[2]);
  const vz = dot3(vel, qRot(q, [0, 0, 1]));
  const vx = dot3(vel, qRot(q, [1, 0, 0]));
  const vy = dot3(vel, qRot(q, [0, 1, 0]));
  const bendTarget = Math.tanh(-vz / AIR_CFG.full) * AIR_CFG.bend;
  const flutterTarget = Math.tanh(speed / AIR_CFG.full) * AIR_CFG.flutter;
  const axisTarget =
    Math.hypot(vx, vy) > 0.3 * Math.abs(vz) && speed > 1 ? Math.atan2(vy, vx) : 0;
  const [bend, bends] = stepAirSpring(prev.bend, prev.bends, bendTarget, dt);
  const [flutter, flutters] = stepAirSpring(prev.flutter, prev.flutters, flutterTarget, dt);
  return {
    at,
    bend,
    bends,
    axis: prev.axis + Math.atan(Math.tan(axisTarget - prev.axis)) * (1 - Math.exp(-dt * AIR_CFG.swing)),
    flutter,
    flutters,
    phase: prev.phase + dt * (6 + 12 * Math.min(1, speed / AIR_CFG.full)),
  };
}

export function relaxPaperAir(prev: PaperAirState, at: Vec3, dt: number): PaperAirState {
  const [bend, bends] = stepAirSpring(prev.bend, prev.bends, 0, dt);
  const [flutter, flutters] = stepAirSpring(prev.flutter, prev.flutters, 0, dt);
  return { at, bend, bends, axis: prev.axis, flutter, flutters, phase: prev.phase };
}

const AXIS_JUMP_MAX = Math.PI / 8;

export function blendCardAir(
  card: CardPose,
  air: PaperAirState,
  dt: number,
  dampExisting = false,
): [CardPose, PaperAirState] {
  const airBend = dampExisting
    ? air.bend * (1 - smoothstep(0, 0.45, Math.abs(card.bend)))
    : air.bend;
  const evalBend = (theta: number) =>
    card.bend * Math.cos(theta - card.axis) ** 2 + airBend * Math.cos(theta - air.axis) ** 2;
  const c0 = Math.cos(card.axis);
  const s0 = Math.sin(card.axis);
  const c1 = Math.cos(air.axis);
  const s1 = Math.sin(air.axis);
  const xx = card.bend * c0 * c0 + airBend * c1 * c1;
  const yy = card.bend * s0 * s0 + airBend * s1 * s1;
  const xy = card.bend * c0 * s0 + airBend * c1 * s1;
  const p = Math.atan2(2 * xy, xx - yy) / 2;
  const principal =
    Math.abs(card.bend) + Math.abs(airBend) < 1e-9
      ? air.axis
      : Math.abs(evalBend(p)) >= Math.abs(evalBend(p + Math.PI / 2))
        ? p
        : p + Math.PI / 2;
  const prevLine = air.line ?? principal;
  const g0 = Math.abs(evalBend(principal));
  const g1 = Math.abs(evalBend(principal + Math.PI / 2));
  const aniso = g0 > 1e-9 ? ((g0 - g1) / g0) ** 2 : 0;
  const dAim = air.aim === undefined ? 0 : wrapHalfAngle(principal - air.aim);
  const baseLine = prevLine + (dt > 0 && Math.abs(dAim) < AXIS_JUMP_MAX ? dAim * aniso : 0);
  const line = baseLine + wrapHalfAngle(principal - baseLine) * (1 - Math.exp(-dt * AIR_CFG.swing));
  const fc = card.flutter * Math.cos(card.phase) + air.flutter * Math.cos(air.phase);
  const fs = card.flutter * Math.sin(card.phase) + air.flutter * Math.sin(air.phase);
  return [
    {
      ...card,
      bend: evalBend(line),
      axis: line,
      flutter: Math.hypot(fc, fs),
      phase: fc === 0 && fs === 0 ? card.phase : Math.atan2(fs, fc),
    },
    { ...air, line, aim: principal },
  ];
}

function softMin(v: number, lim: number, knee: number): number {
  if (knee <= 0) return Math.min(v, lim);
  if (v <= lim - knee) return v;
  if (v >= lim + knee) return lim;
  return lim - (lim + knee - v) ** 2 / (4 * knee);
}

const CURVATURE_CFG = { least: 0.5, follows: 0.08 };

export function clampCurvature(
  bend: number,
  flutter: number,
  w: number,
  h: number,
): [number, number] {
  const k = Math.PI / Math.max(w, h);
  const curv = Math.abs(bend) / w + Math.abs(flutter) * k * k;
  const maxCurv = 1 / (CURVATURE_CFG.least * w);
  if (curv <= maxCurv / 2) return [bend, flutter];
  const s = softMin(curv, maxCurv, maxCurv / 2) / curv;
  return [bend * s, flutter * s];
}

export interface SmoothPaperValues {
  bend: number;
  flutter: number;
  axis: number;
  phase: number;
}

export function followPaper(
  prev: SmoothPaperValues | undefined,
  next: SmoothPaperValues,
  dt: number,
): SmoothPaperValues {
  if (!prev || dt <= 0) return next;
  const f = 1 - Math.exp(-Math.min(dt, 0.1) / CURVATURE_CFG.follows);
  return {
    bend: prev.bend + (next.bend - prev.bend) * f,
    flutter: prev.flutter + (next.flutter - prev.flutter) * f,
    axis: prev.axis + wrapHalfAngle(next.axis - prev.axis) * f,
    phase: prev.phase + wrapAngle(next.phase - prev.phase) * f,
  };
}

// ============================================================================
// Topological Polygon Depth Sort (Uh, zh, packOrderState, unpackOrderState)
// ============================================================================

export interface SortPolygon {
  key: number;
  corners: Vec3[];
  seen: Vec2[];
  depth: number;
  layer?: number;
  sets?: number;
  under?: number;
  sinks?: boolean;
  rises?: boolean;
  haze?: number;
  goal?: {
    corners: Vec3[];
    seen: Vec2[];
    depth: number;
    layer?: number;
  };
}

export interface OrderState {
  ranks: Map<number, number>;
  shares: Map<string, number>;
  met?: Map<string, number>;
}

export const EMPTY_ORDER_STATE: OrderState = {
  ranks: new Map(),
  shares: new Map(),
};

function polyBBox(pts: Vec2[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  return [minX, minY, maxX, maxY];
}

function bboxDisjoint(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
}

function satEdges(edges: Vec2[], p1: Vec2[], p2: Vec2[]): boolean {
  for (let i = 0; i < edges.length; i++) {
    const a = edges[i];
    const b = edges[(i + 1) % edges.length];
    const nx = a[1] - b[1];
    const ny = b[0] - a[0];
    let min1 = Infinity;
    let max1 = -Infinity;
    let min2 = Infinity;
    let max2 = -Infinity;
    for (let j = 0; j < p1.length; j++) {
      const v = p1[j][0] * nx + p1[j][1] * ny;
      if (v < min1) min1 = v;
      if (v > max1) max1 = v;
    }
    for (let j = 0; j < p2.length; j++) {
      const v = p2[j][0] * nx + p2[j][1] * ny;
      if (v < min2) min2 = v;
      if (v > max2) max2 = v;
    }
    if (max1 <= min2 || max2 <= min1) return false;
  }
  return true;
}

function satOverlap(a: Vec2[], b: Vec2[]): boolean {
  return satEdges(a, a, b) && satEdges(b, a, b);
}

export function polyOverlap2D(a: Vec2[], b: Vec2[]): boolean {
  return !bboxDisjoint(polyBBox(a), polyBBox(b)) && satOverlap(a, b);
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function planeSides(poly: { corners: Vec3[] }, eye: Vec3, pts: Vec3[]): number[] {
  const [p0, p1, , p3] = poly.corners;
  const n = cross3(sub3(p1, p0), sub3(p3, p0));
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  const eyeSide = Math.sign(dot3(n, sub3(eye, p0)));
  return pts.map((p) => {
    const d = dot3(n, sub3(p, p0)) / len;
    return Math.abs(d) < 0.5 ? 0 : Math.sign(d) * eyeSide;
  });
}

function planeOrder(a: { corners: Vec3[] }, b: { corners: Vec3[] }, eye: Vec3): number {
  const r = planeSides(b, eye, a.corners);
  const i = planeSides(a, eye, b.corners);
  const aFront = r.every((v) => v >= 0) || i.every((v) => v <= 0);
  const bFront = i.every((v) => v >= 0) || r.every((v) => v <= 0);
  return aFront === bFront ? 0 : aFront ? 1 : -1;
}

function polyArea(pts: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    sum += x0 * y1 - x1 * y0;
  }
  return sum / 2;
}

function clipPoly(subject: Vec2[], clip: Vec2[]): Vec2[] {
  const sign = polyArea(clip) > 0 ? 1 : -1;
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const [ax, ay] = clip[i];
    const [bx, by] = clip[(i + 1) % clip.length];
    const side = (p: Vec2) => sign * ((bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax));
    const next: Vec2[] = [];
    for (let j = 0; j < out.length; j++) {
      const p0 = out[j];
      const p1 = out[(j + 1) % out.length];
      const d0 = side(p0);
      const d1 = side(p1);
      if (d0 >= 0) next.push(p0);
      if (d0 * d1 < 0) {
        const t = d0 / (d0 - d1);
        next.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
      }
    }
    out = next;
  }
  return out;
}

function rayDepth(poly: { corners: Vec3[] }, eye: Vec3, pt: Vec2): number {
  const [p0, p1, , p3] = poly.corners;
  const n = cross3(sub3(p1, p0), sub3(p3, p0));
  return dot3(n, sub3(p0, eye)) / dot3(n, [pt[0] / eye[2], -pt[1] / eye[2], -1]);
}

export function overlapDepthOrder(
  a: { corners: Vec3[]; seen: Vec2[] },
  b: { corners: Vec3[]; seen: Vec2[] },
  eye: Vec3,
): number {
  const inter = clipPoly(a.seen, b.seen);
  if (inter.length < 3) return 0;
  const cx = inter.reduce((s, p) => s + p[0], 0) / inter.length;
  const cy = inter.reduce((s, p) => s + p[1], 0) / inter.length;
  const samples: Vec2[] = [
    [cx, cy],
    ...inter.map(([x, y]): Vec2 => [cx + (x - cx) * 0.8, cy + (y - cy) * 0.8]),
  ];
  const signs = samples.map((pt) => {
    const diff = rayDepth(b, eye, pt) - rayDepth(a, eye, pt);
    return Math.abs(diff) < 1e-6 * eye[2] ? 0 : Math.sign(diff);
  });
  return signs.every((s) => s > 0) ? 1 : signs.every((s) => s < 0) ? -1 : 0;
}

function coplanar(a: { corners: Vec3[] }, b: { corners: Vec3[] }, eye: Vec3): boolean {
  const [p0, p1, , p3] = a.corners;
  const n = cross3(sub3(p1, p0), sub3(p3, p0));
  const len = Math.sqrt(dot3(n, n));
  return b.corners.every((p) => Math.abs(dot3(n, sub3(p, p0))) < 1e-6 * eye[2] * len);
}

function sameCenterGoalOrder(a: SortPolygon, b: SortPolygon): number {
  const ga = a.goal;
  const gb = b.goal;
  if (!ga || !gb || ga.layer === undefined || gb.layer === undefined) return 0;
  const center = (pts: Vec2[]): Vec2 => [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
  const ca = center(ga.seen);
  const cb = center(gb.seen);
  return Math.hypot(ca[0] - cb[0], ca[1] - cb[1]) < 0.001 ? Math.sign(ga.layer - gb.layer) : 0;
}

function layerOrder(a: { layer?: number }, b: { layer?: number }): number {
  return a.layer === undefined || b.layer === undefined ? 0 : Math.sign(a.layer - b.layer);
}

function riseSinkOrder(a: SortPolygon, b: SortPolygon): number {
  if (!!a.rises !== !!b.rises) {
    const [riser, other] = a.rises ? [a, b] : [b, a];
    const dir = other.sinks ? Math.sign((other.haze ?? 0) - (riser.haze ?? 0)) : -1;
    return a === riser ? dir : -dir;
  }
  return Number(!!b.sinks) - Number(!!a.sinks);
}

export function remapOrderState(state: OrderState, alias: Map<number, number>): OrderState {
  if (!alias.size) return state;
  const mapKey = (k: number) => alias.get(k) ?? k;
  const mapPair = (p: string) => {
    const [x, y] = p.split(':').map((v) => mapKey(Number(v)));
    return x < y ? `${x}:${y}` : `${y}:${x}`;
  };
  return {
    ranks: new Map([...state.ranks].map(([k, v]) => [mapKey(k), v])),
    shares: new Map([...state.shares].map(([k, v]) => [mapPair(k), v])),
    met: state.met && new Map([...state.met].map(([k, v]) => [mapPair(k), mapKey(v)])),
  };
}

function goalTopoRanks(
  items: Array<{ corners: Vec3[]; seen: Vec2[]; depth: number; layer?: number }>,
  eye: Vec3,
  boxes = items.map((item) => polyBBox(item.seen)),
): number[] {
  const n = items.length;
  const adj: number[][] = items.map(() => []);
  const indeg = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (bboxDisjoint(boxes[i], boxes[j]) || !satOverlap(items[i].seen, items[j].seen)) continue;
      const ord =
        layerOrder(items[i], items[j]) ||
        overlapDepthOrder(items[i], items[j], eye) ||
        planeOrder(items[i], items[j], eye);
      if (ord === 0) continue;
      const [from, to] = ord === 1 ? [j, i] : [i, j];
      adj[from].push(to);
      indeg[to]++;
    }
  }
  const rank = new Array<number>(n).fill(0);
  const done = new Array<boolean>(n).fill(false);
  for (let k = 0; k < n; k++) {
    let pick = -1;
    for (let i = 0; i < n; i++) {
      if (!done[i] && indeg[i] === 0 && (pick === -1 || items[i].depth > items[pick].depth)) {
        pick = i;
      }
    }
    if (pick === -1) {
      for (let i = 0; i < n; i++) {
        if (!done[i] && (pick === -1 || items[i].depth > items[pick].depth)) {
          pick = i;
        }
      }
    }
    done[pick] = true;
    rank[pick] = k;
    for (const next of adj[pick]) indeg[next]--;
  }
  return rank;
}

const SHARE_THRESHOLD = 0.02;

export function topoDepthSort(
  items: SortPolygon[],
  eye: Vec3,
  prev: OrderState = EMPTY_ORDER_STATE,
  preferGoal = false,
  viewportPoly?: Vec2[],
): { order: number[]; last: OrderState } {
  const n = items.length;
  const prevRanks = items.map((it) => prev.ranks.get(it.key));
  const betterTie = (a: number, b: number) => {
    const ra = prevRanks[a];
    const rb = prevRanks[b];
    return ra !== undefined && rb !== undefined ? ra < rb : items[a].depth > items[b].depth;
  };
  const goals = items.map((it) => (it.goal ? { ...it, ...it.goal } : it));
  const goalBoxes = goals.map((g) => polyBBox(g.seen));
  let cachedGoalRanks: number[] | null = null;
  const getGoalRanks = () => (cachedGoalRanks ??= goalTopoRanks(goals, eye, goalBoxes));

  const adj: number[][] = items.map(() => []);
  const vis = new Int32Array(n);
  const stack = new Int32Array(n);
  let stamp = 0;
  const reaches = (src: number, dst: number): boolean => {
    vis[src] = ++stamp;
    stack[0] = src;
    let top = 1;
    while (top) {
      const cur = stack[--top];
      if (cur === dst) return true;
      const edges = adj[cur];
      for (let i = 0; i < edges.length; i++) {
        const nxt = edges[i];
        if (vis[nxt] !== stamp) {
          vis[nxt] = stamp;
          stack[top++] = nxt;
        }
      }
    }
    return false;
  };

  const keyToIdx = new Map(items.map((it, idx) => [it.key, idx]));
  for (let i = 0; i < n; i++) {
    const under = items[i].under;
    if (under !== undefined) {
      const target = keyToIdx.get(under);
      if (target !== undefined && polyOverlap2D(items[i].seen, items[target].seen)) {
        adj[i].push(target);
      }
    }
  }

  const nextShares = new Map<string, number>();
  const boxes = items.map((it) => polyBBox(it.seen));
  const areas = items.map((it) => Math.abs(polyArea(it.seen)));
  const coplanarPairs: [number, number][] = [];
  const unresolved: [number, number][] = [];
  const sticky: Array<{ first: number; then: number; share: number }> = [];

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (bboxDisjoint(boxes[i], boxes[j]) || !satOverlap(items[i].seen, items[j].seen)) continue;
      const [a, b] = items[i].key < items[j].key ? [i, j] : [j, i];
      const hard =
        layerOrder(items[a], items[b]) ||
        layerOrder({ layer: items[a].sets }, { layer: items[b].sets }) ||
        riseSinkOrder(items[a], items[b]) ||
        sameCenterGoalOrder(items[a], items[b]);
      const pairKey = `${items[a].key}:${items[b].key}`;
      if (hard) {
        adj[hard === 1 ? b : a].push(hard === 1 ? a : b);
        nextShares.set(pairKey, 1);
        continue;
      }
      const minArea = Math.min(areas[i], areas[j]);
      const interPoly = clipPoly(items[i].seen, items[j].seen);
      const share = minArea > 0 ? Math.abs(polyArea(interPoly)) / minArea : 0;
      nextShares.set(pairKey, share);
      const ra = prevRanks[a];
      const rb = prevRanks[b];
      const inView = !viewportPoly || polyOverlap2D(interPoly, viewportPoly);
      const isCoplanar = !preferGoal && coplanar(items[a], items[b], eye);
      if (isCoplanar) coplanarPairs.push([a, b]);
      const thresh = isCoplanar ? 0 : SHARE_THRESHOLD;
      const keepPrev =
        inView &&
        share > thresh &&
        (prev.shares.get(pairKey) ?? 0) > thresh &&
        ra !== undefined &&
        rb !== undefined;
      const metWinner = isCoplanar && inView ? prev.met?.get(pairKey) : undefined;
      if (keepPrev) {
        sticky.push({ first: ra < rb ? a : b, then: ra < rb ? b : a, share });
      } else if (metWinner !== undefined) {
        const winIdx = metWinner === items[a].key ? a : b;
        sticky.push({ first: winIdx === a ? b : a, then: winIdx, share });
      } else {
        unresolved.push([a, b]);
      }
    }
  }

  for (const edge of sticky.sort((x, y) => y.share - x.share)) {
    if (!reaches(edge.then, edge.first)) adj[edge.first].push(edge.then);
  }

  for (const [a, b] of unresolved) {
    const [ga, gb] = [goals[a], goals[b]];
    const goalOrd =
      preferGoal && !bboxDisjoint(goalBoxes[a], goalBoxes[b]) && satOverlap(ga.seen, gb.seen)
        ? layerOrder(ga, gb) || overlapDepthOrder(ga, gb, eye) || planeOrder(ga, gb, eye)
        : 0;
    const curOrd =
      items[a].under !== undefined && items[a].under === items[b].under
        ? 0
        : overlapDepthOrder(items[a], items[b], eye);
    const chosen = curOrd && (!goalOrd || goalOrd === curOrd) ? curOrd : 0;
    const [from, to] =
      chosen === 1
        ? [b, a]
        : chosen === -1 || getGoalRanks()[a] < getGoalRanks()[b]
          ? [a, b]
          : [b, a];
    if (!reaches(to, from)) adj[from].push(to);
  }

  const indeg = new Array<number>(n).fill(0);
  for (const edges of adj) {
    for (const to of edges) indeg[to]++;
  }
  const order: number[] = [];
  const emitted = new Array<boolean>(n).fill(false);
  for (let k = 0; k < n; k++) {
    let pick = -1;
    for (let i = 0; i < n; i++) {
      if (!emitted[i] && indeg[i] === 0 && (pick === -1 || betterTie(i, pick))) {
        pick = i;
      }
    }
    emitted[pick] = true;
    order.push(pick);
    for (const nxt of adj[pick]) indeg[nxt]--;
  }

  const nextRanks = new Map(order.map((idx, rank) => [items[idx].key, rank]));
  const nextMet = new Map(prev.met);
  for (const [a, b] of coplanarPairs) {
    const ka = items[a].key;
    const kb = items[b].key;
    nextMet.set(`${ka}:${kb}`, (nextRanks.get(ka) ?? 0) > (nextRanks.get(kb) ?? 0) ? ka : kb);
  }
  return {
    order,
    last: { ranks: nextRanks, shares: nextShares, met: nextMet },
  };
}

// Serialization for Transferable Worker messages (Zg/Qg, e_/t_)
export function packOrderState(state: OrderState): Float64Array {
  const metEntries = state.met ? [...state.met] : [];
  const arr = new Float64Array(
    3 + 2 * state.ranks.size + 3 * state.shares.size + 3 * metEntries.length,
  );
  let p = 0;
  arr[p++] = state.ranks.size;
  for (const [k, v] of state.ranks) {
    arr[p++] = k;
    arr[p++] = v;
  }
  for (const list of [[...state.shares], metEntries]) {
    arr[p++] = list.length;
    for (const [pair, val] of list) {
      const [a, b] = pair.split(':');
      arr[p++] = Number(a);
      arr[p++] = Number(b);
      arr[p++] = val;
    }
  }
  return arr;
}

export function unpackOrderState(arr: Float64Array): OrderState {
  let p = 0;
  const ranks = new Map<number, number>();
  for (let n = arr[p++]; n > 0; n--, p += 2) {
    ranks.set(arr[p], arr[p + 1]);
  }
  const readPairs = () => {
    const m = new Map<string, number>();
    for (let n = arr[p++]; n > 0; n--, p += 3) {
      m.set(`${arr[p]}:${arr[p + 1]}`, arr[p + 2]);
    }
    return m;
  };
  const shares = readPairs();
  const met = readPairs();
  return met.size ? { ranks, shares, met } : { ranks, shares };
}

const AIR_STRIDE = 12;

export function packAirMap(map: Map<number, PaperAirState>): Float64Array {
  const arr = new Float64Array(map.size * AIR_STRIDE);
  let p = 0;
  for (const [k, v] of map) {
    arr.set(
      [
        k,
        v.at[0],
        v.at[1],
        v.at[2],
        v.bend,
        v.bends,
        v.axis,
        v.flutter,
        v.flutters,
        v.phase,
        v.line ?? NaN,
        v.aim ?? NaN,
      ],
      p,
    );
    p += AIR_STRIDE;
  }
  return arr;
}

export function unpackAirMap(arr: Float64Array): Map<number, PaperAirState> {
  const map = new Map<number, PaperAirState>();
  for (let p = 0; p < arr.length; p += AIR_STRIDE) {
    const state: PaperAirState = {
      at: [arr[p + 1], arr[p + 2], arr[p + 3]],
      bend: arr[p + 4],
      bends: arr[p + 5],
      axis: arr[p + 6],
      flutter: arr[p + 7],
      flutters: arr[p + 8],
      phase: arr[p + 9],
    };
    if (!Number.isNaN(arr[p + 10])) state.line = arr[p + 10];
    if (!Number.isNaN(arr[p + 11])) state.aim = arr[p + 11];
    map.set(arr[p], state);
  }
  return map;
}

// ============================================================================
// Optical Lens, Pointer Scatter & Hero Torus Sheet Simulation (bh)
// ============================================================================

export const POST_OPTICS = {
  lens: 0.2,
  spread: 0.42,
  nearSmear: 0.24,
  nearSplit: 0.22,
  edge: 0.2,
  farSmear: 0.028,
  farSplit: 0.03,
  wakeShift: 0.011,
  wakeRays: 0.03,
  wakeMost: 0.035,
  wakeGlint: 0.035,
  noseSplit: 0.25,
  noseApart: 20,
  noseRound: 0.08,
};

export function lensPullAt(dist: number, shorter: number): number {
  return POST_OPTICS.lens * Math.exp(-((dist / shorter) ** 2) / (2 * POST_OPTICS.spread ** 2));
}

export const IDLE_POINTER: PointerState = { x: 0, y: 0, vx: 0, vy: 0, active: false };

const PTR_BASE_PUSH = 1950;
const PTR_VEL_PUSH = 4.4;
const PTR_DRAG_PUSH = 4.8;
const PTR_MAX_SPEED = 2000;

export function pointerForce(
  pos: { x: number; y: number },
  radius: number,
  ptr: PointerState,
): { fx: number; fy: number; w: number } {
  if (!ptr.active) return { fx: 0, fy: 0, w: 0 };
  const dx = pos.x - ptr.x;
  const dy = pos.y - ptr.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= radius) return { fx: 0, fy: 0, w: 0 };
  const w = (1 - (dist / radius) ** 2) ** 2;
  const spd = Math.hypot(ptr.vx, ptr.vy);
  const clamped = Math.min(spd, PTR_MAX_SPEED);
  const nx = dist > 0.001 ? dx / dist : spd > 0 ? ptr.vx / spd : 0;
  const ny = dist > 0.001 ? dy / dist : spd > 0 ? ptr.vy / spd : 0;
  const drag = spd > 0 ? (clamped / spd) * PTR_DRAG_PUSH : 0;
  return {
    fx: w * (nx * (PTR_BASE_PUSH + PTR_VEL_PUSH * clamped) + ptr.vx * drag),
    fy: w * (ny * (PTR_BASE_PUSH + PTR_VEL_PUSH * clamped) + ptr.vy * drag),
    w,
  };
}

export interface Spring1D {
  x: number;
  v: number;
}

const SHEET_OMEGA = (2 * Math.PI) / 1.15;
const SHEET_ZETA = 0.56;

export function stepDampedSpringForce(
  s: Spring1D,
  force: number,
  dt: number,
  omega = SHEET_OMEGA,
  zeta = SHEET_ZETA,
): Spring1D {
  const v = (s.v + (force - omega * omega * s.x) * dt) / (1 + 2 * zeta * omega * dt);
  return { x: s.x + v * dt, v: clamp(v, -1e5, 1e5) };
}

export function frameScale(vp: ViewportSize): number {
  return clamp(Math.min(vp.width, vp.height) / 900, 0.55, 1.15);
}

export function ringMetrics(vp: ViewportSize): { R: number; a: number } {
  const m = Math.min(vp.width, vp.height);
  return { R: clamp(0.312 * m, 110, 350), a: clamp(0.11 * m, 39, 125) };
}

function torusPoint(s: number, R: number, a: number) {
  const off = a * (Math.PI - TORUS_ANGLE);
  if (s < 0) return { rho: R - a, z: s, along: 0, up: 1 };
  const t = Math.PI - Math.min(s, off) / a;
  const past = Math.max(0, s - off);
  const sin = Math.sin(t);
  const cos = -Math.cos(t);
  return { rho: R + a * Math.cos(t) + past * sin, z: a * Math.sin(t) + past * cos, along: sin, up: cos };
}

const RAIL_SPAN = (1 + RAIL_OFF) ** RAIL_EXP - RAIL_OFF ** RAIL_EXP;
const railCurve = (u: number) => ((u + RAIL_OFF) ** RAIL_EXP - RAIL_OFF ** RAIL_EXP) / RAIL_SPAN;
const railCurveInv = (y: number) => (y * RAIL_SPAN + RAIL_OFF ** RAIL_EXP) ** (1 / RAIL_EXP) - RAIL_OFF;
const railAge = (t: number) => t - 2 * (1 - Math.exp(-t / 2));

function railAgeInv(target: number): number {
  let lo = 0;
  let hi = target + 2;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (railAge(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const torusZ0 = (a: number) => FOCAL - FOCAL / RING_MAG - a;
const magAtZ = (z: number) => FOCAL / (FOCAL - z);

interface SheetRail {
  n: number;
  angle: number;
  cos: number;
  sin: number;
  roll: number;
  half: number;
  near: number;
  R: number;
  a: number;
  from: number;
  off: number;
  leaves: Quat;
  rho: number;
  z: number;
  exit: number;
  freeAt: number;
  life: number;
  reach: number;
}

function buildSheetRail(n: number, vp: ViewportSize, aspect: number): SheetRail {
  const rand = mulberry32(Math.imul(n + 1, 2654435761));
  const angle = n * GOLDEN_ANGLE + (rand() * 2 - 1) * 0.1;
  const near = lerp(NEAR_RANGE[0], NEAR_RANGE[1], rand());
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cardSz = 325 * frameScale(vp);
  const half = (aspect >= 1 ? cardSz / aspect : cardSz) / 2;
  const ring = ringMetrics(vp);
  const R = ring.R / RING_MAG;
  const a = ring.a / RING_MAG;
  const from = -half - 0.1 * a;
  const off = a * (Math.PI - TORUS_ANGLE) + half;
  const tp = torusPoint(off, R, a);
  const z = torusZ0(a) + tp.z;
  const roll = Math.PI / 2 - angle;
  const leaves = qMul(
    qAxisAngle([sin * (Math.PI / 2 - TORUS_ANGLE), cos * (Math.PI / 2 - TORUS_ANGLE), 0]),
    qEuler(0, 0, roll),
  );
  const edgeDist = Math.min(
    vp.width / 2 / Math.max(1e-9, Math.abs(cos)),
    vp.height / 2 / Math.max(1e-9, Math.abs(sin)),
  );
  const pad = 325 * frameScale(vp) * near * 0.8;
  const exit = edgeDist + pad;
  const reach = Math.hypot(vp.width, vp.height) / 2 + 325 * frameScale(vp) * NEAR_RANGE[1] * 0.8;
  const arc = RING_MAG * (off - from);
  return {
    n,
    angle,
    cos,
    sin,
    roll,
    half,
    near,
    R,
    a,
    from,
    off,
    leaves,
    rho: tp.rho,
    z,
    exit,
    freeAt: railAgeInv(10 * railCurveInv(arc / reach)),
    life: railAgeInv(10 * railCurveInv((arc + exit - tp.rho * magAtZ(z)) / reach)),
    reach,
  };
}

function cubicHermite(p0: number, m0: number, p1: number, m1: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * p1 + (t3 - t2) * m1;
}

function evalRail(rail: SheetRail, age: number) {
  const dist = rail.reach * railCurve(railAge(clamp(age, 0, rail.life)) / 10);
  const arc = RING_MAG * (rail.off - rail.from);
  const s = rail.from + dist / RING_MAG;
  const wrapped = age < rail.freeAt;
  const toward = wrapped ? 0 : smoothstep(rail.freeAt, rail.freeAt + 0.4, age);
  let rho: number;
  let z: number;
  if (wrapped) {
    const tp = torusPoint(s, rail.R, rail.a);
    rho = tp.rho;
    z = torusZ0(rail.a) + tp.z;
  } else {
    const span = rail.exit - rail.rho * magAtZ(rail.z);
    const u = clamp((dist - arc) / span, 0, 1);
    const endRho = rail.exit / rail.near;
    const endZ = FOCAL - FOCAL / rail.near;
    const chord = Math.hypot(endRho - rail.rho, endZ - rail.z);
    rho = cubicHermite(rail.rho, Math.sin(TORUS_ANGLE) * chord, endRho, endRho - rail.rho, u);
    z = cubicHermite(rail.z, -Math.cos(TORUS_ANGLE) * chord, endZ, endZ - rail.z, u);
  }
  const m = magAtZ(z);
  const r = rho * m;
  return { r, s, wrapped, toward, m, x: r * rail.cos, y: r * rail.sin };
}

// Ambient turbulence air field for hero flying sheets
interface AirField {
  flow: number;
  toWay: number;
  gusts: number;
  sway: number[];
  modes: Array<{ k: Vec3; along: Vec3; swirl: Vec3; phase: number; beat: number }>;
}

function createAirField(seed: number): AirField {
  const rand = mulberry32(seed);
  const flow = 1000;
  const modes = Array.from({ length: 4 }, () => {
    const z = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const dir: Vec3 = [Math.sqrt(1 - z * z) * Math.cos(phi), Math.sqrt(1 - z * z) * Math.sin(phi), z];
    const perp = norm3(cross3(dir, Math.abs(dir[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const wn = ((2 * Math.PI) / 620) * (0.7 + 0.6 * rand());
    const k = scale3(dir, wn);
    const amp = (0.22 * flow) / wn;
    return {
      k,
      along: scale3(cross3(k, perp), amp),
      swirl: scale3(perp, 2.6),
      phase: rand() * Math.PI * 2,
      beat: (1 + Math.floor(rand() * 3)) * (rand() < 0.5 ? -1 : 1),
    };
  });
  return {
    flow,
    toWay: 1.6,
    gusts: 0.35,
    sway: [0, 0, 0, 0].map(() => rand() * Math.PI * 2),
    modes,
  };
}

function bakeSheetFlight(opts: {
  air: AirField;
  seed: number;
  heading: number;
  roll: number;
  from: Quat;
  t0: number;
  span: number;
}): Float32Array {
  const out = new Float32Array(968);
  const { air } = opts;
  const rand = mulberry32(Math.imul(opts.seed + 1, 2246822507));
  const jitter = (s = 1) => (rand() * 2 - 1) * s;
  const flow = air.flow;
  const dt = 1 / 480;
  const windDir = norm3([0.22 * Math.cos(opts.heading), -0.22 * Math.sin(opts.heading), 1]);
  const origin: Vec3 = [jitter(4000), jitter(4000), jitter(4000)];
  let slip: Vec3 = [0, 0, 0];
  let vel: Vec3 = [0, 0, 0];
  let q: Quat = [...opts.from];
  let angVel: Vec3 = [0, 0, 0];

  for (let step = 0; step <= 480; step++) {
    const u = step * dt;
    const env = smoothstep(0, 0.14, u) * (0.5 + 0.5 * (1 - smoothstep(0.14, 0.7, u)));
    const phase = opts.t0 + u * opts.span;
    const pos: Vec3 = [origin[0] + slip[0], origin[1] + slip[1], origin[2] + 0.35 * flow * u];

    const w2 = 2 * Math.PI * phase;
    const gustAmp = air.flow * air.gusts * 0.25;
    let gx = -air.toWay * slip[0] + gustAmp * Math.sin(w2 + air.sway[2]);
    let gy = -air.toWay * slip[1] + gustAmp * 0.6 * Math.sin(2 * w2 + air.sway[3]);
    let gz = 0;
    for (const mode of air.modes) {
      const m = Math.cos(dot3(mode.k, pos) + mode.phase + mode.beat * w2);
      gx += m * mode.along[0];
      gy += m * mode.along[1];
      gz += m * mode.along[2];
    }
    const wind: Vec3 = [gx * env, gy * env, gz * env];
    const normal = qRot(q, [0, 0, 1]);
    const rel: Vec3 = [wind[0] - vel[0], wind[1] - vel[1], wind[2] - vel[2]];
    const gust = 1 + air.gusts * (0.6 * Math.sin(w2 + air.sway[0]) + 0.4 * Math.sin(2 * w2 + air.sway[1]));
    const streamSpeed = 0.35 * env * flow * gust;
    const streamDir = norm3([windDir[0] * env, windDir[1] * env, windDir[2]]);
    const totalRel: Vec3 = [
      rel[0] + streamSpeed * streamDir[0],
      rel[1] + streamSpeed * streamDir[1],
      rel[2] + streamSpeed * streamDir[2],
    ];

    if (step % 4 === 0) {
      const press = clamp(dot3(totalRel, normal) / (0.8 * flow), -1, 1);
      const rush = clamp(Math.sqrt(dot3(totalRel, totalRel)) / (0.8 * flow), 0, 1);
      out.set([slip[0] * 1.3, slip[1] * 1.3, q[0], q[1], q[2], q[3], press, rush], (step / 4) * 8);
    }
    if (step === 480) break;

    const vn = dot3(rel, normal);
    const vt: Vec3 = [rel[0] - vn * normal[0], rel[1] - vn * normal[1], rel[2] - vn * normal[2]];
    const vtLen = Math.sqrt(dot3(vt, vt));
    const acc: Vec3 = [
      ((8 * vn * Math.abs(vn)) / flow) * normal[0] + ((0.8 * vtLen) / flow) * vt[0],
      ((8 * vn * Math.abs(vn)) / flow) * normal[1] + ((0.8 * vtLen) / flow) * vt[1],
      ((8 * vn * Math.abs(vn)) / flow) * normal[2] + ((0.8 * vtLen) / flow) * vt[2],
    ];

    const swirl: Vec3 = [0, 0, 0];
    for (const mode of air.modes) {
      const m = Math.sin(dot3(mode.k, pos) + mode.phase + mode.beat * w2) * env;
      swirl[0] += m * mode.swirl[0];
      swirl[1] += m * mode.swirl[1];
      swirl[2] += m * mode.swirl[2];
    }
    const alignAxis = cross3(normal, streamDir);
    const alignGain = 34 * (dot3(streamDir, normal) < 0 ? -1 : 1);
    const up = qRot(q, [0, 1, 0]);
    const rollErr = Math.atan2(-up[0], up[1]) - opts.roll;
    const rollTorque = -68 * Math.sin(Math.atan2(Math.sin(rollErr), Math.cos(rollErr)) / 2);
    const torque: Vec3 = [
      alignGain * alignAxis[0] + 3 * (swirl[0] - angVel[0]) - angVel[0],
      alignGain * alignAxis[1] + 3 * (swirl[1] - angVel[1]) - angVel[1],
      alignGain * alignAxis[2] + rollTorque + 3 * (swirl[2] - angVel[2]) - angVel[2],
    ];

    vel = [vel[0] + acc[0] * dt, vel[1] + acc[1] * dt, vel[2] + acc[2] * dt];
    slip = [slip[0] + vel[0] * dt, slip[1] + vel[1] * dt, 0];
    angVel = [angVel[0] + torque[0] * dt, angVel[1] + torque[1] * dt, angVel[2] + torque[2] * dt];
    const dq = qMul([angVel[0], angVel[1], angVel[2], 0], q);
    q = qNorm([q[0] + 0.5 * dt * dq[0], q[1] + 0.5 * dt * dq[1], q[2] + 0.5 * dt * dq[2], q[3] + 0.5 * dt * dq[3]]);
  }
  return out;
}

function sampleFlight(buf: Float32Array, t: number) {
  const scaled = clamp(t, 0, 1) * 120;
  const idx = Math.min(120, Math.floor(scaled));
  const frac = scaled - idx;
  const read = (i: number) => {
    const o = i * 8;
    return {
      slip: [buf[o], buf[o + 1]] as Vec2,
      q: [buf[o + 2], buf[o + 3], buf[o + 4], buf[o + 5]] as Quat,
      press: buf[o + 6],
      rush: buf[o + 7],
    };
  };
  const a = read(idx);
  if (frac === 0) return a;
  const b = read(idx + 1);
  return {
    slip: [lerp(a.slip[0], b.slip[0], frac), lerp(a.slip[1], b.slip[1], frac)] as Vec2,
    q: qNlerp(a.q, b.q, frac),
    press: lerp(a.press, b.press, frac),
    rush: lerp(a.rush, b.rush, frac),
  };
}

interface HeroSheet {
  n: number;
  picture: number;
  born: number;
  rail: SheetRail;
  flight: Float32Array;
  axis: number;
  curl: number;
  thrown: number;
  phase: number;
  offset: { x: Spring1D; y: Spring1D };
  felt: Vec2;
  turn: { x: Spring1D; y: Spring1D; z: Spring1D };
}

export interface HeroWorld {
  readonly time: number;
  readonly frame: ViewportSize;
  step(dt: number, ptr: PointerState, pace?: number, ptrWeight?: number): void;
  warm(seconds: number): void;
  resize(vp: ViewportSize): void;
  poses(): HeroSheetPose[];
}

export function createHeroWorld(opts: {
  frame: ViewportSize;
  aspects: number[];
  count: number;
  seed?: number;
  backward?: boolean;
}): HeroWorld {
  const air = createAirField(opts.seed ?? 5);
  let vp = opts.frame;
  let simTime = 0;
  let realTime = 0;
  let nextId = 0;
  let nextSpawn = 0.6;
  let sheets: HeroSheet[] = [];

  const avgLife = () => {
    let sum = 0;
    for (let i = 0; i < 64; i++) {
      sum += buildSheetRail(i, vp, opts.aspects[i % opts.aspects.length]).life;
    }
    return sum / 64;
  };
  let spawnInterval = avgLife() / opts.count;

  const spawnSheet = (id: number, born: number): HeroSheet => {
    const pic = id % opts.aspects.length;
    const rail = buildSheetRail(id, vp, opts.aspects[pic]);
    const rand = mulberry32(Math.imul(id + 1, 3266489909));
    return {
      n: id,
      picture: pic,
      born,
      rail,
      flight: bakeSheetFlight({
        air,
        seed: id,
        heading: rail.angle,
        roll: rail.roll,
        from: rail.leaves,
        t0: born / 10,
        span: (rail.life - rail.freeAt) / 10,
      }),
      axis: Math.PI / 2,
      curl: Math.PI / 2,
      thrown: 0,
      phase: rand() * Math.PI * 2,
      offset: { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } },
      felt: [0, 0],
      turn: { x: { x: 0, v: 0 }, y: { x: 0, v: 0 }, z: { x: 0, v: 0 } },
    };
  };

  const ageOf = (sh: HeroSheet) => (opts.backward ? sh.rail.life - (simTime - sh.born) : simTime - sh.born);

  const poseOf = (sh: HeroSheet): HeroSheetPose => {
    const age = ageOf(sh);
    const rv = evalRail(sh.rail, age);
    const base: HeroSheetPose = {
      n: sh.n,
      picture: sh.picture,
      m: rv.m,
      wrapped: rv.wrapped,
      s: rv.s,
      toward: rv.toward,
      angle: sh.rail.angle,
      roll: sh.rail.roll,
      phase: sh.phase + simTime * 9,
      axis: sh.axis,
      pushed: [sh.offset.x.x, sh.offset.y.x],
      x: rv.x + sh.offset.x.x,
      y: rv.y + sh.offset.y.x,
      q: sh.rail.leaves,
      bend: 0,
      flutter: 0,
    };
    if (opts.backward) {
      base.shows = smoothstep(0, 0.8, simTime - sh.born);
    }
    if (rv.wrapped) return base;
    const u = clamp((age - sh.rail.freeAt) / (sh.rail.life - sh.rail.freeAt), 0, 1);
    const fl = sampleFlight(sh.flight, u);
    const sc = frameScale(vp);
    const thrown = sh.thrown;
    return {
      ...base,
      axis: sh.curl,
      x: rv.x + fl.slip[0] * sc * rv.m + sh.offset.x.x,
      y: rv.y - fl.slip[1] * sc * rv.m + sh.offset.y.x,
      q: qMul(qAxisAngle([sh.turn.x.x, sh.turn.y.x, sh.turn.z.x]), fl.q),
      bend: 1.5 * fl.press * (1 - thrown) + 1.5 * thrown,
      flutter: 0.045 * fl.rush + 0.05 * thrown,
    };
  };

  const turnOmega = (2 * Math.PI) / 1.5;
  const turnZeta = 0.45;
  const clampTurn = (v: number) => 0.6 * Math.tanh(v / 0.6);

  const substepPtr = (ptr: PointerState, dt: number, weight: number) => {
    const reach = Math.max(190, 0.42 * Math.min(vp.width, vp.height));
    const ring = ringMetrics(vp);
    const ringOuter = ring.R + ring.a;
    for (const sh of sheets) {
      const p = poseOf(sh);
      const screen = { x: vp.width / 2 + p.x, y: vp.height / 2 + p.y };
      const pf = pointerForce(screen, reach, ptr);
      const radialAtten = 0.08 + 0.92 * smoothstep(0.35 * ringOuter, 1.45 * ringOuter, Math.hypot(p.x - sh.offset.x.x, p.y - sh.offset.y.x));
      const fAlpha = 1 - Math.exp(-dt * 8);
      sh.felt[0] += (pf.fx * radialAtten * weight - sh.felt[0]) * fAlpha;
      sh.felt[1] += (pf.fy * radialAtten * weight - sh.felt[1]) * fAlpha;
      const [fx, fy] = sh.felt;
      sh.offset.x = stepDampedSpringForce(sh.offset.x, fx, dt);
      sh.offset.y = stepDampedSpringForce(sh.offset.y, fy, dt);
      const spd = Math.hypot(sh.offset.x.v, sh.offset.y.v);
      const energy = Math.hypot(spd, 0.6 * SHEET_OMEGA * Math.hypot(sh.offset.x.x, sh.offset.y.x));
      const freeFactor = smoothstep(0, 0.6, ageOf(sh) - sh.rail.freeAt);
      const thrownTarget = smoothstep(0, 520, energy) * freeFactor;
      sh.thrown += (thrownTarget - sh.thrown) * (1 - Math.exp(-dt * (thrownTarget > sh.thrown ? 6 : 2.5)));
      const curlTarget = spd > 70 ? Math.atan2(-sh.offset.y.v, sh.offset.x.v) - sh.rail.roll : sh.axis;
      sh.curl += Math.atan(Math.tan(curlTarget - sh.curl)) * (1 - Math.exp(-dt * 3));
      const torqueZ = (screen.x - ptr.x) * fy - (screen.y - ptr.y) * fx;
      const k2 = turnOmega * turnOmega;
      const tx = -(sh.offset.y.v * 0.003 + fy * 0.0008);
      const ty = -(sh.offset.x.v * 0.003 + fx * 0.0008);
      sh.turn.x = stepDampedSpringForce(sh.turn.x, k2 * freeFactor * clampTurn(tx), dt, turnOmega, turnZeta);
      sh.turn.y = stepDampedSpringForce(sh.turn.y, k2 * freeFactor * clampTurn(ty), dt, turnOmega, turnZeta);
      sh.turn.z = stepDampedSpringForce(sh.turn.z, k2 * freeFactor * clampTurn(-torqueZ * 9e-6), dt, turnOmega, turnZeta);
    }
  };

  const introBoost = (t: number) => 1 + 5 * (1 - smoothstep(0, 2.5, t));

  const advance = (dt: number, ptr: PointerState, pace: number, weight: number) => {
    const scaled = dt * pace;
    simTime += scaled * introBoost(realTime + scaled / 2);
    realTime += scaled;
    while (simTime >= nextSpawn) {
      sheets.push(spawnSheet(nextId++, nextSpawn));
      nextSpawn += nextSpawn < 2.6 ? spawnInterval / 1.8 : spawnInterval;
    }
    sheets = sheets.filter((sh) => simTime - sh.born < sh.rail.life);
    const sub = 1 / 120;
    for (let rem = dt; rem > 1e-9; rem -= sub) {
      substepPtr(ptr, Math.min(sub, rem), weight);
    }
  };

  return {
    get time() {
      return simTime;
    },
    get frame() {
      return vp;
    },
    step(dt: number, ptr: PointerState, pace = 1, weight = 1) {
      advance(clamp(dt, 0, 0.1), ptr, pace, weight);
    },
    warm(seconds: number) {
      for (let t = 0; t < seconds; t += 0.1) {
        advance(0.1, IDLE_POINTER, 1, 1);
      }
    },
    resize(nextVp: ViewportSize) {
      vp = nextVp;
      spawnInterval = avgLife() / opts.count;
      for (const sh of sheets) {
        const prevAge = ageOf(sh);
        const prevRail = sh.rail;
        sh.rail = buildSheetRail(sh.n, vp, opts.aspects[sh.picture]);
        const newAge =
          prevAge < prevRail.freeAt
            ? (prevAge / prevRail.freeAt) * sh.rail.freeAt
            : sh.rail.freeAt +
              ((prevAge - prevRail.freeAt) / (prevRail.life - prevRail.freeAt)) *
                (sh.rail.life - sh.rail.freeAt);
        sh.born = opts.backward ? simTime - (sh.rail.life - newAge) : simTime - newAge;
      }
    },
    poses: () => sheets.map(poseOf),
  };
}

export function lerpRectBox(t: number, a: Rect, b: Rect): { left: number; top: number; right: number; bottom: number } {
  return {
    left: a.left + (b.left - a.left) * t,
    top: a.top + (b.top - a.top) * t,
    right: a.left + a.width + (b.left + b.width - (a.left + a.width)) * t,
    bottom: a.top + a.height + (b.top + b.height - (a.top + a.height)) * t,
  };
}

export function aspectShape(aspect: number): Vec2 {
  return aspect >= 1 ? [1, 1 / aspect] : [aspect, 1];
}

export const DEFAULT_LENS: LensState = { zoom: 1, shift: [0, 0] };
