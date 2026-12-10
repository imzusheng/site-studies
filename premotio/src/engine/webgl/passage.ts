import type {
  CardPose,
  LensState,
  PointerState,
  Quat,
  Rect,
  Vec2,
  Vec3,
  ViewportSize,
} from '../../types/story';
import {
  EMPTY_ORDER_STATE,
  FOCAL,
  HERO_LAND_LAUNCH,
  HERO_TIMING,
  HERO_WORDS,
  IDLE_POINTER,
  PAPER_BAKE_CFG,
  SLIDE_RANGE,
  aspectShape,
  blendCardAir,
  cardCorners,
  clamp,
  createHeroWorld,
  cross3,
  dot3,
  easeInOutCubicRange,
  evalStoryBasic,
  frameScale,
  heroFreezeFactor,
  lensPullAt,
  lerp,
  lerpCard,
  lerpRectBox,
  makeCard,
  mulberry32,
  packAirMap,
  packOrderState,
  polyOverlap2D,
  qAxisAngle,
  qEuler,
  qMul,
  qNlerp,
  qNorm,
  qRot,
  qSlerp,
  quintic,
  relaxPaperAir,
  remap,
  remapOrderState,
  septic,
  sheetToCard,
  stepPaperAir,
  topoDepthSort,
  unpackAirMap,
  unpackOrderState,
  wrapHalfAngle,
  type HeroSheetPose,
  type HeroWorld,
  type OrderState,
  type PaperAirState,
} from './geometryMath';

// ============================================================================
// Library Tilted 3D Masonry Wall (r_, u_, d_, f_, p_, m_, h_, g_)
// ============================================================================

export const WALL_CFG = {
  lens: 2,
  twist: (35 * Math.PI) / 180,
  tilt: (53 * Math.PI) / 180,
  roll: (-6 * Math.PI) / 180,
  size: 0.3,
  shape: Math.SQRT1_2,
  gap: 0.14,
  corner: 0.05,
  slide: 240,
};

const wallFocal = () => WALL_CFG.lens * FOCAL;
const EYE: Vec3 = [0, 0, FOCAL];

function projectOntoWallPlane(turn: Quat, middle: Vec3, sx: number, sy: number): Vec2 {
  const f = wallFocal();
  const ray: Vec3 = [sx / f, -sy / f, -1];
  const n = qRot(turn, [0, 0, 1]);
  const t =
    (n[0] * (middle[0] - EYE[0]) + n[1] * (middle[1] - EYE[1]) + n[2] * (middle[2] - EYE[2])) /
    (n[0] * ray[0] + n[1] * ray[1] + n[2] * ray[2]);
  const rel: Vec3 = [
    EYE[0] + t * ray[0] - middle[0],
    EYE[1] + t * ray[1] - middle[1],
    EYE[2] + t * ray[2] - middle[2],
  ];
  const inv: Quat = [-turn[0], -turn[1], -turn[2], turn[3]];
  const local = qRot(inv, rel);
  return [local[0], local[1]];
}

function scanlineXRange(poly: Vec2[], y: number): Vec2 | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    if ((y0 - y) * (y1 - y) > 0 || y0 === y1) continue;
    const x = x0 + ((y - y0) / (y1 - y0)) * (x1 - x0);
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return lo <= hi ? [lo, hi] : null;
}

function pickRowPictures(pool: number[], count: number, seed: number): number[] {
  const rand = mulberry32(seed);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const forbidden = new Set<number>([out[i - 1], i === count - 1 ? out[0] : -1]);
    const avail = pool.filter((p) => !forbidden.has(p));
    const list = avail.length ? avail : pool;
    out.push(list[Math.floor(rand() * list.length)]);
  }
  return out;
}

export interface WallRow {
  r: number;
  middle: number;
  length: number;
  count: number;
  way: number;
}

export interface WallSlot {
  row: number;
  k: number;
  picture: number;
  over?: boolean;
}

export interface WallLayout {
  width: number;
  height: number;
  size: number;
  pitch: number;
  rise: number;
  turn: Quat;
  middle: Vec3;
  rows: WallRow[];
  slots: WallSlot[];
}

export function buildWall(width: number, height: number, pictureCount: number): WallLayout {
  const size = WALL_CFG.size * Math.sqrt(width * height);
  const pitch = size * WALL_CFG.shape * (1 + WALL_CFG.gap);
  const rise = size + size * WALL_CFG.shape * WALL_CFG.gap;
  const turn = qMul(
    qEuler(0, 0, WALL_CFG.roll),
    qMul(qEuler(-WALL_CFG.tilt, 0, 0), qEuler(0, 0, WALL_CFG.twist)),
  );
  const middle: Vec3 = [0, 0, FOCAL - wallFocal()];
  const corners = (
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as Vec2[]
  ).map(([sx, sy]) => projectOntoWallPlane(turn, middle, (sx * width) / 2, (sy * height) / 2));
  const ys = corners.map((c) => c[1]);
  const rows: WallRow[] = [];
  const slots: WallSlot[] = [];
  const pools =
    pictureCount >= 6
      ? [0, 1].map((p) => Array.from({ length: pictureCount }, (_, i) => i).filter((i) => i % 2 === p))
      : [Array.from({ length: pictureCount }, (_, i) => i)];

  for (let r = Math.ceil((Math.min(...ys) - size / 2) / rise); r * rise < Math.max(...ys) + size / 2; r++) {
    const cy = r * rise;
    let lo = Infinity;
    let hi = -Infinity;
    for (const y of [cy - size / 2, cy, cy + size / 2]) {
      const span = scanlineXRange(corners, y);
      if (span) {
        lo = Math.min(lo, span[0]);
        hi = Math.max(hi, span[1]);
      }
    }
    for (const [cx, cy2] of corners) {
      if (Math.abs(cy2 - cy) <= size / 2) {
        lo = Math.min(lo, cx);
        hi = Math.max(hi, cx);
      }
    }
    if (lo > hi) continue;
    const count = Math.ceil((hi - lo + 2 * pitch) / pitch);
    const rowIdx = rows.length;
    const parity = ((r % 2) + 2) % 2;
    rows.push({ r, middle: (lo + hi) / 2, length: count * pitch, count, way: parity ? -1 : 1 });
    const pool = pools[pools.length > 1 ? parity : 0];
    const pics = pickRowPictures(pool, count, Math.imul(r + 101, 2654435761));
    for (let k = 0; k < pics.length; k++) {
      slots.push({ row: rowIdx, k, picture: pics[k] });
    }
  }
  return { width, height, size, pitch, rise, turn, middle, rows, slots };
}

export function slideWall(wall: WallLayout, offsets: number[], slide: number): void {
  for (let i = 0; i < wall.rows.length; i++) {
    offsets[i] = wall.rows[i].way * WALL_CFG.slide * slide;
  }
}

function wallSlotX(wall: WallLayout, slot: WallSlot, offsets: number[]): number {
  const row = wall.rows[slot.row];
  const raw = slot.k * wall.pitch + (offsets[slot.row] ?? 0);
  const len = row.length;
  return row.middle + ((((raw + len / 2) % len) + len) % len) - len / 2;
}

function wallSlotPose(wall: WallLayout, slot: WallSlot, offsets: number[]): { at: Vec3; q: Quat } {
  const x = wallSlotX(wall, slot, offsets);
  const y = wall.rows[slot.row].r * wall.rise;
  const rot = qRot(wall.turn, [x, y, 0]);
  return {
    at: [wall.middle[0] + rot[0], wall.middle[1] + rot[1], wall.middle[2] + rot[2]],
    q: wall.turn,
  };
}

function wallProject(p: Vec3): Vec2 {
  const f = wallFocal();
  const dz = EYE[2] - p[2];
  return [(f * p[0]) / dz, (-f * p[1]) / dz];
}

function wallSlotVisible(wall: WallLayout, slot: WallSlot, offsets: number[]): boolean {
  const { at, q } = wallSlotPose(wall, slot, offsets);
  const pts: Vec2[] = (
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as Vec2[]
  ).map(([sx, sy]) => {
    const off = qRot(q, [(sx * WALL_CFG.shape * wall.size) / 2, (sy * wall.size) / 2, 0]);
    return wallProject([at[0] + off[0], at[1] + off[1], at[2] + off[2]]);
  });
  const hw = wall.width / 2;
  const hh = wall.height / 2;
  return polyOverlap2D(pts, [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ]);
}

// ============================================================================
// Hero -> Carousel -> Library Wall Passage (mv)
// ============================================================================

const CAROUSEL_CFG = {
  inner: 0.5,
  above: (22 * Math.PI) / 180,
  nearest: 2.6,
  wide: 0.4,
  high: 0.32,
};

interface PassageCarousel {
  centre: Vec3;
  axis: Vec3;
  front: Vec3;
  side: Vec3;
  radius: number;
  count: number;
  width: number;
}

function buildPassageCarousel(vp: ViewportSize, count: number): PassageCarousel {
  const radius = Math.min(CAROUSEL_CFG.wide * vp.width, CAROUSEL_CFG.high * vp.height, FOCAL / CAROUSEL_CFG.nearest);
  const tilt = qEuler(CAROUSEL_CFG.above, 0, 0);
  return {
    centre: [0, 0, 0],
    axis: qRot(tilt, [0, 1, 0]),
    front: qRot(tilt, [0, 0, 1]),
    side: [1, 0, 0],
    radius,
    count,
    width: (1 - CAROUSEL_CFG.inner) * radius,
  };
}

function carouselRadial(c: PassageCarousel, angle: number): Vec3 {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [
    cos * c.front[0] + sin * c.side[0],
    cos * c.front[1] + sin * c.side[1],
    cos * c.front[2] + sin * c.side[2],
  ];
}

function basisToQuat(x: Vec3, y: Vec3, z: Vec3): Quat {
  const tr = x[0] + y[1] + z[2];
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    return [(y[2] - z[1]) * s, (z[0] - x[2]) * s, (x[1] - y[0]) * s, 0.25 / s];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]);
    return [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  }
  if (y[1] > z[2]) {
    const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]);
    return [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s];
}

const carouselAngle = (c: PassageCarousel, idx: number, turn: number) =>
  (2 * Math.PI * idx) / c.count + turn;

function carouselSlotPose(c: PassageCarousel, idx: number, turn: number): { at: Vec3; q: Quat } {
  const r = carouselRadial(c, carouselAngle(c, idx, turn));
  const mid = ((1 + CAROUSEL_CFG.inner) / 2) * c.radius;
  return {
    at: [c.centre[0] + mid * r[0], c.centre[1] + mid * r[1], c.centre[2] + mid * r[2]],
    q: basisToQuat(r, c.axis, cross3(r, c.axis)),
  };
}

function toCarouselCyl(c: PassageCarousel, p: Vec3) {
  const d: Vec3 = [p[0] - c.centre[0], p[1] - c.centre[1], p[2] - c.centre[2]];
  const up = dot3(d, c.axis);
  const f = dot3(d, c.front);
  const s = dot3(d, c.side);
  return { angle: Math.atan2(s, f), out: Math.hypot(f, s), up };
}

function fromCarouselCyl(c: PassageCarousel, angle: number, out: number, up: number): Vec3 {
  const r = carouselRadial(c, angle);
  return [
    c.centre[0] + out * r[0] + up * c.axis[0],
    c.centre[1] + out * r[1] + up * c.axis[1],
    c.centre[2] + out * r[2] + up * c.axis[2],
  ];
}

function spiralOrder(pts: Vec2[], origin: Vec2, ringStep: number): number[] {
  const dists = pts.map((p) => Math.hypot(p[0] - origin[0], p[1] - origin[1]));
  const maxD = Math.max(...dists);
  const band = (i: number) => Math.floor((maxD - dists[i]) / ringStep);
  const ang = (i: number) => Math.atan2(pts[i][1] - origin[1], pts[i][0] - origin[0]);
  return pts
    .map((_, i) => i)
    .sort((a, b) => band(a) - band(b) || (band(a) % 2 ? -1 : 1) * (ang(a) - ang(b)) || a - b);
}

function graphColorPictures(
  initial: number[],
  neighbors: number[][],
  picCount: number,
  preferred: number[][] = [],
): number[] {
  const out = [...initial];
  const counts = new Array<number>(picCount).fill(0);
  for (const p of initial) if (p >= 0) counts[p]++;
  const all = Array.from({ length: picCount }, (_, i) => i);
  for (let i = 0; i < initial.length; i++) {
    if (initial[i] >= 0) continue;
    const used = new Set((neighbors[i] ?? []).map((j) => out[j]).filter((p) => p >= 0));
    const free = all.filter((p) => !used.has(p));
    const pref = free.filter((p) => (preferred[i] ?? all).includes(p));
    const cand = pref.length ? pref : free.length ? free : all;
    let pick = cand[0];
    for (const c of cand) if (counts[c] < counts[pick]) pick = c;
    out[i] = pick;
    counts[pick]++;
  }
  return out;
}

// Landing curve (V_, H_, U_, W_, K_, J_)
const LAND_CFG = {
  spin: 0.25,
  lies: 0.55,
  left: 0.3,
  over: 0.65,
  sway: (6 * Math.PI) / 180,
  swings: 1.2,
  drift: 0.04,
};

function quinticHermite(p0: number, v0: number, a0: number, p1: number, t: number): number {
  const u = clamp(t, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;
  const u4 = u3 * u;
  const u5 = u4 * u;
  return (
    p0 * (1 - 10 * u3 + 15 * u4 - 6 * u5) +
    v0 * (u - 6 * u3 + 8 * u4 - 3 * u5) +
    a0 * (0.5 * u2 - 1.5 * u3 + 1.5 * u4 - 0.5 * u5) +
    p1 * (10 * u3 - 15 * u4 + 6 * u5)
  );
}

const landEase = (t: number) => quinticHermite(0, 0, 0, 1, t);
const landSlope = (t: number) => {
  const u = clamp(t, 0, 1);
  return -4 * u ** 3 + 7 * u ** 4 - 3 * u ** 5;
};
const spinEase = (t: number) => {
  const u = clamp(t / LAND_CFG.spin, 0, 1);
  return LAND_CFG.spin * (u - (u ** 6 - 3 * u ** 5 + 2.5 * u ** 4));
};

const qConj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

interface ThrownState {
  at: Vec3;
  velocity: Vec3;
  curve: Vec3;
  q: Quat;
  spin: Vec3;
}

function evalLandArc(
  thrown: ThrownState,
  target: Vec3,
  ground: { middle: Vec3; turn: Quat },
  u: number,
  dur: number,
  cardSize: number,
  phase: number,
) {
  const sx = qRot(ground.turn, [1, 0, 0]);
  const sy = qRot(ground.turn, [0, 1, 0]);
  const sz = qRot(ground.turn, [0, 0, 1]);
  const toLocal = (p: Vec3): Vec3 => {
    const d: Vec3 = [p[0] - ground.middle[0], p[1] - ground.middle[1], p[2] - ground.middle[2]];
    return [dot3(d, sx), dot3(d, sy), dot3(d, sz)];
  };
  const dirLocal = (v: Vec3): Vec3 => [dot3(v, sx), dot3(v, sy), dot3(v, sz)];
  const p0 = toLocal(thrown.at);
  const p1 = toLocal(target);
  const v0 = dirLocal(thrown.velocity).map((v) => v * dur) as Vec3;
  const a0 = dirLocal(thrown.curve).map((v) => v * dur * dur) as Vec3;
  const over = LAND_CFG.over;
  const xy: Vec2 = [
    quinticHermite(p0[0], v0[0] * over, a0[0] * over * over, p1[0], u / over),
    quinticHermite(p0[1], v0[1] * over, a0[1] * over * over, p1[1], u / over),
  ];
  const lies = LAND_CFG.lies;
  const zMid = p0[2] * LAND_CFG.left;
  const zVel = -zMid / (1 - lies);
  const z =
    u < lies
      ? quinticHermite(p0[2], v0[2] * lies, a0[2] * lies * lies, zMid, u / lies) +
        zVel * lies * landSlope(u / lies)
      : quinticHermite(zMid, zVel * (1 - lies), 0, 0, (u - lies) / (1 - lies));
  const clearZ = 14 + cardSize * 0.5 * Math.sin(LAND_CFG.sway);
  let k = 0;
  if (zMid > clearZ) {
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const m = (k + hi) / 2;
      if (zMid * (1 - m - 4 * m ** 3 + 7 * m ** 4 - 3 * m ** 5) > clearZ) k = m;
      else hi = m;
    }
  }
  const settleU = lies + (1 - lies) * k;
  const swayEnv = landEase((u - lies) / 0.3) * (1 - landEase((u - settleU + 0.25) / 0.25));
  const swayAng = 2 * Math.PI * LAND_CFG.swings * u + phase;
  const dirAng = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
  const perp: Vec2 = [-Math.sin(dirAng), Math.cos(dirAng)];
  const drift = LAND_CFG.drift * cardSize * swayEnv * Math.sin(swayAng);
  const at: Vec3 = [0, 1, 2].map(
    (c) =>
      ground.middle[c] +
      sx[c] * (xy[0] + perp[0] * drift) +
      sy[c] * (xy[1] + perp[1] * drift) +
      sz[c] * z,
  ) as Vec3;
  const spinQ = (t: number) => qAxisAngle(thrown.spin.map((v) => v * dur * t) as Vec3);
  const endSpin = qMul(spinQ(spinEase(1)), thrown.q);
  const deltaQ = qMul(ground.turn, qConj(endSpin));
  const rockAxis = [0, 1, 2].map((c) => sx[c] * perp[1] - sy[c] * perp[0]) as Vec3;
  const rockQ = qAxisAngle(rockAxis.map((v) => v * LAND_CFG.sway * swayEnv * Math.cos(swayAng)) as Vec3);
  return {
    at,
    q: qMul(rockQ, qMul(qNlerp([0, 0, 0, 1], deltaQ, landEase(u / lies)), qMul(spinQ(spinEase(u)), thrown.q))),
    over: landEase(u / over),
  };
}

// Carousel schedule (X_, Q_, $_)
const SCHED_CFG = {
  gathers: 0.5,
  comes: 0.13,
  still: 0.01,
  slides: 8,
  past: 0,
  rests: 0.03,
  ramp: 0.2,
};

const quarticRamp = (t: number) => t * t * t - (t * t * t * t) / 2;

interface PassageSchedule {
  n: number;
  times: number[];
  comes: number[];
  sets: number[];
  seats: number[];
  goes: number[];
  slides: number[];
  lets: number[];
  gate: number;
  turn: (p: number) => number;
  pace: (p: number) => number;
}

function assignScheduleOrder(sched: PassageSchedule, slotToTime: number[]): PassageSchedule {
  const sets = slotToTime.map((t) => sched.times[t]);
  return {
    ...sched,
    comes: slotToTime.map((_, i) => i).sort((a, b) => slotToTime[a] - slotToTime[b]),
    sets,
    seats: sets.map((t) => t + SCHED_CFG.comes),
  };
}

function buildSchedule(n: number): PassageSchedule {
  const stepAng = (2 * Math.PI) / n;
  const [c0, c1] = HERO_TIMING.carousel;
  const slideSpan = SCHED_CFG.slides;
  const tStart = c1;
  const slotDur = (HERO_LAND_LAUNCH - tStart) / (n - 1 + slideSpan);
  const rampDur = slideSpan * slotDur;
  const tFull = tStart + rampDur;
  const fullRate = stepAng / slotDur;
  const inRamp = SCHED_CFG.ramp * (c1 - c0);
  const gatherRate = (2 * Math.PI * SCHED_CFG.gathers) / (c1 - c0 - inRamp / 2);

  const turn = (p: number) => {
    if (p <= c0) return 0;
    if (p <= c0 + inRamp) return gatherRate * inRamp * quarticRamp((p - c0) / inRamp);
    let ang = gatherRate * (inRamp / 2 + Math.min(p, c1) - c0 - inRamp);
    if (p <= c1) return ang;
    ang +=
      gatherRate * (Math.min(p, tFull) - c1) +
      (fullRate - gatherRate) * rampDur * quarticRamp(Math.min(1, (p - c1) / rampDur));
    if (p <= tFull) return ang;
    ang += fullRate * (Math.min(p, HERO_LAND_LAUNCH) - tFull);
    if (p <= HERO_LAND_LAUNCH) return ang;
    const rem = Math.min(1, (p - HERO_LAND_LAUNCH) / rampDur);
    return ang + fullRate * rampDur * (rem - quarticRamp(rem));
  };

  const pace = (p: number) => {
    const eps = 1e-6;
    return (turn(p + eps) - turn(p - eps)) / (2 * eps);
  };

  const times = Array.from(
    { length: n },
    (_, i) => c0 + SCHED_CFG.still + ((c1 - SCHED_CFG.comes - c0 - SCHED_CFG.still) * i) / Math.max(1, n - 1),
  );
  const h = Math.round((Math.PI / 2 - turn(tFull)) / stepAng);
  const gate = h * stepAng + turn(tFull);
  const goes = Array.from({ length: n }, (_, i) => (((h - i) % n) + n) % n);
  const slides = new Array<number>(n).fill(0);
  const lets = new Array<number>(n).fill(0);
  for (let i = 0; i < goes.length; i++) {
    slides[goes[i]] = tStart + i * slotDur;
    lets[goes[i]] = tFull + i * slotDur;
  }
  const identity = Array.from({ length: n }, (_, i) => i);
  return assignScheduleOrder(
    { n, times, comes: [], sets: [], seats: [], goes, slides, lets, gate, turn, pace },
    identity,
  );
}

const BAKE_START_H = HERO_TIMING.freeze[1] * HERO_TIMING.scroll;
const DOOR_KEY_BASE = 1e7;
const WALL_KEY_BASE = 2e7;
const PAD_PX = 14;
const MIN_LATCH = 0.35;
const ID_QUAT: Quat = [0, 0, 0, 1];
const FLIP_Y_QUAT: Quat = [0, 1, 0, 0];

interface PassageCast {
  carousel: PassageCarousel;
  schedule: PassageSchedule;
  keys: number[];
  pictures: number[];
  from: CardPose[];
  start: Array<{ angle: number; out: number; up: number; wrap: number }>;
  clear: number[];
  latch: number[];
  door: (idx: number) => void;
  lands: number[];
  over: boolean[];
  thrown: ThrownState;
  ground: { middle: Vec3; turn: Quat };
  rest: number[];
  wall: WallLayout | null;
  round?: [number, number, number, number];
}

export interface PackedPassageStep {
  last: Float64Array | OrderState;
  airs: Float64Array | Map<number, PaperAirState>;
}

export interface PassageEngineOptions {
  aspects: number[];
  count: number;
  still?: boolean;
  fed?: boolean;
  budget?: number;
}

export interface PassageStepInput {
  progress: number;
  wall: Rect | null;
  slide?: number;
  over?: number;
  heights?: number;
}

export interface PassageEngine {
  readonly world: HeroWorld;
  readonly progress: number;
  readonly box: Rect | null;
  readonly wall: WallLayout | null;
  readonly cut: Rect | null;
  readonly frame: ViewportSize;
  readonly castInput: { poses: HeroSheetPose[]; slid: number } | null;
  readonly stepsMade: number;
  readonly casts: number;
  readonly made: boolean;
  shown(p?: number): Vec2[];
  middle(): Vec2;
  shapeOf(pic: number): Vec2;
  lensAt(p: number): LensState;
  castFrom(poses: HeroSheetPose[], wallRect: Rect | null, slid: number): void;
  makeOne(): boolean;
  packed(from: number, to?: number): Array<{ last: Float64Array; airs: Float64Array }>;
  feed(msg: { cast: number; steps: PackedPassageStep[]; done: boolean }): void;
  ahead(heights: number): { cards: CardPose[]; lens: LensState };
  resize(vp: ViewportSize): void;
  step(dt: number, ptr?: PointerState, input?: PassageStepInput): CardPose[];
}

export function createPassage(opts: PassageEngineOptions): PassageEngine {
  let vp: ViewportSize = { width: 1, height: 1 };
  const world = createHeroWorld({ frame: vp, aspects: opts.aspects, count: opts.count });
  const shapeOf = (pic: number): Vec2 => aspectShape(opts.aspects[pic]);

  let wall: WallLayout | null = null;
  let wallRect: Rect | null = null;
  const rowOffsets: number[] = [];
  let liveCards = new Map<number, CardPose>();
  let cast: PassageCast | null = null;
  let curProgress = 0;
  let cutRect: Rect | null = null;
  let airMap = new Map<number, PaperAirState>();
  let orderState: OrderState = EMPTY_ORDER_STATE;
  let bake: { steps: PackedPassageStep[]; done: boolean } | null = null;
  let castId = 0;
  let airFade: { from: Map<number, PaperAirState>; at: number } | null = null;
  let usedBake = false;
  let lastCastInput: { poses: HeroSheetPose[]; slid: number } | null = null;

  const getOrder = (st: PackedPassageStep): OrderState => {
    if (st.last instanceof Float64Array) st.last = unpackOrderState(st.last);
    return st.last;
  };
  const getAirs = (st: PackedPassageStep): Map<number, PaperAirState> => {
    if (st.airs instanceof Float64Array) st.airs = unpackAirMap(st.airs);
    return st.airs;
  };

  const heroCardSize = () => 325 * frameScale(vp);
  const projectPt = (p: Vec3): Vec2 => {
    const dz = Math.max(1, FOCAL - p[2]);
    return [(FOCAL * p[0]) / dz, (-FOCAL * p[1]) / dz];
  };
  const rectOffset = (r: Rect): Vec2 => [
    r.left + r.width / 2 - vp.width / 2,
    r.top + r.height / 2 - vp.height / 2,
  ];

  const wallCard = (slotIdx: number, offsets = rowOffsets): CardPose | null => {
    if (!wall || !wallRect) return null;
    const slot = wall.slots[slotIdx];
    const { at, q } = wallSlotPose(wall, slot, offsets);
    const rot = slot.over ? qMul(q, FLIP_Y_QUAT) : q;
    return { ...makeCard(WALL_KEY_BASE + slotIdx, slot.picture, at, rot, wall.size), corner: WALL_CFG.corner };
  };

  const carouselCard = (
    car: PassageCarousel,
    idx: number,
    key: number,
    pic: number,
    turn: number,
    flipped = false,
  ): CardPose => {
    const { at, q } = carouselSlotPose(car, idx, turn);
    const rot = flipped ? qMul(q, FLIP_Y_QUAT) : q;
    return { ...makeCard(key, pic, at, rot, car.width / shapeOf(pic)[0]), corner: WALL_CFG.corner };
  };

  const wallNeighbors = (w: WallLayout): number[][] =>
    w.slots.map((s1, i) =>
      w.slots.flatMap((s2, j) => {
        if (j === i) return [];
        const r1 = w.rows[s1.row];
        const r2 = w.rows[s2.row];
        if (r1.r === r2.r) {
          const d = (((s2.k - s1.k) % r1.count) + r1.count) % r1.count;
          return d === 1 || d === r1.count - 1 ? [j] : [];
        }
        return Math.abs(r1.r - r2.r) === 1 &&
          Math.abs(wallSlotX(w, s1, rowOffsets) - wallSlotX(w, s2, rowOffsets)) < w.pitch
          ? [j]
          : [];
      }),
    );

  const rowPreferred = (w: WallLayout, slotIdx: number): number[] => {
    const all = opts.aspects.map((_, i) => i);
    if (all.length < 6) return all;
    const p = ((w.rows[w.slots[slotIdx].row].r % 2) + 2) % 2;
    return all.filter((i) => i % 2 === p);
  };

  const startCyl = (car: PassageCarousel, sched: PassageSchedule, slot: number, card: CardPose) => {
    const cyl = toCarouselCyl(car, card.at);
    const target = carouselAngle(car, slot, sched.turn(sched.sets[slot]));
    return { ...cyl, wrap: Math.round((target - cyl.angle) / (2 * Math.PI)) };
  };

  const clearRadius = (car: PassageCarousel, count: number, pic: number) => {
    const [w, h] = shapeOf(pic);
    const diag = (car.width / w) * (Math.hypot(w, h) / 2) + PAD_PX;
    return Math.max(car.radius + diag, diag / Math.sin((4 * Math.PI) / count));
  };

  const latchPoint = (startOut: number, clearR: number, midR: number) => {
    const ratio = (Math.max(startOut, clearR) - clearR) / (Math.max(startOut, clearR) - midR);
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (septic(m) < ratio) lo = m;
      else hi = m;
    }
    return hi;
  };

  const seatPos = (
    car: PassageCarousel,
    sched: PassageSchedule,
    slot: number,
    cyl: { angle: number; out: number; up: number; wrap: number },
    clearR: number,
    latch: number,
    u: number,
    p: number,
  ): Vec3 => {
    const midR = ((1 + CAROUSEL_CFG.inner) / 2) * car.radius;
    const l = Math.max(latch, MIN_LATCH);
    const t0 = sched.sets[slot];
    const dur = sched.seats[slot] - t0;
    let ang = carouselAngle(car, slot, sched.turn(p));
    if (u < l) {
      const s = u / l;
      const tJoin = t0 + l * dur;
      const eps = 1e-4;
      const targetAng = carouselAngle(car, slot, sched.turn(tJoin));
      const vJoin = sched.pace(tJoin) * dur * l;
      const aJoin = ((sched.pace(tJoin + eps) - sched.pace(tJoin - eps)) / (2 * eps)) * (dur * l) ** 2;
      const a0 = cyl.angle + 2 * Math.PI * cyl.wrap;
      ang =
        a0 +
        (targetAng - a0) * (10 * s ** 3 - 15 * s ** 4 + 6 * s ** 5) +
        vJoin * (-4 * s ** 3 + 7 * s ** 4 - 3 * s ** 5) +
        aJoin * (0.5 * s ** 3 - s ** 4 + 0.5 * s ** 5);
    }
    const exp = cyl.out > clearR && latch > 0 && latch < l ? Math.log(latch) / Math.log(l) : 1;
    const out = lerp(cyl.out, midR, septic(u ** exp));
    return fromCarouselCyl(car, ang, out, lerp(cyl.up, 0, septic(u)));
  };

  const angleDeltaCost = (
    car: PassageCarousel,
    sched: PassageSchedule,
    slot: number,
    startAng: number,
    t0: number,
    latch: number,
  ) => {
    const diff = carouselAngle(car, slot, sched.turn(t0)) - startAng;
    const t1 = t0 + latch * SCHED_CFG.comes;
    return {
      by: Math.atan2(Math.sin(diff), Math.cos(diff)) + sched.turn(t1) - sched.turn(t0),
      goes: sched.pace(t1) * SCHED_CFG.comes * latch,
    };
  };

  const buildCast = (poses = world.poses()): PassageCast => {
    const heroCards = poses
      .filter((s) => !s.wrapped || s.s + heroCardSize() / 2 > 0)
      .map((s) => sheetToCard(s, heroCardSize()));
    const visSlots = wall
      ? wall.slots.flatMap((slot, idx) => (wallSlotVisible(wall!, slot, rowOffsets) ? [idx] : []))
      : [];
    const n = Math.max(2, heroCards.length, visSlots.length);
    const car = buildPassageCarousel(vp, n);
    const sched = buildSchedule(n);
    const gateDir = carouselRadial(car, sched.gate);
    const gateTan: Vec3 = [0, 1, 2].map(
      (c) => -Math.sin(sched.gate) * car.front[c] + Math.cos(sched.gate) * car.side[c],
    ) as Vec3;
    const throwR = car.radius * (1 + SCHED_CFG.past) + car.width / 2 + PAD_PX;
    const throwRate = sched.pace(sched.lets[sched.goes[Math.min(1, n - 1)]]);
    const thrown: ThrownState = {
      at: [0, 1, 2].map((c) => car.centre[c] + throwR * gateDir[c]) as Vec3,
      velocity: gateTan.map((v) => v * throwR * throwRate) as Vec3,
      curve: gateDir.map((v) => -v * throwR * throwRate * throwRate) as Vec3,
      q: basisToQuat(gateDir, car.axis, cross3(gateDir, car.axis)),
      spin: car.axis.map((v) => v * throwRate) as Vec3,
    };

    const wallXY = (p: Vec3): Vec2 => {
      const d: Vec3 = [p[0] - wall!.middle[0], p[1] - wall!.middle[1], p[2] - wall!.middle[2]];
      return [dot3(d, qRot(wall!.turn, [1, 0, 0])), dot3(d, qRot(wall!.turn, [0, 1, 0]))];
    };
    const orderedSlots = wall
      ? spiralOrder(
          visSlots.map((idx) => wallXY(wallSlotPose(wall!, wall!.slots[idx], rowOffsets).at)),
          wallXY(thrown.at),
          0.9 * wall.rise,
        ).map((i) => visSlots[i])
      : [];
    if (wall && orderedSlots.length < n) {
      const seen = new Set(orderedSlots);
      const rest = wall.slots
        .map((_, idx) => idx)
        .filter((idx) => !seen.has(idx))
        .sort(
          (a, b) =>
            Math.hypot(...wallProject(wallSlotPose(wall!, wall!.slots[a], rowOffsets).at)) -
            Math.hypot(...wallProject(wallSlotPose(wall!, wall!.slots[b], rowOffsets).at)),
        );
      orderedSlots.push(...rest.slice(0, n - orderedSlots.length));
    }

    const lands = new Array<number>(n).fill(-1);
    for (let i = 0; i < sched.goes.length; i++) lands[sched.goes[i]] = orderedSlots[i] ?? -1;

    const wNeigh = wall ? wallNeighbors(wall) : [];
    const slotToCar = new Map<number, number>();
    for (let i = 0; i < lands.length; i++) if (lands[i] >= 0) slotToCar.set(lands[i], i);

    const carNeigh = (slot: number) => [
      (slot + n - 1) % n,
      (slot + 1) % n,
      ...(lands[slot] >= 0 ? wNeigh[lands[slot]].flatMap((s) => (slotToCar.has(s) ? [slotToCar.get(s)!] : [])) : []),
    ];

    const midR = ((1 + CAROUSEL_CFG.inner) / 2) * car.radius;
    const heroCyl = heroCards.map((c) => toCarouselCyl(car, c.at));
    const heroLatch = heroCards.map((c, idx) =>
      Math.max(latchPoint(heroCyl[idx].out, clearRadius(car, n, c.picture), midR), MIN_LATCH),
    );
    const matchCost = (hIdx: number, slot: number, t0: number) => {
      const { by, goes } = angleDeltaCost(car, sched, slot, heroCyl[hIdx].angle, t0, heroLatch[hIdx]);
      return Math.abs(by - goes / 2) + 4 * Math.max(0, 0.4 * goes - by) + Math.max(0, by - goes / 2);
    };

    const byAngle = heroCards.map((_, i) => i).sort((a, b) => heroCyl[b].angle - heroCyl[a].angle);
    let maxGapIdx = 0;
    for (let i = 0; i < byAngle.length; i++) {
      const gap = (idx: number) =>
        (((heroCyl[byAngle[idx]].angle - heroCyl[byAngle[(idx + 1) % byAngle.length]].angle) % (2 * Math.PI)) +
          2 * Math.PI) %
        (2 * Math.PI);
      if (gap(i) > gap(maxGapIdx)) maxGapIdx = i;
    }
    const heroOrder = byAngle.map((_, i) => byAngle[(maxGapIdx + 1 + i) % byAngle.length]);

    const assigned: Array<CardPose | null> = new Array(n).fill(null);
    const slotTimeIdx = new Array<number>(n).fill(-1);
    const canFit = (slot: number, tIdx: number) =>
      sched.times[tIdx] + SCHED_CFG.comes <= sched.slides[slot] - SCHED_CFG.rests;

    let lastTimeIdx = -1;
    for (let k = 0; k < heroOrder.length; k++) {
      const hIdx = heroOrder[k];
      const approx = Math.round((k * (n - 1)) / Math.max(1, heroOrder.length - 1));
      const lo = Math.max(lastTimeIdx + 1, approx - 1);
      const hi = Math.min(n - (heroOrder.length - k), approx + 1);
      const noDup = (slot: number) =>
        !carNeigh(slot).some((nb) => nb !== slot && assigned[nb]?.picture === heroCards[hIdx].picture);
      let best = { cost: Infinity, slot: -1, tIdx: -1 };
      for (const tier of [2, 1, 0]) {
        for (let tIdx = lo; tIdx <= Math.max(lo, hi); tIdx++) {
          for (let slot = 0; slot < n; slot++) {
            if (assigned[slot]) continue;
            if (tier > 0 && !canFit(slot, tIdx)) continue;
            if (tier > 1 && !noDup(slot)) continue;
            const cost = matchCost(hIdx, slot, sched.times[tIdx]);
            if (cost < best.cost) best = { cost, slot, tIdx };
          }
        }
        if (best.slot >= 0) break;
      }
      assigned[best.slot] = heroCards[hIdx];
      slotTimeIdx[best.slot] = best.tIdx;
      lastTimeIdx = best.tIdx;
    }

    const usedTimes = new Set(slotTimeIdx.filter((t) => t >= 0));
    const nearestAssigned = (tIdx: number) => {
      let best = -1;
      for (let slot = 0; slot < n; slot++) {
        if (assigned[slot] && (best < 0 || Math.abs(slotTimeIdx[slot] - tIdx) < Math.abs(slotTimeIdx[best] - tIdx))) {
          best = slot;
        }
      }
      return best;
    };
    for (let tIdx = n - 1; tIdx >= 0; tIdx--) {
      if (usedTimes.has(tIdx)) continue;
      const ref = nearestAssigned(tIdx);
      const aimAng = ref >= 0 ? carouselAngle(car, ref, sched.turn(sched.times[tIdx])) + Math.PI : 0;
      let pick = -1;
      let bestErr = Infinity;
      for (const strict of [true, false]) {
        for (let slot = 0; slot < n; slot++) {
          if (assigned[slot] || slotTimeIdx[slot] >= 0 || (strict && !canFit(slot, tIdx))) continue;
          const diff = carouselAngle(car, slot, sched.turn(sched.times[tIdx])) - aimAng;
          const err = Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff)));
          if (err < bestErr) {
            pick = slot;
            bestErr = err;
          }
        }
        if (pick >= 0) break;
      }
      slotTimeIdx[pick] = tIdx;
    }

    const finalSched = assignScheduleOrder(sched, slotTimeIdx);
    const keys = assigned.map((c, idx) => c?.key ?? DOOR_KEY_BASE + idx);
    const over = assigned.map((c, idx) => {
      if (!c) return false;
      const targetQ = carouselSlotPose(car, idx, finalSched.turn(finalSched.sets[idx])).q;
      const tiltErr = (q: Quat) => {
        const d = qMul(qConj(q), c.q);
        return Math.hypot(d[0], d[1]);
      };
      return tiltErr(qMul(targetQ, FLIP_Y_QUAT)) < tiltErr(targetQ);
    });

    const pictures = new Array<number>(n).fill(0);
    const slotToGo = new Array<number>(n);
    for (let i = 0; i < finalSched.goes.length; i++) slotToGo[finalSched.goes[i]] = i;
    const colored = graphColorPictures(
      finalSched.goes.map((slot) => assigned[slot]?.picture ?? -1),
      finalSched.goes.map((slot) => carNeigh(slot).map((nb) => slotToGo[nb])),
      opts.aspects.length,
      finalSched.goes.map((slot) => (wall && lands[slot] >= 0 ? rowPreferred(wall, lands[slot]) : [])),
    );
    for (let i = 0; i < finalSched.goes.length; i++) pictures[finalSched.goes[i]] = colored[i];

    if (wall) {
      for (const slot of wall.slots) slot.over = false;
      for (let i = 0; i < lands.length; i++) {
        if (lands[i] >= 0) {
          wall.slots[lands[i]].picture = pictures[i];
          wall.slots[lands[i]].over = over[i];
        }
      }
      const landedSet = new Set(lands);
      const wallColored = graphColorPictures(
        wall.slots.map((s, idx) => (landedSet.has(idx) ? s.picture : -1)),
        wNeigh,
        opts.aspects.length,
        wall.slots.map((_, idx) => rowPreferred(wall!, idx)),
      );
      for (let i = 0; i < wall.slots.length; i++) wall.slots[i].picture = wallColored[i];
    }

    const makeDoorCard = (slot: number): CardPose => {
      const target = carouselCard(car, slot, keys[slot], pictures[slot], finalSched.turn(finalSched.sets[slot]));
      const dz = FOCAL - target.at[2];
      const localCorners = cardCorners({ ...target, at: [0, 0, 0] }, ...shapeOf(target.picture));
      const inView = (at: Vec3) =>
        localCorners.some((c) => {
          const [px, py] = projectPt([at[0] + c[0], at[1] + c[1], at[2] + c[2]]);
          return Math.abs(px) < vp.width / 2 && Math.abs(py) < vp.height / 2;
        });
      const atAngle = (ang: number): CardPose => {
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        const edge = Math.min(
          vp.width / 2 / Math.max(1e-6, Math.abs(cos)),
          vp.height / 2 / Math.max(1e-6, Math.abs(sin)),
        );
        const pos = (r: number): Vec3 => [(cos * r * dz) / FOCAL, (-sin * r * dz) / FOCAL, target.at[2]];
        let r = edge + PAD_PX;
        while (inView(pos(r))) r += PAD_PX;
        return { ...target, at: pos(r + PAD_PX) };
      };
      const cr = clearRadius(car, n, pictures[slot]);
      const cache = new Map<number, number>();
      const residual = (ang: number) => {
        const hit = cache.get(ang);
        if (hit !== undefined) return hit;
        const cyl = toCarouselCyl(car, atAngle(ang).at);
        const l = Math.max(latchPoint(cyl.out, cr, midR), MIN_LATCH);
        const { by, goes } = angleDeltaCost(car, finalSched, slot, cyl.angle, finalSched.sets[slot], l);
        const err = Math.atan2(Math.sin(by - goes / 2), Math.cos(by - goes / 2));
        cache.set(ang, err);
        return err;
      };
      let bestAng = 0;
      for (let i = 1; i < 72; i++) {
        const a = (2 * Math.PI * i) / 72;
        if (Math.abs(residual(a)) < Math.abs(residual(bestAng))) bestAng = a;
      }
      const bracket = [bestAng - (2 * Math.PI) / 72, bestAng + (2 * Math.PI) / 72].find(
        (a) => Math.sign(residual(a)) !== Math.sign(residual(bestAng)),
      );
      if (bracket === undefined) return atAngle(bestAng);
      let lo = bestAng;
      let hi = bracket;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (Math.sign(residual(mid)) === Math.sign(residual(lo))) lo = mid;
        else hi = mid;
      }
      return atAngle((lo + hi) / 2);
    };

    const from: CardPose[] = [];
    const start: Array<{ angle: number; out: number; up: number; wrap: number }> = [];
    const clear: number[] = [];
    const latch: number[] = [];
    const register = (slot: number, card: CardPose) => {
      from[slot] = card;
      start[slot] = startCyl(car, finalSched, slot, card);
      clear[slot] = clearRadius(car, n, card.picture);
      latch[slot] = latchPoint(start[slot].out, clear[slot], midR);
    };
    for (let slot = 0; slot < assigned.length; slot++) {
      if (assigned[slot]) register(slot, assigned[slot]!);
    }
    const door = (slot: number) => {
      if (!from[slot]) register(slot, makeDoorCard(slot));
    };
    const landed = new Set(lands);

    return {
      carousel: car,
      schedule: finalSched,
      keys,
      pictures,
      from,
      start,
      clear,
      latch,
      door,
      lands,
      over,
      thrown,
      ground: wall ? { middle: wall.middle, turn: wall.turn } : { middle: [0, 0, 0], turn: [0, 0, 0, 1] },
      rest: (wall?.slots ?? []).flatMap((_, idx) => (landed.has(idx) ? [] : [idx])),
      wall,
    };
  };

  const liveSource = (c: PassageCast, slot: number, frozen = false): CardPose =>
    (c.keys[slot] < DOOR_KEY_BASE && !frozen ? liveCards.get(c.keys[slot]) : undefined) ?? c.from[slot];

  const gatherCard = (
    c: PassageCast,
    slot: number,
    target: CardPose,
    u: number,
    p: number,
    frozen = false,
  ): CardPose => {
    c.door(slot);
    const src = liveSource(c, slot, frozen);
    const baseAt = c.from[slot].at;
    const remain = 1 - septic(u);
    const l = septic(u / Math.max(c.latch[slot], MIN_LATCH));
    const sched = c.schedule;
    const baseQ = carouselSlotPose(c.carousel, slot, sched.turn(sched.sets[slot])).q;
    const refQ = c.over[slot] ? qMul(baseQ, FLIP_Y_QUAT) : baseQ;
    const relQ = qMul(qConj(refQ), src.q);
    const twistQ: Quat = Math.hypot(relQ[2], relQ[3]) > 1e-6 ? qNorm([0, 0, relQ[2], relQ[3]]) : ID_QUAT;
    const swingRaw = qMul(relQ, qConj(twistQ));
    const swingQ: Quat = swingRaw[3] < 0 ? (swingRaw.map((v) => -v) as Quat) : swingRaw;
    const twistAng = 2 * Math.atan2(twistQ[2], twistQ[3]);
    const twistRem = Math.atan2(Math.sin(twistAng), Math.cos(twistAng)) * (1 - septic(u));
    const spinAng = sched.turn(p) - sched.turn(sched.sets[slot]);
    const basePos = seatPos(c.carousel, sched, slot, c.start[slot], c.clear[slot], c.latch[slot], u, p);
    return {
      ...lerpCard(src, target, septic(u)),
      at: [
        basePos[0] + (src.at[0] - baseAt[0]) * remain,
        basePos[1] + (src.at[1] - baseAt[1]) * remain,
        basePos[2] + (src.at[2] - baseAt[2]) * remain,
      ],
      q: qMul(
        qAxisAngle(c.carousel.axis.map((v) => v * spinAng * l) as Vec3),
        qMul(refQ, qMul(qSlerp(swingQ, ID_QUAT, l), qAxisAngle([0, 0, twistRem]))),
      ),
    };
  };

  const slideOutCard = (c: PassageCast, slot: number, base: CardPose, u: number, p: number): CardPose => {
    const r = c.carousel.radius;
    const out = lerp(((1 + CAROUSEL_CFG.inner) / 2) * r, r * (1 + SCHED_CFG.past) + c.carousel.width / 2 + PAD_PX, quintic(u));
    const dir = carouselRadial(c.carousel, carouselAngle(c.carousel, slot, c.schedule.turn(p)));
    return {
      ...base,
      at: [c.carousel.centre[0] + out * dir[0], c.carousel.centre[1] + out * dir[1], c.carousel.centre[2] + out * dir[2]],
    };
  };

  const landCard = (c: PassageCast, slot: number, src: CardPose, dst: CardPose, u: number): CardPose => {
    const sz = lerp(src.size, dst.size, landEase(u / LAND_CFG.over));
    const arc = evalLandArc(c.thrown, dst.at, c.ground, u, HERO_TIMING.fly, sz, 2.4 * slot);
    const q = c.over[slot] ? qMul(arc.q, FLIP_Y_QUAT) : arc.q;
    return {
      ...src,
      at: arc.at,
      q,
      size: sz,
      corner: lerp(src.corner, dst.corner, arc.over),
    };
  };

  interface PassageItem {
    card: CardPose;
    goal: CardPose;
    twin?: number;
  }

  const evalCards = (p = curProgress, offsets = rowOffsets, frozen = false): PassageItem[] => {
    if (!cast) {
      return world.poses().map((sh) => {
        const card = sheetToCard(sh, heroCardSize());
        return { card, goal: card };
      });
    }
    const c = cast;
    const sched = c.schedule;
    const turn = sched.turn(p);
    const list: PassageItem[] = [];
    for (let slot = 0; slot < c.keys.length; slot++) {
      const key = c.keys[slot];
      const carPose = carouselCard(c.carousel, slot, key, c.pictures[slot], turn, c.over[slot]);
      const landTarget = c.lands[slot] >= 0 ? wallCard(c.lands[slot], offsets) : null;
      if (p <= sched.sets[slot]) {
        if (key < DOOR_KEY_BASE) list.push({ card: liveSource(c, slot, frozen), goal: carPose });
      } else if (p < sched.seats[slot]) {
        const u = (p - sched.sets[slot]) / (sched.seats[slot] - sched.sets[slot]);
        list.push({ card: gatherCard(c, slot, carPose, u, p, frozen), goal: carPose });
      } else if (!landTarget || p <= sched.slides[slot]) {
        list.push({ card: carPose, goal: carPose });
      } else if (p < sched.lets[slot]) {
        const u = (p - sched.slides[slot]) / (sched.lets[slot] - sched.slides[slot]);
        list.push({ card: slideOutCard(c, slot, carPose, u, p), goal: landTarget });
      } else {
        const u = (p - sched.lets[slot]) / HERO_TIMING.fly;
        if (u >= 1) list.push({ card: landTarget, goal: landTarget, twin: key });
        else list.push({ card: landCard(c, slot, carPose, landTarget, u), goal: landTarget, twin: landTarget.key });
      }
    }
    const clipFlag = p >= HERO_TIMING.carousel[1] ? 1 : 0;
    const out = list.map((item) => ({ ...item, card: { ...item.card, clip: clipFlag } }));
    for (const slotIdx of c.rest) {
      const wc = wallCard(slotIdx, offsets);
      if (wc && wall && wallSlotVisible(wall, wall.slots[slotIdx], offsets)) {
        out.push({ card: { ...wc, clip: 2 }, goal: wc });
      }
    }
    return out;
  };

  const applyAirLive = (items: PassageItem[], dt: number): PassageItem[] => {
    const next = new Map<number, PaperAirState>();
    const res = items.map(({ card, goal, twin }) => {
      const prev = airMap.get(card.key) ?? (twin !== undefined ? airMap.get(twin) : undefined);
      const stepped = stepPaperAir(prev, card.at, card.q, dt);
      const [bent, air] = blendCardAir(card, { ...stepped, line: prev?.line, aim: prev?.aim }, dt);
      next.set(card.key, air);
      return { card: bent, goal, twin };
    });
    airMap = next;
    return res;
  };

  const relaxAirLive = (items: PassageItem[], dt: number): PassageItem[] => {
    const next = new Map<number, PaperAirState>();
    const res = items.map((item) => {
      const prev = airMap.get(item.card.key);
      if (!prev) return item;
      const stepped = relaxPaperAir(prev, item.card.at, dt);
      const [bent, air] = blendCardAir(item.card, { ...stepped, line: prev.line, aim: prev.aim }, dt);
      next.set(item.card.key, air);
      return { ...item, card: bent };
    });
    airMap = next;
    return res;
  };

  const shownPoly = (p = curProgress): Vec2[] => {
    const t = easeInOutCubicRange(p, HERO_TIMING.land);
    const zoom = 1 + (WALL_CFG.lens - 1) * t;
    const [sx, sy] = wallRect ? rectOffset(wallRect) : [0, 0];
    return (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as Vec2[]
    ).map(([cx, cy]): Vec2 => [((cx * vp.width) / 2 - sx * t) / zoom, ((cy * vp.height) / 2 - sy * t) / zoom]);
  };

  const cardsBounds = (cards: CardPose[]): [number, number, number, number] => {
    const pts = cards.flatMap((c) => cardCorners(c, ...shapeOf(c.picture)).map(projectPt));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  const computeCut = (box: Rect, c: PassageCast, cards: CardPose[]): Rect => {
    const maskStart = HERO_TIMING.mask[0];
    if (curProgress > maskStart && !c.round) {
      c.round = cardsBounds(evalCards(maskStart, []).map((it) => it.card));
    }
    const [x0, y0, x1, y1] = curProgress > maskStart && c.round ? c.round : cardsBounds(cards);
    const landT = easeInOutCubicRange(curProgress, HERO_TIMING.land);
    const zoom = 1 + (WALL_CFG.lens - 1) * landT;
    const [sx, sy] = rectOffset(box);
    const left = Math.min(box.left, vp.width / 2 + x0 * zoom + sx * landT);
    const top = Math.min(box.top, vp.height / 2 + y0 * zoom + sy * landT);
    const right = Math.max(box.left + box.width, vp.width / 2 + x1 * zoom + sx * landT);
    const bottom = Math.max(box.top + box.height, vp.height / 2 + y1 * zoom + sy * landT);
    const v = lerpRectBox(
      easeInOutCubicRange(curProgress, HERO_TIMING.mask),
      { left, top, width: right - left, height: bottom - top },
      box,
    );
    return { left: v.left, top: v.top, width: v.right - v.left, height: v.bottom - v.top };
  };

  const sortItems = (items: PassageItem[], prevOrder: OrderState, p = curProgress) => {
    const alias = new Map<number, number>();
    for (const { card, twin } of items) {
      if (twin !== undefined && !prevOrder.ranks.has(card.key) && prevOrder.ranks.has(twin)) {
        alias.set(twin, card.key);
      }
    }
    return topoDepthSort(
      items.map(({ card, goal }) => {
        const cCorners = cardCorners(card, ...shapeOf(card.picture));
        const gCorners = cardCorners(goal, ...shapeOf(goal.picture));
        return {
          key: card.key,
          corners: cCorners,
          seen: cCorners.map(projectPt),
          depth: FOCAL - card.at[2],
          goal: {
            corners: gCorners,
            seen: gCorners.map(projectPt),
            depth: FOCAL - goal.at[2],
          },
        };
      }),
      EYE,
      remapOrderState(prevOrder, alias),
      false,
      shownPoly(p),
    );
  };

  const sortLive = (items: PassageItem[], prev = orderState): CardPose[] => {
    const res = sortItems(items, prev);
    orderState = res.last;
    return res.order.map((idx) => items[idx].card);
  };

  const unlensPointer = (ptr: PointerState, appear: number): PointerState => {
    const dx = ptr.x - vp.width / 2;
    const dy = ptr.y - vp.height / 2;
    const scale = 1 - appear * lensPullAt(Math.hypot(dx, dy), Math.min(vp.width, vp.height));
    return { ...ptr, x: vp.width / 2 + dx * scale, y: vp.height / 2 + dy * scale, vx: ptr.vx * scale, vy: ptr.vy * scale };
  };

  const lensAt = (p: number): LensState => {
    const t = easeInOutCubicRange(p, HERO_TIMING.land);
    const [sx, sy] = wallRect ? rectOffset(wallRect) : [0, 0];
    return { zoom: 1 + (WALL_CFG.lens - 1) * t, shift: [sx * t, sy * t] };
  };

  const heightsOf = (inp: PassageStepInput): number => {
    if (inp.heights !== undefined) return inp.heights;
    if (inp.progress < 1) return inp.progress * HERO_TIMING.scroll;
    const targetSlide = inp.slide ?? 0;
    let lo = HERO_TIMING.scroll;
    let hi = SLIDE_RANGE[1];
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (evalStoryBasic(m).slide < targetSlide) lo = m;
      else hi = m;
    }
    return hi;
  };

  const sampleAtHeights = (h: number) => {
    const { progress: p, slide } = evalStoryBasic(h);
    const offs: number[] = [];
    if (wall) slideWall(wall, offs, opts.still ? 0 : slide);
    return { p, list: evalCards(p, offs, true) };
  };

  const bakeOneStep = () => {
    if (!bake) return;
    const steps = bake.steps;
    const idx = steps.length;
    const h = BAKE_START_H + idx / PAPER_BAKE_CFG.steps;
    const { p, list } = sampleAtHeights(h);
    const prevAirs = idx ? getAirs(steps[idx - 1]) : new Map<number, PaperAirState>();
    const dt = idx ? 1 / PAPER_BAKE_CFG.steps / PAPER_BAKE_CFG.pace : 0;
    const nextAirs = new Map<number, PaperAirState>();
    const bentList = list.map((item) => {
      const prev = prevAirs.get(item.card.key) ?? (item.twin !== undefined ? prevAirs.get(item.twin) : undefined);
      const stepped = stepPaperAir(prev, item.card.at, item.card.q, dt);
      const [card, air] = blendCardAir(item.card, { ...stepped, line: prev?.line, aim: prev?.aim }, dt);
      nextAirs.set(item.card.key, air);
      return { ...item, card };
    });
    steps.push({
      last: sortItems(bentList, idx ? getOrder(steps[idx - 1]) : EMPTY_ORDER_STATE, p).last,
      airs: nextAirs,
    });
    const calm = [...nextAirs.values()].every((a) => Math.abs(a.bend) < 0.001 && a.flutter < 1e-4);
    if (h >= SLIDE_RANGE[1] + 1 || (h >= SLIDE_RANGE[1] && calm)) {
      bake.done = true;
    }
  };

  const bakeBudget = () => {
    const deadline = performance.now() + (opts.budget ?? 2);
    while (bake && !bake.done && performance.now() < deadline) {
      bakeOneStep();
    }
  };

  const lerpAir = (a: PaperAirState, b: PaperAirState, t: number): PaperAirState => ({
    ...a,
    bend: lerp(a.bend, b.bend, t),
    axis: a.axis + wrapHalfAngle(b.axis - a.axis) * t,
    flutter: lerp(a.flutter, b.flutter, t),
    phase: lerp(a.phase, b.phase, t),
    line: a.line === undefined || b.line === undefined ? (a.line ?? b.line) : a.line + wrapHalfAngle(b.line - a.line) * t,
    aim: a.aim === undefined || b.aim === undefined ? (a.aim ?? b.aim) : a.aim + wrapHalfAngle(b.aim - a.aim) * t,
  });

  const blendAirMaps = (
    from: Map<number, PaperAirState>,
    to: Map<number, PaperAirState>,
    t: number,
  ): Map<number, PaperAirState> => {
    const zero = (a: PaperAirState): PaperAirState => ({ ...a, bend: 0, flutter: 0 });
    const out = new Map<number, PaperAirState>();
    for (const [k, v] of to) out.set(k, lerpAir(from.get(k) ?? zero(v), v, t));
    for (const [k, v] of from) if (!to.has(k)) out.set(k, lerpAir(v, zero(v), t));
    return out;
  };

  const sampleBakedAirs = (h: number): Map<number, PaperAirState> => {
    const steps = bake!.steps;
    const f = Math.max(0, (h - BAKE_START_H) * PAPER_BAKE_CFG.steps);
    const maxIdx = steps.length - 1;
    if (f >= maxIdx) return getAirs(steps[maxIdx]);
    const i = Math.floor(f);
    const frac = f - i;
    const a = getAirs(steps[i]);
    const b = getAirs(steps[i + 1]);
    const out = new Map<number, PaperAirState>();
    for (const [k, v] of a) {
      const nb = b.get(k);
      out.set(k, nb ? lerpAir(v, nb, frac) : v);
    }
    for (const [k, v] of b) if (!a.has(k)) out.set(k, v);
    return out;
  };

  const sampleBakedOrder = (h: number): OrderState => {
    const steps = bake!.steps;
    const idx = Math.floor((h - BAKE_START_H) * PAPER_BAKE_CFG.steps + 1e-9);
    return getOrder(steps[Math.min(steps.length - 1, Math.max(0, idx))]);
  };

  const applyAirMap = (items: PassageItem[], map: Map<number, PaperAirState>): PassageItem[] =>
    items.map((item) => {
      const air = map.get(item.card.key) ?? (item.twin !== undefined ? map.get(item.twin) : undefined);
      return air ? { ...item, card: blendCardAir(item.card, air, 0)[0] } : item;
    });

  const syncWallRect = (rect: Rect | null) => {
    wallRect = rect;
    if (rect && (!wall || Math.abs(wall.width - rect.width) >= 0.5 || Math.abs(wall.height - rect.height) >= 0.5)) {
      wall = buildWall(rect.width, rect.height, opts.aspects.length);
      rowOffsets.length = 0;
    }
  };

  return {
    world,
    get progress() {
      return curProgress;
    },
    get box() {
      return wallRect;
    },
    get wall() {
      return wall;
    },
    get cut() {
      return cutRect;
    },
    shown: shownPoly,
    get frame() {
      return vp;
    },
    middle: () => (wallRect ? rectOffset(wallRect) : [0, 0]),
    shapeOf,
    lensAt,
    get castInput() {
      return lastCastInput;
    },
    castFrom(poses, rect, slid) {
      syncWallRect(rect);
      if (wall) slideWall(wall, rowOffsets, opts.still ? 0 : slid);
      cast = buildCast(poses);
      castId++;
      bake = { steps: [], done: false };
    },
    makeOne() {
      if (!bake || bake.done) return false;
      bakeOneStep();
      return true;
    },
    get stepsMade() {
      return bake?.steps.length ?? 0;
    },
    packed(from, to = bake?.steps.length ?? 0) {
      return (bake?.steps ?? []).slice(from, to).map((st) => ({
        last: packOrderState(getOrder(st)),
        airs: packAirMap(getAirs(st)),
      }));
    },
    feed(msg) {
      if (bake && msg.cast === castId) {
        bake.steps.push(...msg.steps);
        bake.done = msg.done;
      }
    },
    get casts() {
      return castId;
    },
    get made() {
      return bake?.done ?? false;
    },
    ahead(h) {
      const { p, list } = sampleAtHeights(h);
      const cards = (bake?.steps.length ? applyAirMap(list, sampleBakedAirs(h)) : list).map((it) => it.card);
      return { cards, lens: lensAt(p) };
    },
    resize(nextVp) {
      vp = nextVp;
      const first = world.time === 0;
      world.resize(vp);
      if (opts.still && first) world.warm(14);
      cast = null;
      bake = null;
      airFade = null;
      airMap.clear();
    },
    step(dt, ptr = IDLE_POINTER, inp = { progress: 0, wall: null }) {
      curProgress = inp.progress;
      syncWallRect(inp.wall);
      const freeze = heroFreezeFactor(curProgress);
      const lensAppear = 1 - easeInOutCubicRange(curProgress, HERO_TIMING.lens);
      const ptrWeight = 1 - remap(curProgress, HERO_WORDS.hero);
      world.step(dt, ptrWeight > 0 ? unlensPointer(ptr, lensAppear) : IDLE_POINTER, freeze, ptrWeight);
      liveCards = new Map(world.poses().map((sh) => [sh.n, sheetToCard(sh, heroCardSize())]));
      if (wall) slideWall(wall, rowOffsets, opts.still ? 0 : (inp.slide ?? 0));

      if (freeze > 0) {
        cast = null;
        bake = null;
      } else if (!cast || cast.wall !== wall) {
        if (cast && cast.wall !== wall) airMap.clear();
        const poses = world.poses();
        lastCastInput = { poses, slid: inp.slide ?? 0 };
        cast = buildCast(poses);
        castId++;
        bake = { steps: [], done: false };
      } else if (!opts.fed) {
        bakeBudget();
      }

      const emit = (items: PassageItem[], prevOrder?: OrderState) =>
        (inp.over ?? 0) > 0 ? items.map((it) => it.card) : sortLive(items, prevOrder);

      let cards: CardPose[];
      if (cast && bake?.steps.length) {
        const h = heightsOf(inp);
        if (!usedBake && airMap.size) airFade = { from: airMap, at: h };
        usedBake = true;
        let map = sampleBakedAirs(h);
        if (airFade) {
          const u = clamp(Math.abs(h - airFade.at) / PAPER_BAKE_CFG.fade, 0, 1);
          if (u >= 1) airFade = null;
          else map = blendAirMaps(airFade.from, map, u * u * (3 - 2 * u));
        }
        airMap = map;
        cards = emit(applyAirMap(evalCards(), airMap), sampleBakedOrder(h));
      } else {
        usedBake = false;
        cards = emit(cast ? applyAirLive(evalCards(), dt) : relaxAirLive(evalCards(), dt));
      }
      cutRect = wallRect && cast ? computeCut(wallRect, cast, cards) : null;
      return cards;
    },
  };
}
