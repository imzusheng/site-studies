import type {
  CardDrumState,
  CardPose,
  CategoryId,
  LensState,
  Quat,
  Rect,
  Vec2,
  Vec3,
  ViewportSize,
} from '../../types/story';
import {
  EMPTY_ORDER_STATE,
  FOCAL,
  HERO_TIMING,
  OVER_START_OFFSET,
  PAPER_BAKE_CFG,
  SLIDE_RANGE,
  TIMING_K,
  aspectShape,
  blendCardAir,
  cardCorners,
  cardOutline,
  clamp,
  convexHull2D,
  drumProfile,
  easeInOutCubicRange,
  evalStoryBasic,
  lerp,
  lerpCard,
  lerpRectBox,
  mulberry32,
  norm3,
  overlapDepthOrder,
  packAirMap,
  packOrderState,
  polyOverlap2D,
  qAxisAngle,
  qEuler,
  qMul,
  qNlerp,
  qNorm,
  qRot,
  relaxPaperAir,
  remap,
  remapOrderState,
  septic,
  smoothstep,
  stepPaperAir,
  topoDepthSort,
  unpackAirMap,
  unpackOrderState,
  wrapHalfAngle,
  type OrderState,
  type PaperAirState,
} from './geometryMath';
import { WALL_CFG } from './passage';

const PRESET_KEY_BASE = 3e7;
const EYE: Vec3 = [0, 0, FOCAL];

function presetBase(width: number, height: number) {
  const m = Math.max(1, Math.min(width, height));
  return {
    base: { width: (1080 * width) / m, height: (1080 * height) / m },
    zoom: m / 1080,
  };
}

const fromEye = ([x, y, z]: Vec3): Vec3 => [x, y, FOCAL + z];

function boxShape(w: number, h: number): { shape: Vec2; size: number } {
  const m = Math.max(w, h);
  return { shape: [w / m, h / m], size: m };
}

function cycleAssign(count: number, pics: number): number[] {
  const out = Array.from({ length: Math.min(count, pics) }, (_, i) => i);
  for (let i = pics; i < count; i++) {
    const banned = new Set([out[i - 1], i === count - 1 ? out[0] : -1]);
    let best = -1;
    let bestDist = -1;
    for (let p = 0; p < pics; p++) {
      if (banned.has(p)) continue;
      let dist = Infinity;
      for (let j = 0; j < out.length; j++) {
        if (out[j] === p) dist = Math.min(dist, i - j, count - (i - j));
      }
      if (dist > bestDist) {
        best = p;
        bestDist = dist;
      }
    }
    out.push(best);
  }
  return out;
}

function gridColor(count: number, cols: number, pics: number, rng: (i: number) => number): number[] {
  const out: number[] = [];
  const used = new Array<number>(pics).fill(0);
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const banned = new Set<number>();
    for (const [dc, dr] of [
      [-1, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
    ]) {
      const nc = col + dc;
      const ni = i + dc + dr * cols;
      if (nc >= 0 && nc < cols && ni >= 0 && ni < i) banned.add(out[ni]);
    }
    const start = Math.floor(rng(i) * pics);
    let pick = -1;
    for (let j = 0; j < pics; j++) {
      const p = (start + j) % pics;
      if (!banned.has(p) && (pick < 0 || used[p] < used[pick])) pick = p;
    }
    out.push(pick);
    used[pick]++;
  }
  return out;
}

export interface PresetCardSpec {
  key: number;
  picture: number;
  at: Vec3;
  q: Quat;
  size: number;
  haze: number;
  shape: Vec2 | null;
  bend?: number;
  drum?: Omit<CardDrumState, 'weight'>;
  shows?: number;
  layer?: number;
}

export interface PresetLook {
  framed: boolean;
  round?: number;
  step?: number;
  waits?: boolean;
  keeps?: boolean;
  soft?: boolean;
  start?: number;
  pace?: number;
  lives(t: number): PresetCardSpec[];
  life(key: number, t: number): PresetCardSpec | null;
  comes(spec: PresetCardSpec, t: number): PresetCardSpec;
  end(): Vec3;
  takes?: (spec: PresetCardSpec) => boolean;
  rises?: (spec: PresetCardSpec) => boolean;
  hazeAt?: (at: Vec3) => number;
  laid?: (key: number) => number;
}

function pushOffscreen(spec: PresetCardSpec, base: ViewportSize, shape: Vec2, pad = 1.05): PresetCardSpec {
  const [ax, ay, az] = spec.at;
  const axis = Math.abs(ax) >= Math.abs(ay) ? 0 : 1;
  const limit = ((axis ? base.height : base.width) / 2) * pad;
  const coord = spec.at[axis];
  if (Math.abs(coord) < 1e-6) return spec;
  let mult = 1;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const off = qRot(spec.q, [(sx * shape[0] * spec.size) / 2, (sy * shape[1] * spec.size) / 2, 0]);
    const dz = FOCAL - az - off[2];
    mult = Math.max(mult, ((limit * dz) / FOCAL - Math.sign(coord) * off[axis]) / Math.abs(coord));
  }
  return { ...spec, at: [ax * mult, ay * mult, az] };
}

// ============================================================================
// 1. Carousels (`ring` = tg)
// ============================================================================

const RING_CFG = {
  count: 12,
  fill: 0.7,
  wide: 0.94,
  high: 0.9,
  tip: (12 * Math.PI) / 180,
  roll: (8 * Math.PI) / 180,
  duration: 16,
};
const RING_R = 1000;

function fitRingDistance(halfBox: Vec2, w: number, h: number, tilt: Quat): number {
  const fits = (mult: number) => {
    for (let i = 0; i < 64; i++) {
      const ang = (2 * Math.PI * i) / 64;
      const q = qMul(tilt, qEuler(0, ang, 0));
      const c = qRot(tilt, [RING_R * Math.sin(ang), 0, RING_R * Math.cos(ang)]);
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const off = qRot(q, [(sx * w) / 2, (sy * h) / 2, 0]);
        const dz = mult * RING_R - c[2] - off[2];
        if (dz <= 0) return false;
        const px = (Math.abs(c[0] + off[0]) * FOCAL) / dz;
        const py = (Math.abs(c[1] + off[1]) * FOCAL) / dz;
        if (px > halfBox[0] || py > halfBox[1]) return false;
      }
    }
    return true;
  };
  let lo = 1.2;
  let hi = 12;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

function buildRingPreset(opts: { aspects: number[]; base: ViewportSize }): PresetLook {
  const { count, fill, tip, roll, duration } = RING_CFG;
  const pics = opts.aspects.length;
  const tilt = qMul(qEuler(0, 0, roll), qEuler(tip, 0, 0));
  const cardW = (fill * 2 * Math.PI * RING_R) / count;
  const shapeOf = (p: number) => aspectShape(opts.aspects[p]);
  const maxH = cardW / Math.min(1, ...opts.aspects);
  const dist =
    fitRingDistance([(RING_CFG.wide * opts.base.width) / 2, (RING_CFG.high * opts.base.height) / 2], cardW, maxH, tilt) *
    RING_R;

  const evalCard = (idx: number, t: number): PresetCardSpec => {
    const ang = (2 * Math.PI * (idx + (t / duration) * count)) / count;
    const pos = qRot(tilt, [RING_R * Math.sin(ang), 0, RING_R * Math.cos(ang)]);
    const pic = idx % pics;
    const [w] = shapeOf(pic);
    return {
      key: PRESET_KEY_BASE + idx,
      picture: pic,
      at: fromEye([pos[0], pos[1], pos[2] - dist]),
      q: qMul(tilt, qEuler(0, ang, 0)),
      size: cardW / w,
      haze: 0,
      shape: null,
      bend: -cardW / RING_R,
      layer: pos[2],
    };
  };

  return {
    framed: false,
    round: duration,
    lives: (t) => Array.from({ length: count }, (_, i) => evalCard(i, t)),
    life: (key, t) => {
      const i = key - PRESET_KEY_BASE;
      return i >= 0 && i < count ? evalCard(i, t) : null;
    },
    comes: (spec) => pushOffscreen(spec, opts.base, shapeOf(spec.picture)),
    end: () => fromEye([0, 0, -dist - 1.4 * RING_R]),
  };
}

// ============================================================================
// 2. Rings (`rings` = Sg)
// ============================================================================

const RINGS_CFG = {
  rings: 2,
  count: 24,
  inner: 241.92,
  gap: 278.208,
  width: 172.8,
  wobble: 3,
  duration: 18,
  wide: 0.94,
  high: 0.9,
  fan: 1.5,
};
const RINGS_KEY_BASE = PRESET_KEY_BASE + 1000;
const DEG = Math.PI / 180;

function buildRingsPreset(opts: { aspects: number[]; base: ViewportSize }): PresetLook {
  const { rings, count, inner, gap, width, wobble, duration } = RINGS_CFG;
  const radii = Array.from({ length: rings }, (_, i) => Math.max(1, inner + i * gap));
  const totalR = radii.reduce((a, b) => a + b, 0);
  let cursor = 0;
  const bands = radii.map((radius, idx) => {
    const cards = Math.max(3, Math.round((count * radius) / totalR));
    const band = {
      radius,
      cards,
      first: cursor,
      spin: idx % 2 === 1 ? -1 : 1,
      tip: qEuler(
        idx % 2 === 0 ? wobble * (idx / 2 + 1) * DEG : 0,
        idx % 2 === 1 ? -wobble * ((idx + 1) / 2) * DEG : 0,
        0,
      ),
    };
    cursor += cards;
    return band;
  });

  const pics = opts.aspects.length;
  const shapeOf = (p: number) => aspectShape(opts.aspects[p]);
  const slotPose = (bandIdx: number, slot: number, t: number) => {
    const b = bands[bandIdx];
    const ang = 2 * Math.PI * (slot / b.cards + (b.spin * t) / duration);
    return {
      at: qRot(b.tip, [Math.sin(ang) * b.radius, Math.cos(ang) * b.radius, RINGS_CFG.fan * slot]),
      q: qMul(b.tip, qEuler(0, 0, -ang)),
    };
  };

  const halfBox: Vec2 = [(RINGS_CFG.wide * opts.base.width) / 2, (RINGS_CFG.high * opts.base.height) / 2];
  const fits = (d: number) =>
    bands.every((b, bi) =>
      Array.from({ length: 64 }, (_, s) => s).every((s) => {
        const pic = (b.first + (s % b.cards)) % pics;
        const [sw, sh] = shapeOf(pic);
        const sz = width / sw;
        const { at, q } = slotPose(bi, s % b.cards, (s / 64) * duration);
        return (
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ] as Vec2[]
        ).every(([cx, cy]) => {
          const off = qRot(q, [(cx * sw * sz) / 2, (cy * sh * sz) / 2, 0]);
          const dz = d - at[2] - off[2];
          return dz > 0 && (Math.abs(at[0] + off[0]) * 1000) / dz <= halfBox[0] && (Math.abs(at[1] + off[1]) * 1000) / dz <= halfBox[1];
        });
      }),
    );

  let lo = 300;
  let hi = 20000;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  const dist = Math.max(hi, 1000);

  const evalCard = (bi: number, slot: number, t: number): PresetCardSpec => {
    const b = bands[bi];
    const pic = (b.first + slot) % pics;
    const { at, q } = slotPose(bi, slot, t);
    return {
      key: RINGS_KEY_BASE + b.first + slot,
      picture: pic,
      at: fromEye([at[0], at[1], at[2] - dist]),
      q,
      size: width / shapeOf(pic)[0],
      haze: 0,
      shape: null,
      layer: b.first + slot,
    };
  };

  return {
    framed: false,
    lives: (t) => bands.flatMap((b, bi) => Array.from({ length: b.cards }, (_, slot) => evalCard(bi, slot, t))),
    life: (key, t) => {
      const idx = key - RINGS_KEY_BASE;
      const bi = bands.findIndex((b) => idx >= b.first && idx < b.first + b.cards);
      return bi < 0 ? null : evalCard(bi, idx - bands[bi].first, t);
    },
    comes: (spec) => pushOffscreen(spec, opts.base, shapeOf(spec.picture)),
    end: () => fromEye([0, 0, -dist - 2 * (inner + gap * (rings - 1))]),
  };
}

// ============================================================================
// 3. Grids (`grids` = _g)
// ============================================================================

const GRIDS_CFG = {
  route: [
    { c: 3, r: 3 },
    { c: 4, r: 1 },
    { c: 2, r: 2 },
    { c: 4, r: 4 },
    { c: 2, r: 5 },
  ],
  fill: 90,
  gap: 3,
  pullBack: 2.2,
  depth: 80,
  seed: 7,
  duration: 12,
};
const GRIDS_TILE = 1000;
const GRIDS_DIM = 7;
const GRIDS_KEY_BASE = PRESET_KEY_BASE + 1e7;
const mod = (a: number, m: number) => ((a % m) + m) % m;

function buildGridsPreset(opts: { aspects: number[]; base: ViewportSize }): PresetLook {
  const { route, fill, gap, pullBack, depth, seed, duration } = GRIDS_CFG;
  const pics = opts.aspects.length;
  const grid = new Array<number>(49).fill(-1);
  const counts = new Array<number>(pics).fill(0);
  let nextP = 0;
  for (const pt of route) {
    const idx = pt.r * GRIDS_DIM + pt.c;
    if (grid[idx] < 0) {
      grid[idx] = nextP++ % pics;
      counts[grid[idx]]++;
    }
  }
  const atCell = (c: number, r: number) => grid[mod(r, GRIDS_DIM) * GRIDS_DIM + mod(c, GRIDS_DIM)];
  let cursor = nextP % pics;
  for (let r = 0; r < GRIDS_DIM; r++) {
    for (let c = 0; c < GRIDS_DIM; c++) {
      if (grid[r * GRIDS_DIM + c] >= 0) continue;
      const ortho = [atCell(c - 1, r), atCell(c + 1, r), atCell(c, r - 1), atCell(c, r + 1)];
      const diag = [atCell(c - 1, r - 1), atCell(c + 1, r - 1), atCell(c - 1, r + 1), atCell(c + 1, r + 1)];
      let best = -1;
      let bestScore = Infinity;
      for (let i = 0; i < pics; i++) {
        const p = (cursor + i) % pics;
        const score =
          ortho.filter((x) => x === p).length * 1000 +
          diag.filter((x) => x === p).length * 100 +
          counts[p];
        if (score < bestScore) {
          best = p;
          bestScore = score;
        }
      }
      grid[r * GRIDS_DIM + c] = best;
      counts[best]++;
      cursor = (best + 1) % pics;
    }
  }

  const picAt = (c: number, r: number) => grid[mod(r, GRIDS_DIM) * GRIDS_DIM + mod(c, GRIDS_DIM)];
  const gapPx = (gap / 100) * GRIDS_TILE;
  const cellH = (c: number, r: number) => GRIDS_TILE / opts.aspects[picAt(c, r)];

  const cols = Array.from({ length: GRIDS_DIM }, (_, c) => {
    const middles: number[] = [];
    let y = -cellH(c, 0) / 2;
    for (let r = 0; r < GRIDS_DIM; r++) {
      middles.push(y + cellH(c, r) / 2);
      y += cellH(c, r) + gapPx;
    }
    return { middles, total: y + cellH(c, 0) / 2 };
  });

  const rand1 = mulberry32(seed);
  const avgCellH = cols.reduce((s, col) => s + col.total, 0) / GRIDS_DIM / GRIDS_DIM;
  const colShift = cols.map(() => (rand1() - 0.5) * avgCellH);
  const colStep = GRIDS_TILE + gapPx;
  const cellCenter = (c: number, r: number): Vec2 => {
    const col = cols[mod(c, GRIDS_DIM)];
    const y = col.middles[mod(r, GRIDS_DIM)] + Math.floor(r / GRIDS_DIM) * col.total;
    return [c * colStep, colShift[mod(c, GRIDS_DIM)] - y];
  };

  const zVals = Array.from({ length: 49 }, (_, i) => -1 + (2 * i) / 48);
  const rand2 = mulberry32(seed);
  for (let i = zVals.length - 1; i > 0; i--) {
    const j = Math.floor(rand2() * (i + 1));
    [zVals[i], zVals[j]] = [zVals[j], zVals[i]];
  }
  const zLayers = zVals.map((v) => zVals.filter((u) => u < v).length);

  const stopDist = (pt: { c: number; r: number }) =>
    (FOCAL / (fill / 100)) * Math.max(GRIDS_TILE / opts.base.width, cellH(pt.c, pt.r) / opts.base.height);

  const camAt = (t: number) => {
    const n = route.length;
    const raw = mod(t / duration, 1) * n;
    const idx = Math.min(n - 1, Math.floor(raw));
    const u = clamp(raw - idx, 0, 1);
    const a = route[idx];
    const b = route[(idx + 1) % n];
    const [ax, ay] = cellCenter(a.c, a.r);
    const [bx, by] = cellCenter(b.c, b.r);
    const da = stopDist(a);
    const wave = Math.sin(Math.PI * u);
    return {
      x: ax + (bx - ax) * u,
      y: ay + (by - ay) * u,
      distance: da * (stopDist(b) / da) ** u * (1 + (pullBack - 1) * wave),
      wave,
    };
  };

  const idQ = qEuler(0, 0, 0);
  const evalCard = (c: number, r: number, cam: ReturnType<typeof camAt>): PresetCardSpec => {
    const idx = mod(r, GRIDS_DIM) * GRIDS_DIM + mod(c, GRIDS_DIM);
    const [cx, cy] = cellCenter(c, r);
    const zOff = (depth / 100) * 0.5 * cam.distance * zVals[idx] * cam.wave;
    const pic = picAt(c, r);
    return {
      key: GRIDS_KEY_BASE + (c + 1000) * 2000 + (r + 1000),
      picture: pic,
      at: fromEye([cx - cam.x, cy - cam.y, zOff - cam.distance]),
      q: idQ,
      size: GRIDS_TILE / aspectShape(opts.aspects[pic])[0],
      haze: 0,
      shape: null,
      layer: zLayers[idx],
    };
  };

  return {
    framed: true,
    step: duration / route.length,
    waits: true,
    lives: (t) => {
      const cam = camAt(t);
      const maxDist = cam.distance + (depth / 100) * 0.5 * cam.distance * cam.wave;
      const [bw, bh] = [opts.base.width, opts.base.height];
      const maxH = Math.max(...Array.from({ length: 49 }, (_, i) => cellH(i % GRIDS_DIM, Math.floor(i / GRIDS_DIM))));
      const spanX = (bw * maxDist) / FOCAL + GRIDS_TILE;
      const spanY = (bh * maxDist) / FOCAL + maxH;
      const out: PresetCardSpec[] = [];
      for (let c = Math.floor((cam.x - spanX) / colStep); c <= Math.ceil((cam.x + spanX) / colStep); c++) {
        const y0 = cellCenter(c, 0)[1];
        const avgRow = cols[mod(c, GRIDS_DIM)].total / GRIDS_DIM;
        const rMin = Math.floor((y0 - (cam.y + spanY)) / avgRow) - 2;
        const rMax = Math.ceil((y0 - (cam.y - spanY)) / avgRow) + 2;
        for (let r = rMin; r <= rMax; r++) {
          const card = evalCard(c, r, cam);
          const mag = FOCAL / (FOCAL - card.at[2]);
          const [hw, hh] = aspectShape(opts.aspects[card.picture]).map((v) => (v * card.size * mag) / 2);
          if (Math.abs(card.at[0] * mag) - hw < bw && Math.abs(card.at[1] * mag) - hh < bh) {
            out.push(card);
          }
        }
      }
      return out;
    },
    life: (key, t) => {
      const off = key - GRIDS_KEY_BASE;
      if (off < 0 || off >= 4e6) return null;
      return evalCard(Math.floor(off / 2000) - 1000, mod(off, 2000) - 1000, camAt(t));
    },
    comes: (spec) => pushOffscreen(spec, opts.base, aspectShape(opts.aspects[spec.picture])),
    end: () => fromEye([0, 0, -3 * stopDist(route[0])]),
  };
}

// ============================================================================
// 4. Rolls (`roll` = Eg)
// ============================================================================

const ROLL_CFG = {
  width: 900,
  gap: 28,
  flat: 0.56,
  radius: 320,
  shade: 0.45,
  distance: 1000,
  duration: 16,
};
const ROLL_KEY_BASE = PRESET_KEY_BASE + 3000;

function buildRollPreset(opts: { aspects: number[]; base: ViewportSize }): PresetLook {
  const { width, gap, radius, shade, distance, duration } = ROLL_CFG;
  const pics = opts.aspects.length;
  const halfH = opts.base.height / 2;
  const flat = ROLL_CFG.flat * halfH;
  const reach = flat + (Math.PI / 2) * radius;
  const heights = opts.aspects.map((a) => width / a);
  const avgH = heights.reduce((s, h) => s + h, 0) / pics;
  const pitch = avgH + gap;
  const jitter = heights.reduce((s, h) => s + Math.abs(h - avgH), 0);
  const need = Math.max(flat + Math.PI * radius, halfH * 1.3) + jitter;
  const count = pics * Math.max(1, Math.ceil((2 * need + 2 * pitch) / (pics * pitch)));

  const middles: number[] = [];
  let y = -heights[0] / 2;
  for (let i = 0; i < count; i++) {
    const h = heights[i % pics];
    middles.push(y + h / 2);
    y += h + gap;
  }
  const total = y + heights[0] / 2;
  const posAt = (idx: number) => middles[mod(idx, count)] + Math.floor(idx / count) * total;
  const interpPos = (u: number) => {
    const i = Math.floor(u);
    return posAt(i) + (u - i) * (posAt(i + 1) - posAt(i));
  };
  const middleOf = (idx: number, shift: number) => {
    const raw = interpPos(idx) - interpPos(-shift);
    const wrapped = mod(idx + shift + count / 2, count) - count / 2;
    return raw - Math.round((idx + shift - wrapped) / count) * total;
  };

  const drumAt = (m: number) => {
    const [py, pz, turn] = drumProfile(m, flat, radius);
    return {
      at: fromEye([0, py, pz - distance]),
      q: qEuler(-turn, 0, 0),
      drum: { middle: m, flat, radius, shade },
      layer: pz,
    };
  };

  const evalCard = (idx: number, t: number): PresetCardSpec => {
    const pic = idx % pics;
    return {
      key: ROLL_KEY_BASE + idx,
      picture: pic,
      size: width / aspectShape(opts.aspects[pic])[0],
      haze: 0,
      shape: null,
      ...drumAt(middleOf(idx, (t / duration) * pics)),
    };
  };

  const visible = (spec: PresetCardSpec) => Math.abs(spec.drum!.middle) - heights[spec.picture] / 2 < reach + pitch / 2;

  return {
    framed: false,
    step: duration / pics,
    waits: true,
    lives: (t) => Array.from({ length: count }, (_, i) => evalCard(i, t)).filter(visible),
    life: (key, t) => {
      const i = key - ROLL_KEY_BASE;
      return i >= 0 && i < count ? evalCard(i, t) : null;
    },
    comes: (spec) => {
      const i = spec.key - ROLL_KEY_BASE;
      const m = spec.drum!.middle;
      const edge = Math.sign(m) * (reach + heights[spec.picture] / 2 + gap);
      return { ...evalCard(i, 0), ...drumAt(edge), key: spec.key, picture: spec.picture };
    },
    end: () => fromEye([0, 0, -3 * distance]),
  };
}

// ============================================================================
// 5. Fields (`fields` = cg — 500-card spatial field)
// ============================================================================

const FIELDS_CFG = {
  route: [
    [5, 3],
    [4, 2],
    [3, 1],
    [2, 2],
    [1, 3],
    [2, 4],
    [3, 5],
    [4, 4],
  ] as Vec2[],
  count: 500,
  box: [400, 600] as Vec2,
  far: 0.08,
  near: 0.63,
  reach: 0.41,
  mix: 0.5,
  pan: 1.45,
  atmosphere: 0.5,
  duration: 16,
  big: 0.3,
};
const FIELDS_KEY_BASE = PRESET_KEY_BASE + 4000;
const FIELDS_GRID = { width: 1080, cx: 540, cy: 675, cell: 360 };
const hashSin = (v: number) => {
  const s = Math.sin(v * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

function buildFieldsPreset(opts: { aspects: number[]; base: ViewportSize }): PresetLook {
  const { route, count, box, far, near, reach, mix, pan, atmosphere, duration, big } = FIELDS_CFG;
  const pics = opts.aspects.length;
  const unit = opts.base.width / FIELDS_GRID.width;
  const points = route.map(([c, r]): Vec2 => [
    FIELDS_GRID.cx + (c - 3) * FIELDS_GRID.cell,
    FIELDS_GRID.cy + (r - 3) * FIELDS_GRID.cell,
  ]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const halfH = opts.base.height / 2 / unit;
  const left = FIELDS_GRID.cx + (Math.min(...xs) - FIELDS_GRID.cx) * pan - FIELDS_GRID.width / 2 - 200;
  const right = FIELDS_GRID.cx + (Math.max(...xs) - FIELDS_GRID.cx) * pan + FIELDS_GRID.width / 2 + 200;
  const top = FIELDS_GRID.cy + (Math.min(...ys) - FIELDS_GRID.cy) * pan - halfH - 200;
  const bottom = FIELDS_GRID.cy + (Math.max(...ys) - FIELDS_GRID.cy) * pan + halfH + 200;
  const cols = Math.max(1, Math.round(Math.sqrt(count * ((right - left) / (bottom - top)))));
  const rows = Math.max(1, Math.ceil(count / cols));
  const cw = (right - left) / cols;
  const ch = (bottom - top) / rows;

  const picAssign = gridColor(count, cols, pics, (i) => hashSin(i * 2.399 + 1.7));
  const cards = Array.from({ length: count }, (_, i) => ({
    x: left + ((i % cols) + 0.5 + (hashSin(i * 2 + 1) - 0.5) * 0.85) * cw,
    y: top + (Math.floor(i / cols) + 0.5 + (hashSin(i * 2 + 9) - 0.5) * 0.85) * ch,
    picture: picAssign[i],
    mix: hashSin(i * 3.137 + 4.2) - 0.5,
  }));

  const nPts = points.length;
  const ptAt = (i: number, off: number) => points[mod(i + off, nPts)];
  const catmull = (seg: number, u: number): Vec2 => {
    const evalAxis = (a: number) => {
      const [p0, p1, p2, p3] = [ptAt(seg, -1)[a], ptAt(seg, 0)[a], ptAt(seg, 1)[a], ptAt(seg, 2)[a]];
      return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
    };
    return [evalAxis(0), evalAxis(1)];
  };

  const arcLut = Array.from({ length: nPts }, (_, seg) => {
    const lens = [0];
    for (let i = 1; i <= 64; i++) {
      const p0 = catmull(seg, (i - 1) / 64);
      const p1 = catmull(seg, i / 64);
      lens.push(lens[i - 1] + Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
    }
    return lens.map((v) => v / lens[64]);
  });

  const focusAt = (t: number): Vec2 => {
    const raw = mod(t / duration, 1) * nPts;
    const seg = Math.min(nPts - 1, Math.floor(raw));
    const lut = arcLut[seg];
    const frac = raw - seg;
    let k = 1;
    while (k < 64 && lut[k] < frac) k++;
    const u = (k - 1 + (frac - lut[k - 1]) / Math.max(1e-12, lut[k] - lut[k - 1])) / 64;
    const [fx, fy] = catmull(seg, u);
    return [FIELDS_GRID.cx + (fx - FIELDS_GRID.cx) * pan, FIELDS_GRID.cy + (fy - FIELDS_GRID.cy) * pan];
  };

  const idQ = qEuler(0, 0, 0);
  const evalCard = (idx: number, [fx, fy]: Vec2): PresetCardSpec => {
    const c = cards[idx];
    const dist = clamp(Math.hypot(c.x - fx, c.y - fy) / (reach * FIELDS_GRID.width), 0, 1);
    const scale = (near + (far - near) * dist) * (1 + c.mix * mix);
    const hz = clamp((dist - 0.5) * 2, 0, 1);
    const asp = opts.aspects[c.picture];
    let w = box[0] * scale * unit;
    let h = box[1] * scale * unit;
    if (asp > box[0] / box[1]) h = w / asp;
    else w = h * asp;
    return {
      key: FIELDS_KEY_BASE + idx,
      picture: c.picture,
      at: fromEye([(c.x - fx) * unit, -(c.y - fy) * unit, -FOCAL]),
      q: idQ,
      size: Math.max(w, h),
      haze: atmosphere * hz * hz * (3 - 2 * hz),
      shape: null,
      layer: scale,
    };
  };

  return {
    framed: true,
    step: duration / nPts,
    waits: true,
    keeps: true,
    lives: (t) => {
      const f = focusAt(t);
      const rx = opts.base.width * 0.6;
      const ry = opts.base.height * 0.6;
      return cards
        .map((_, i) => evalCard(i, f))
        .filter((spec) => {
          const [hw, hh] = aspectShape(opts.aspects[spec.picture]).map((v) => (v * spec.size) / 2);
          return Math.abs(spec.at[0]) - hw < rx && Math.abs(spec.at[1]) - hh < ry;
        });
    },
    life: (key, t) => {
      const i = key - FIELDS_KEY_BASE;
      return i >= 0 && i < count ? evalCard(i, focusAt(t)) : null;
    },
    comes: (spec) => pushOffscreen(spec, opts.base, aspectShape(opts.aspects[spec.picture])),
    rises: (spec) => (spec.layer ?? 0) < big,
    end: () => fromEye([0, 0, -3 * FOCAL]),
  };
}

// ============================================================================
// 6. Reveals (`scale` = jg)
// ============================================================================

const SCALE_CFG = { duration: 4, count: 10, layers: 5, size: 1 };
const SCALE_KEY_BASE = PRESET_KEY_BASE + 5000;
const bloomEase = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 5;

function buildScalePreset(opts: { aspects: number[]; base: ViewportSize }): PresetLook {
  const { duration, count, layers, size } = SCALE_CFG;
  const pics = opts.aspects.length;
  const step = duration / count;
  const span = layers * step;
  const avgAsp = opts.aspects.reduce((s, a) => s + a, 0) / pics;
  const shape = aspectShape(avgAsp);
  const fullSize = size * Math.min(opts.base.width / shape[0], opts.base.height / shape[1]);
  const idQ = qEuler(0, 0, 0);
  const seq = cycleAssign(count, pics);

  const evalCard = (idx: number, t: number): PresetCardSpec | null => {
    if (t < (idx - 1) * step) return null;
    const grow = bloomEase((t - idx * step) / span);
    return {
      key: SCALE_KEY_BASE + idx,
      picture: seq[mod(idx, count)],
      at: fromEye([0, 0, -FOCAL]),
      q: idQ,
      size: fullSize * grow,
      haze: 0,
      shape,
      layer: idx,
    };
  };

  return {
    framed: false,
    lives: (t) => {
      const top = Math.floor(t / step) + 1;
      const out: PresetCardSpec[] = [];
      for (let i = 0; i < Math.ceil(span / step) + 3; i++) {
        const c = evalCard(top - i, t);
        if (c) out.push(c);
      }
      return out.reverse();
    },
    life: (key, t) => evalCard(key - SCALE_KEY_BASE, t),
    comes: (spec) => spec,
    step: 2 * step,
    waits: true,
    end: () => fromEye([0, 0, -3 * FOCAL]),
  };
}

// ============================================================================
// 7. Trails (`trail` = zg)
// ============================================================================

const TRAIL_CFG = {
  count: 18,
  duration: 10,
  life: 0.5,
  wide: 246.24,
  from: 0.5,
  box: [0.72, 0.52] as Vec2,
  birth: 0.16,
  melt: 0.32,
};
const TRAIL_KEY_BASE = PRESET_KEY_BASE + 7000;
const TRAIL_LOOP: Vec2[] = [
  [1, 0],
  [0.705, -0.705],
  [0, -1],
  [-0.705, -0.705],
  [-1, 0],
  [-0.705, 0.705],
  [0, 1],
  [0.705, 0.705],
];

function trailSpline(u: number): Vec2 {
  const n = TRAIL_LOOP.length;
  const raw = mod(u, 1) * n;
  const seg = Math.min(n - 1, Math.floor(raw));
  const f = raw - seg;
  const at = (off: number) => TRAIL_LOOP[mod(seg + off, n)];
  const cr = (p0: number, p1: number, p2: number, p3: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  return [
    cr(at(-1)[0], at(0)[0], at(1)[0], at(2)[0]),
    cr(at(-1)[1], at(0)[1], at(1)[1], at(2)[1]),
  ];
}

function trailLife(u: number) {
  const { birth, melt, from } = TRAIL_CFG;
  if (u < birth) {
    const s = u / birth;
    const ease = 1 - (1 - s) ** 3 * (1 - 2.2 * s);
    return { scale: from + (1 - from) * ease, shows: clamp(s * 3, 0, 1) };
  }
  if (u > 1 - melt) {
    const s = (u - (1 - melt)) / melt;
    return { scale: 1 - 0.12 * s * s, shows: 1 - s * s };
  }
  return { scale: 1, shows: 1 };
}

function buildTrailPreset(opts: { aspects: number[]; base: ViewportSize }): PresetLook {
  const { count, duration, life, wide, box } = TRAIL_CFG;
  const pics = opts.aspects.length;
  const step = duration / count;
  const rx = (box[0] * opts.base.width) / 2;
  const ry = (box[1] * opts.base.height) / 2;
  const idQ: Quat = [0, 0, 0, 1];

  const evalCard = (idx: number, t: number): PresetCardSpec | null => {
    const u = (t - idx * step) / (life * duration);
    if (u < 0 || u >= 1) return null;
    const slot = mod(idx, count);
    const pic = slot % pics;
    const asp = opts.aspects[pic];
    const [gx, gy] = trailSpline(slot / count);
    const { scale, shows } = trailLife(u);
    return {
      key: TRAIL_KEY_BASE + idx,
      picture: pic,
      at: fromEye([gx * rx, -gy * ry, -FOCAL]),
      q: idQ,
      size: wide * Math.max(1, 1 / asp) * scale,
      haze: 0,
      shows,
      shape: aspectShape(asp),
      layer: idx,
    };
  };

  return {
    framed: false,
    lives: (t) => {
      const top = Math.floor(t / step);
      const out: PresetCardSpec[] = [];
      for (let i = 0; i < Math.ceil(count * life) + 1; i++) {
        const c = evalCard(top - i, t);
        if (c) out.push(c);
      }
      return out.reverse();
    },
    life: (key, t) => evalCard(key - TRAIL_KEY_BASE, t),
    comes: (spec) => ({ ...spec, shows: 0 }),
    rises: (spec) => (spec.shows ?? 1) < 1,
    end: () => fromEye([0, 0, -3 * FOCAL]),
    laid: (key) => mod(key - TRAIL_KEY_BASE, count) % pics,
    waits: true,
    start: 37 * step + 0.1 * life * duration,
    pace: 10.5,
  };
}

// ============================================================================
// Extra Tunnel preset (`tunnel` = Xg)
// ============================================================================

const TUNNEL_CFG = {
  count: 6,
  rings: 14,
  width: 1080,
  height: 1440,
  cell: 900,
  scale: 0.97,
  fade: 0.45,
  duration: 10,
};
const TUNNEL_QUATS: Quat[] = [
  qEuler(0, Math.PI / 2, 0),
  qEuler(0, -Math.PI / 2, 0),
  qEuler(-Math.PI / 2, 0, 0),
  qEuler(Math.PI / 2, 0, 0),
];
const tunnelTotalRings = () => TUNNEL_CFG.count * Math.max(1, Math.ceil(TUNNEL_CFG.rings / TUNNEL_CFG.count));
const tunnelVis = (ringDepth: number) => {
  const maxR = Math.max(1, tunnelTotalRings() - 1);
  return (1 - TUNNEL_CFG.fade * smoothstep(0, 1, ringDepth / maxR)) * clamp(maxR - ringDepth, 0, 1);
};
const tunnelRingAtZ = (z: number) => (FOCAL - z - 1) / TUNNEL_CFG.cell - 0.5;

function buildTunnelPreset(opts: { aspects: number[]; base: ViewportSize }): PresetLook {
  const { width, height, cell, scale, count, duration } = TUNNEL_CFG;
  const maxR = tunnelTotalRings() - 1;
  const pics = opts.aspects.length;
  const sideBox = boxShape(cell * scale, height * scale);
  const topBox = boxShape(width * scale, cell * scale);
  const shapes = [sideBox, sideBox, topBox, topBox];
  const evalCard = (ring: number, side: number, depth: number): PresetCardSpec => {
    const z = -(depth + 0.5) * cell - 1;
    const pos: Vec3 = [
      [-width / 2, 0, z],
      [width / 2, 0, z],
      [0, -height / 2, z],
      [0, height / 2, z],
    ][side] as Vec3;
    const pic = (mod(ring, count) * 4 + side) % pics;
    return {
      key: PRESET_KEY_BASE + (ring + 1e5) * 4 + side,
      picture: pic,
      at: fromEye(pos),
      q: TUNNEL_QUATS[side],
      size: shapes[side].size,
      shape: shapes[side].shape,
      haze: 1 - tunnelVis(depth),
    };
  };
  const stepOf = (t: number) => (t / duration) * count;
  return {
    framed: true,
    lives: (t) => {
      const s = stepOf(t);
      const out: PresetCardSpec[] = [];
      for (let ring = Math.ceil(s - 0.5); ring - s < maxR + 1; ring++) {
        for (let side = 0; side < 4; side++) out.push(evalCard(ring, side, ring - s));
      }
      return out;
    },
    life: (key, t) => {
      const off = key - PRESET_KEY_BASE;
      const side = mod(off, 4);
      const ring = (off - side) / 4 - 1e5;
      return evalCard(ring, side, ring - stepOf(t));
    },
    comes: (spec) => pushOffscreen(spec, opts.base, spec.shape ?? [1, 1]),
    end: () => fromEye([0, 0, -(maxR + 1) * cell - 1]),
    takes: (spec) => tunnelRingAtZ(spec.at[2]) >= 1.5,
    rises: (spec) => tunnelRingAtZ(spec.at[2]) >= 6,
    hazeAt: (at) => 1 - tunnelVis(tunnelRingAtZ(at[2])),
  };
}

export const CATEGORY_PRESET_IDS: CategoryId[] = [
  'ring',
  'rings',
  'grids',
  'roll',
  'fields',
  'scale',
  'trail',
];

const PRESET_BUILDERS: Record<CategoryId | 'tunnel', (opts: { aspects: number[]; base: ViewportSize }) => PresetLook> = {
  ring: buildRingPreset,
  rings: buildRingsPreset,
  grids: buildGridsPreset,
  roll: buildRollPreset,
  fields: buildFieldsPreset,
  scale: buildScalePreset,
  trail: buildTrailPreset,
  tunnel: buildTunnelPreset,
};

// ============================================================================
// Categories Transition & Morph Engine (k_)
// ============================================================================

const CAT_CFG = {
  over: {
    leaves: [OVER_START_OFFSET, 0.6] as Vec2,
    speed: 1.6,
    takes: [0.25, 0.45] as Vec2,
    after: 0.006,
    done: 0.95,
    soft: 0.05,
    turns: { last: 0.1, from: [0.35, 0.72] as Vec2, to: 0.85 },
    away: [OVER_START_OFFSET, 0.1] as Vec2,
    gathers: [0.39, 0.95] as Vec2,
    slows: 0.85,
    round: { faces: 0.6, ahead: 1.15, apart: 1.3, turns: [0.2, 0.95] as Vec2, ride: 0.5, out: 0.6, sinks: 0.5 },
    far: [OVER_START_OFFSET, 0.45] as Vec2,
    comes: 0.25,
    near: [0.75, 0.97] as Vec2,
    open: [0, 0.4] as Vec2,
    close: [0.5, 1] as Vec2,
  },
  runs: 1.5,
  setsOff: 0.25,
  air: 0.45,
  felt: 0.53,
  lands: 0.8,
  goes: 0.4,
  change: {
    over: 0.5,
    takes: [0.7, 1] as Vec2,
    turns: [0.25, 0.9] as Vec2,
    lift: 0.15,
    steps: 200,
    budget: 2,
    place: 0.25,
    rise: [0.5, 0.95] as Vec2,
    longer: 1.25,
    pace: 1.3,
    twins: 3,
  },
  paper: PAPER_BAKE_CFG,
};

const EMPTY_AIR_MAP = new Map<number, PaperAirState>();

function quinticRemap(v: number, range: Vec2): number {
  const u = clamp((v - range[0]) / (range[1] - range[0]), 0, 1);
  return u ** 3 * (u * (6 * u - 15) + 10);
}
const hermiteInv = (t: number) => 1 - (10 * t ** 3 - 15 * t ** 4 + 6 * t ** 5);
const hermiteVel = (t: number) => t - 6 * t ** 3 + 8 * t ** 4 - 3 * t ** 5;
const MAX_HERMITE_VEL = Math.max(...Array.from({ length: 101 }, (_, i) => hermiteVel(i / 100)));

function softLinear(t: number, ramp = 0.25): number {
  const scale = 1 / (1 - ramp);
  const r = (u: number) => scale * ramp * (u ** 3 - (u ** 4) / 2);
  const x = clamp(t, 0, 1);
  return x < ramp ? r(x / ramp) : x > 1 - ramp ? 1 - r((1 - x) / ramp) : scale * (x - ramp / 2);
}

function scaleDrum(drum: CardDrumState | undefined, k: number): CardDrumState | undefined {
  return drum ? { ...drum, middle: drum.middle * k, flat: drum.flat * k, radius: drum.radius * k } : undefined;
}

function specToCard(spec: PresetCardSpec, clip: number, lens: LensState): CardPose {
  const card: CardPose = {
    key: spec.key,
    picture: spec.picture,
    at: spec.at,
    q: spec.q,
    size: spec.size,
    bend: spec.bend ?? 0,
    axis: 0,
    flutter: 0,
    phase: 0,
    corner: 0,
    clip,
    haze: spec.haze,
    shape: spec.shape,
    tube: null,
    lens,
    drum: spec.drum ? { ...spec.drum, weight: 1 } : undefined,
  };
  if (spec.shows !== undefined) card.shows = spec.shows;
  return card;
}

interface FlightSpec {
  key: number;
  twin?: number;
  from: CardPose;
  seenBy: LensState;
  velocity: Vec3;
  to: number | CardPose;
  a: number;
  b: number;
  sign?: number;
  turn?: Vec2;
  lift?: number;
  behind?: number;
  sets?: number;
  cut?: number;
  fades?: number;
  comes?: boolean;
  sinks?: boolean;
  rank?: number;
  turns?: number;
  round?: boolean;
  slides?: number;
  order?: number;
  far?: boolean;
}

interface WayData {
  flights: FlightSpec[];
  wall: Rect;
  behind: number;
  ahead: number;
  rises: Map<number, Vec2>;
  gathers: Vec2;
}

interface SwapData {
  into: number;
  flights: FlightSpec[];
  from: Rect;
  to: Rect;
  orders: Array<OrderState | Float64Array>;
  rises: Set<number>;
}

interface PaperTrack {
  from: number;
  to: number;
  rests: number;
  steps: Array<Map<number, PaperAirState> | Float64Array>;
  done: boolean;
}

export type CategoriesPiece =
  | { kind: 'way'; way: WayData; bonds: Array<[number, { wall: number; picture: number }]> }
  | { kind: 'paper'; k: number; paper: PaperTrack }
  | { kind: 'way orders'; steps: Float64Array[] }
  | { kind: 'swap'; k: number; swap: SwapData; bonds: Array<[number, { wall: number; picture: number }]> }
  | { kind: 'orders'; k: number; steps: Float64Array[] }
  | { kind: 'rest'; k: number; steps: Float64Array[] };

export interface CategoriesStepOutput {
  cards: CardPose[];
  cut: Rect;
  field: Rect;
  lens: LensState;
  round?: number;
}

export interface CategoriesEngine {
  readonly field: Rect | null;
  makeOne(): boolean;
  pieces(): CategoriesPiece[];
  feed(cast: number, piece: CategoriesPiece): void;
  resize(vp: ViewportSize): void;
  step(
    dt: number,
    input: { over: number; pick?: number; slide?: number; field: Rect | null; wall: Rect | null },
    passage: {
      cards: CardPose[];
      lens: LensState;
      cut: Rect;
      box: Rect;
      ahead?: (h: number) => { cards: CardPose[]; lens: LensState };
      casts: number;
      made: boolean;
    },
  ): CategoriesStepOutput | null;
}

export function createCategoriesEngine(opts: {
  aspects: number[];
  still?: boolean;
  fed?: boolean;
  budget?: number;
}): CategoriesEngine {
  let vp: ViewportSize = { width: 1, height: 1 };
  let fieldRect: Rect | null = null;
  let presetSet: { looks: PresetLook[]; zoom: number; width: number; height: number } | null = null;
  let activeCat = 0;
  let activeTime = 0;
  let prevOver = 0;
  let way: WayData | null = null;
  const swaps = new Map<number, SwapData>();
  const restOrders = new Map<number, Array<OrderState | Float64Array>>();
  const paperTracks = new Map<number, PaperTrack>();
  let wayOrders: Array<OrderState | Float64Array> = [];

  const getTrackAir = (track: PaperTrack, idx: number): Map<number, PaperAirState> => {
    const val = track.steps[idx];
    if (val instanceof Float64Array) {
      const unpacked = unpackAirMap(val);
      track.steps[idx] = unpacked;
      return unpacked;
    }
    return val;
  };
  const getOrderAt = (arr: Array<OrderState | Float64Array>, idx: number): OrderState => {
    const val = arr[idx];
    if (val instanceof Float64Array) {
      const unpacked = unpackOrderState(val);
      arr[idx] = unpacked;
      return unpacked;
    }
    return val;
  };

  const resetCache = () => {
    swaps.clear();
    restOrders.clear();
    paperTracks.clear();
    wayOrders = [];
  };

  let aheadFn: ((h: number) => { cards: CardPose[]; lens: LensState }) | null = null;
  let curCast = -1;
  let manualWay = false;
  let prevTrack: PaperTrack | null = null;
  let paperFadeStart: number | null = null;
  let wallRectRef: Rect | null = null;

  const hOverStart = HERO_TIMING.scroll + TIMING_K.stays;
  const hOverSample = hOverStart + OVER_START_OFFSET * TIMING_K.over;
  const aheadMap = (h: number) => new Map(aheadFn!(h).cards.map((c) => [c.key, c]));

  let liveWallCards = new Map<number, CardPose>();
  const bonds = new Map<number, { wall: number; picture: number }>();
  let liveOrder: OrderState = EMPTY_ORDER_STATE;

  const shapeOf = (card: CardPose): Vec2 => card.shape ?? aspectShape(opts.aspects[card.picture]);

  const remapBond = (look: PresetLook) => (spec: PresetCardSpec): PresetCardSpec => {
    const b = bonds.get(spec.key);
    if (b) return { ...spec, picture: b.picture };
    if (!look.laid) return spec;
    const shift = (bump: boolean) => (bump ? { ...spec, picture: (spec.picture + 1) % opts.aspects.length } : spec);
    for (let d = 1; d < 64; d++) {
      const lo = bonds.get(spec.key - d);
      if (lo) return shift(look.laid(spec.key - d + 1) === lo.picture);
      const hi = bonds.get(spec.key + d);
      if (hi) return shift(look.laid(spec.key + d - 1) === hi.picture);
    }
    return spec;
  };

  const lookLives = (look: PresetLook, t: number) => look.lives(t).map(remapBond(look));
  const countCache = new WeakMap<PresetLook, number>();
  const lookCount = (look: PresetLook) => {
    if (!countCache.has(look)) countCache.set(look, look.lives(0).length);
    return countCache.get(look)!;
  };
  const lookLife = (look: PresetLook, key: number, t: number) => {
    const s = look.life(key, t);
    return s ? remapBond(look)(s) : null;
  };

  const ringTimeAtOver = (look: PresetLook, over: number, gathers = way?.gathers ?? CAT_CFG.over.gathers) => {
    if (!look.round || opts.still) return 0;
    const n = lookCount(look);
    const [g0, g1] = gathers;
    const sl = CAT_CFG.over.slows;
    const targetRate = CAT_CFG.runs * (TIMING_K.over / TIMING_K.each);
    const ramp = (u: number) => {
      const x = clamp((u - sl) / (1 - sl), 0, 1);
      return (1 - sl) * (x ** 3 - (x ** 4) / 2);
    };
    const dr = ramp(g1) - ramp(g0);
    const baseRate = ((look.round * (n - 1)) / n - targetRate * dr) / (g1 - g0 - dr);
    return baseRate * over + (targetRate - baseRate) * ramp(over);
  };

  const presetTime = (catIdx: number, pick: number) => {
    const look = presetSet!.looks[catIdx];
    let first = catIdx;
    while (first > 0 && CATEGORY_PRESET_IDS[first - 1] === CATEGORY_PRESET_IDS[catIdx]) first--;
    const waits = first > 0 && !!look.waits;
    const t0 = (look.start ?? 0) + (first === 0 ? ringTimeAtOver(look, 1) : 0);
    if (look.step !== undefined) {
      const dp = pick - first;
      const whole = Math.max(0, Math.floor(dp));
      const hold = whole || !waits ? 0 : CAT_CFG.change.over;
      return t0 + (opts.still ? 0 : look.step * (whole + quinticRemap((dp - whole - hold) / (1 - hold), [0, 1])));
    }
    const dp = Math.max(0, pick - (waits ? first + CAT_CFG.change.over : first));
    const so = CAT_CFG.setsOff;
    const u = !waits || look.soft ? dp : dp < so ? so * ((dp / so) ** 3 - (dp / so) ** 4 / 2) : dp - so / 2;
    return t0 + (opts.still ? 0 : (look.pace ?? CAT_CFG.runs) * u);
  };

  const toScreen = (lens: LensState, p: Vec3): Vec3 => {
    const dz = Math.max(1, FOCAL - p[2]);
    return [
      vp.width / 2 + lens.shift[0] + (lens.zoom * FOCAL * p[0]) / dz,
      vp.height / 2 + lens.shift[1] - (lens.zoom * FOCAL * p[1]) / dz,
      lens.zoom / dz,
    ];
  };

  const fromScreen = (lens: LensState, [sx, sy, scale]: Vec3): Vec3 => {
    const dz = lens.zoom / Math.max(1e-9, scale);
    const inv = dz / lens.zoom / FOCAL;
    return [(sx - vp.width / 2 - lens.shift[0]) * inv, -(sy - vp.height / 2 - lens.shift[1]) * inv, FOCAL - dz];
  };

  const screenVel = (lens: LensState, [x, y, z]: Vec3, [vx, vy, vz]: Vec3): Vec3 => {
    const dz = Math.max(1, FOCAL - z);
    const k = (lens.zoom * FOCAL) / (dz * dz);
    return [k * (vx * dz + x * vz), -k * (vy * dz + y * vz), (lens.zoom * vz) / (dz * dz)];
  };

  const screenBounds = (lens: LensState, card: CardPose): [number, number, number, number] => {
    const pts = cardCorners(card, ...shapeOf(card)).map((p) => toScreen(card.lens ?? lens, p));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  const fitInsideHull = (lens: LensState, card: CardPose, offsets: Vec3[], aim: Vec2) => {
    const cl = card.lens ?? lens;
    const hull = convexHull2D(cardOutline(card, ...shapeOf(card), 8).map((p) => toScreen(cl, p).slice(0, 2) as Vec2));
    const cx = hull.reduce((s, p) => s + p[0], 0) / hull.length;
    const cy = hull.reduce((s, p) => s + p[1], 0) / hull.length;
    const shrunk = hull.map(([x, y]): Vec2 => [cx + 0.95 * (x - cx), cy + 0.95 * (y - cy)]);
    const inside = ([px, py]: Vec2) => {
      const signs = shrunk.map(([ax, ay], i) => {
        const [bx, by] = shrunk[(i + 1) % shrunk.length];
        return (bx - ax) * (py - ay) - (by - ay) * (px - ax);
      });
      return signs.every((s) => s >= 0) || signs.every((s) => s <= 0);
    };
    const pt = (u: number): Vec2 => [cx + (aim[0] - cx) * u, cy + (aim[1] - cy) * u];
    const fits = (u: number, k = 1) => offsets.every(([ox, oy]) => inside([pt(u)[0] + k * ox, pt(u)[1] + k * oy]));
    const bisect = (fn: (v: number) => boolean) => {
      if (fn(1)) return 1;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2;
        if (fn(mid)) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const k = bisect((v) => fits(0, v));
    return { at: pt(bisect((u) => fits(u, k))), k };
  };

  const boundsTouch = (b: [number, number, number, number], r: Rect) =>
    b[2] > r.left && b[0] < r.left + r.width && b[3] > r.top && b[1] < r.top + r.height;

  const lensForRect = (r: Rect, zoom: number): LensState => ({
    zoom,
    shift: [r.left + r.width / 2 - vp.width / 2, r.top + r.height / 2 - vp.height / 2],
  });
  const fullRect = (): Rect => ({ left: 0, top: 0, width: vp.width, height: vp.height });
  const padRect = (r: Rect, p: number): Rect => ({
    left: r.left - p,
    top: r.top - p,
    width: r.width + 2 * p,
    height: r.height + 2 * p,
  });
  const intersectRect = (a: Rect, b: Rect): Rect => {
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    return {
      left,
      top,
      width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left),
      height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top),
    };
  };
  const unionRect = (a: Rect, b: Rect): Rect => {
    const left = Math.min(a.left, b.left);
    const top = Math.min(a.top, b.top);
    return {
      left,
      top,
      width: Math.max(a.left + a.width, b.left + b.width) - left,
      height: Math.max(a.top + a.height, b.top + b.height) - top,
    };
  };
  const lerpRect = (t: number, a: Rect, b: Rect): Rect => {
    const v = lerpRectBox(t, a, b);
    return { left: v.left, top: v.top, width: v.right - v.left, height: v.bottom - v.top };
  };

  const ensurePresets = (rect: Rect) => {
    if (presetSet && Math.abs(presetSet.width - rect.width) < 0.5 && Math.abs(presetSet.height - rect.height) < 0.5) {
      return;
    }
    const { base, zoom } = presetBase(rect.width, rect.height);
    const looks: PresetLook[] = [];
    for (let i = 0; i < CATEGORY_PRESET_IDS.length; i++) {
      const id = CATEGORY_PRESET_IDS[i];
      looks.push(i && CATEGORY_PRESET_IDS[i - 1] === id ? looks[i - 1] : PRESET_BUILDERS[id]({ aspects: opts.aspects, base }));
    }
    presetSet = { looks, zoom, width: rect.width, height: rect.height };
    way = null;
    resetCache();
    bonds.clear();
  };

  const pushNearestEdge = (lens: LensState, card: CardPose): CardPose => {
    const [sx, sy, sc] = toScreen(lens, card.at);
    const pad = card.size * FOCAL * sc + 24;
    const best = [
      [sx, -pad - sx, 0],
      [vp.width - sx, vp.width + pad - sx, 0],
      [sy, 0, -pad - sy],
      [vp.height - sy, 0, vp.height + pad - sy],
    ].sort((a, b) => a[0] - b[0])[0];
    return { ...card, at: fromScreen(lens, [sx + best[1], sy + best[2], sc]) };
  };

  const toLensSpace = (from: LensState, to: LensState, p: Vec3): Vec3 =>
    from === to ? p : fromScreen(to, toScreen(from, p));

  const projectPoly = (card: CardPose, lens: LensState) => {
    const corners = cardCorners(card, ...shapeOf(card)).map((p) => toLensSpace(card.lens ?? lens, lens, p));
    return {
      corners,
      seen: corners.map(([x, y, z]): Vec2 => {
        const dz = Math.max(1, FOCAL - z);
        return [(FOCAL * x) / dz, (-FOCAL * y) / dz];
      }),
      depth: FOCAL - toLensSpace(card.lens ?? lens, lens, card.at)[2],
    };
  };

  interface CatSortItem {
    card: CardPose;
    goal: CardPose;
    twin?: number;
    free?: boolean;
    under?: number;
    layer?: number;
    goes?: number;
    sinks?: boolean;
    rises?: boolean;
    sets?: number;
  }

  const sortCatItems = (items: CatSortItem[], lens: LensState, prev: OrderState, preferGoal = false) => {
    const alias = new Map<number, number>();
    for (const { card, twin } of items) {
      if (twin !== undefined && !prev.ranks.has(card.key) && prev.ranks.has(twin)) {
        alias.set(twin, card.key);
      }
    }
    const polys = items.map(({ card, goal, under, layer, goes, sinks, rises, sets }) => ({
      key: card.key,
      ...projectPoly(card, lens),
      layer,
      sets,
      goal: { ...projectPoly(goal, lens), layer: goes },
      under,
      sinks,
      rises,
      haze: card.haze,
    }));
    const remapped = remapOrderState(prev, alias);
    const freeKeys = new Set(items.filter((it) => it.free).map((it) => it.card.key));
    const filtered: OrderState = freeKeys.size
      ? {
          ranks: remapped.ranks,
          shares: new Map([...remapped.shares].filter(([pair]) => !pair.split(':').some((k) => freeKeys.has(Number(k))))),
          met: remapped.met,
        }
      : remapped;
    return topoDepthSort(polys, EYE, filtered, preferGoal);
  };

  const sortCatLive = (items: CatSortItem[], lens: LensState): CardPose[] => {
    if (items.every((it) => it.layer !== undefined)) {
      const sorted = [...items].sort((a, b) => a.layer! - b.layer!);
      liveOrder = {
        ranks: new Map(sorted.map((it, idx) => [it.card.key, idx])),
        shares: new Map(),
      };
      return sorted.map((it) => it.card);
    }
    const res = sortCatItems(items, lens, liveOrder);
    liveOrder = res.last;
    return res.order.map((idx) => items[idx].card);
  };

  const hasTransition = (catIdx: number) =>
    catIdx > 0 && catIdx < 7 && presetSet!.looks[catIdx - 1] !== presetSet!.looks[catIdx];
  const groupStart = (catIdx: number) => {
    let i = catIdx;
    while (i > 0 && CATEGORY_PRESET_IDS[i - 1] === CATEGORY_PRESET_IDS[catIdx]) i--;
    return i;
  };
  const restRange = (catIdx: number): Vec2 => [catIdx + (hasTransition(catIdx) ? CAT_CFG.change.over : 0), catIdx + 1];
  const restStepCount = (catIdx: number) => {
    const [a, b] = restRange(catIdx);
    return Math.round(((b - a) * CAT_CFG.change.steps) / CAT_CFG.change.over);
  };
  const readOrder = (arr: Array<OrderState | Float64Array> | undefined, idx: number) =>
    arr && arr.length > idx ? getOrderAt(arr, idx) : undefined;

  const evalLookItems = (
    look: PresetLook,
    t: number,
    skipKeys: Set<number>,
    lens: LensState,
    swap?: SwapData,
  ): CatSortItem[] => {
    const behindMap = new Map(
      look.keeps && swap ? swap.flights.flatMap((fl) => (fl.behind === undefined ? [] : [[fl.key, fl.behind] as [number, number]])) : [],
    );
    return lookLives(look, t)
      .filter((spec) => !skipKeys.has(spec.key))
      .map((spec) => {
        const card = specToCard(spec, look.framed ? 2 : 0, lens);
        return {
          card,
          goal: card,
          layer: look.keeps ? undefined : spec.layer,
          goes: spec.layer,
          under: behindMap.get(spec.key),
        };
      });
  };

  const buildSwap = (intoIdx: number, lens: LensState): SwapData => {
    const prevLook = presetSet!.looks[intoIdx - 1];
    const nextLook = presetSet!.looks[intoIdx];
    const ch = CAT_CFG.change;
    const tPrev = presetTime(intoIdx - 1, intoIdx);
    const tNext = presetTime(intoIdx, intoIdx + ch.over);
    const fromRect = prevLook.framed ? fieldRect! : fullRect();
    const toRect = nextLook.framed ? fieldRect! : fullRect();
    const keepRect = prevLook.framed ? padRect(fromRect, Math.max(fromRect.width, fromRect.height) / 2) : fromRect;

    const prevSpecs = lookLives(prevLook, tPrev).filter(
      (s) => s.size > 0 && boundsTouch(screenBounds(lens, specToCard(s, prevLook.framed ? 2 : 0, lens)), keepRect),
    );
    const prevCards = prevSpecs.map((s) => specToCard(s, prevLook.framed ? 2 : 0, lens));
    const nextSpecs = nextLook
      .lives(tNext)
      .filter((s) => s.size > 0 && boundsTouch(screenBounds(lens, specToCard(s, 0, lens)), toRect));

    const visFrac = (card: CardPose, r: Rect) => {
      const [x0, y0, x1, y1] = screenBounds(lens, card);
      const w = Math.min(x1, r.left + r.width) - Math.max(x0, r.left);
      const h = Math.min(y1, r.top + r.height) - Math.max(y0, r.top);
      return (Math.max(0, w) * Math.max(0, h)) / Math.max(1e-9, (x1 - x0) * (y1 - y0));
    };
    const quadArea = (card: CardPose) => {
      const pts = cardCorners(card, ...shapeOf(card)).map((p) => toScreen(lens, p));
      return Math.abs(
        pts.reduce((s, p, i) => {
          const nxt = pts[(i + 1) % pts.length];
          return s + p[0] * nxt[1] - nxt[0] * p[1];
        }, 0) / 2,
      );
    };
    const drumVis = (card: CardPose) =>
      card.drum ? quadArea(card) / Math.max(1e-9, quadArea({ ...card, drum: undefined, q: [0, 0, 0, 1] })) : 1;
    const placeScore = (spec: PresetCardSpec) => {
      const c = specToCard(spec, 0, lens);
      return visFrac(c, toRect) * drumVis(c);
    };

    const isOffscreen = (spec: PresetCardSpec) => placeScore(spec) < ch.place;
    const rising = nextSpecs.filter((s) => !isOffscreen(s) && nextLook.rises?.(s));
    const targets = nextSpecs.filter((s) => !isOffscreen(s) && !nextLook.rises?.(s));
    const entering = nextSpecs.filter(isOffscreen);

    const eps = 0.001;
    const velOf = (card: CardPose): Vec3 => {
      const nxt = opts.still || prevLook.step !== undefined ? null : lookLife(prevLook, card.key, tPrev + eps);
      return nxt
        ? ([0, 1, 2].map((c) => ((nxt.at[c] - card.at[c]) / eps) * CAT_CFG.runs * ch.over) as Vec3)
        : [0, 0, 0];
    };
    const dist2D = (a: Vec3, b: Vec3) => {
      const sa = toScreen(lens, a);
      const sb = toScreen(lens, b);
      return Math.hypot(sa[0] - sb[0], sa[1] - sb[1]);
    };
    const pairDist = (tIdx: number, pIdx: number) => dist2D(prevCards[pIdx].at, targets[tIdx].at);

    const prevScore = prevCards.map((c) => visFrac(c, fromRect) * drumVis(c));
    const maxScore = Math.max(0, ...prevScore);
    const usable = prevScore.map((s) => s >= Math.min(ch.place, maxScore));
    const maxFanout = Math.ceil(targets.length / Math.max(1, usable.filter(Boolean).length));

    const match = targets.map(() => -1);
    const fanout = prevCards.map(() => 0);
    const coLocated = targets.map((a, i) =>
      targets.flatMap((b, j) => (j !== i && dist2D(a.at, b.at) <= 1 ? [j] : [])),
    );
    const dupColoc = (tIdx: number, pic: number) =>
      coLocated[tIdx].some((j) => match[j] >= 0 && prevCards[match[j]].picture === pic);

    const pairs = targets
      .flatMap((_, tIdx) =>
        prevCards.flatMap((_, pIdx) => (usable[pIdx] ? [{ p: tIdx, i: pIdx, reach: pairDist(tIdx, pIdx) }] : [])),
      )
      .sort((a, b) => a.reach - b.reach);

    const prevRanks = prevLook.keeps ? readOrder(restOrders.get(intoIdx - 1), restStepCount(intoIdx - 1))?.ranks : undefined;
    const rankOf = (pIdx: number) => prevRanks?.get(prevSpecs[pIdx].key);
    const depthScore = (pIdx: number) =>
      rankOf(pIdx) ?? prevSpecs[pIdx].layer ?? prevCards[pIdx].size * toScreen(lens, prevCards[pIdx].at)[2];

    const soonSpecs =
      nextLook.step === undefined
        ? []
        : nextLook.lives(tNext + 2 * nextLook.step).filter((s) => !nextSpecs.some((x) => x.key === s.key));
    const maxLayer = Math.max(-Infinity, ...targets.map((s) => s.layer ?? 0));
    const soonPics = new Set(
      soonSpecs.filter((s) => Math.abs((s.layer ?? 0) - maxLayer) < ch.twins).map((s) => s.picture),
    );
    const avoidPic = (tIdx: number, pic: number) => dupColoc(tIdx, pic) || (coLocated[tIdx].length > 0 && soonPics.has(pic));

    const prevPolys = prevCards.map((c) => ({ key: c.key, ...projectPoly(c, lens) }));
    const covers = (a: number, b: number) =>
      polyOverlap2D(prevPolys[a].seen, prevPolys[b].seen) &&
      (rankOf(a) !== undefined && rankOf(b) !== undefined
        ? rankOf(a)! > rankOf(b)!
        : prevSpecs[a].layer !== undefined && prevSpecs[b].layer !== undefined
          ? prevSpecs[a].layer! > prevSpecs[b].layer!
          : overlapDepthOrder(prevPolys[a], prevPolys[b], EYE) === 1);
    const isCovered = (pIdx: number) => prevCards.some((_, j) => j !== pIdx && covers(j, pIdx));

    for (const tier of [0, 1, 2]) {
      for (const pair of pairs) {
        if (
          match[pair.p] === -1 &&
          fanout[pair.i] < maxFanout &&
          (tier === 2 || (!avoidPic(pair.p, prevCards[pair.i].picture) && (tier === 1 || !isCovered(pair.i))))
        ) {
          match[pair.p] = pair.i;
          fanout[pair.i]++;
        }
      }
    }

    for (let iter = 0, changed = true; changed && iter < 20; iter++) {
      changed = false;
      for (let a = 0; a < targets.length; a++) {
        for (let b = a + 1; b < targets.length; b++) {
          const [pa, pb] = [match[a], match[b]];
          if (pa === pb || pa < 0 || pb < 0) continue;
          if (Math.max(pairDist(a, pb), pairDist(b, pa)) < Math.max(pairDist(a, pa), pairDist(b, pb)) - 1e-6) {
            [match[a], match[b]] = [pb, pa];
            changed = true;
          }
        }
      }
    }

    const maxReach = Math.max(0, ...targets.map((_, tIdx) => (match[tIdx] < 0 ? 0 : pairDist(tIdx, match[tIdx]))));
    const withinLimit = (cand: number, cur: number) =>
      targets.every((_, tIdx) => match[tIdx] !== cur || pairDist(tIdx, cand) <= ch.longer * maxReach);

    for (let iter = 0, changed = true; changed && iter < prevCards.length; iter++) {
      changed = false;
      for (let pIdx = 0; pIdx < prevCards.length; pIdx++) {
        if (!fanout[pIdx]) continue;
        const badPic = (cand: number) =>
          targets.some((_, tIdx) => match[tIdx] === pIdx && avoidPic(tIdx, prevCards[cand].picture));
        const ok = (cand: number) => usable[cand] && !fanout[cand] && covers(cand, pIdx) && withinLimit(cand, pIdx);
        let repl = prevCards.findIndex((_, cand) => ok(cand) && !badPic(cand));
        if (repl < 0) repl = prevCards.findIndex((_, cand) => ok(cand));
        if (repl >= 0) {
          for (let tIdx = 0; tIdx < targets.length; tIdx++) if (match[tIdx] === pIdx) match[tIdx] = repl;
          fanout[repl] = fanout[pIdx];
          fanout[pIdx] = 0;
          changed = true;
        }
      }
    }

    const tgtPolys = targets.map((s) => ({ key: s.key, ...projectPoly(specToCard(s, 0, lens), lens) }));
    const swapEligible = (a: number, b: number, pa: number, pb: number) =>
      dist2D(targets[a].at, targets[b].at) <= 1 ||
      (dist2D(prevCards[pa].at, prevCards[pb].at) <= 1 && polyOverlap2D(tgtPolys[a].seen, tgtPolys[b].seen));

    for (let iter = 0, changed = true; changed && iter < targets.length; iter++) {
      changed = false;
      for (let a = 0; a < targets.length; a++) {
        for (let b = 0; b < targets.length; b++) {
          const [pa, pb] = [match[a], match[b]];
          if (pa < 0 || pb < 0 || pa === pb || !swapEligible(a, b, pa, pb)) continue;
          if ((targets[a].layer ?? 0) > (targets[b].layer ?? 0) && depthScore(pa) < depthScore(pb)) {
            [match[a], match[b]] = [pb, pa];
            changed = true;
          }
        }
      }
    }

    const nearest2 = targets.map((s, i) =>
      targets
        .map((o, j) => ({ q: j, d: j === i ? Infinity : dist2D(s.at, o.at) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 2)
        .map((x) => x.q),
    );
    const tgtFront = (a: number, b: number) => {
      if (!polyOverlap2D(tgtPolys[a].seen, tgtPolys[b].seen)) return false;
      const ord = overlapDepthOrder(tgtPolys[a], tgtPolys[b], EYE);
      return ord === 1 || (ord === 0 && (targets[a].layer ?? 0) > (targets[b].layer ?? 0));
    };

    const assignedPics = targets.map(() => -1);
    const picCounts = opts.aspects.map(() => 0);
    const primaries = new Set<number>();
    const prevPrimary = new Map<number, number>();
    for (let pIdx = 0; pIdx < prevCards.length; pIdx++) {
      const list = targets
        .map((_, tIdx) => tIdx)
        .filter((tIdx) => match[tIdx] === pIdx)
        .sort((a, b) => pairDist(a, pIdx) - pairDist(b, pIdx));
      const top = list.find((a) => !list.some((b) => b !== a && tgtFront(b, a))) ?? list[0];
      if (top !== undefined) {
        prevPrimary.set(pIdx, top);
        primaries.add(top);
        assignedPics[top] = prevCards[pIdx].picture;
        picCounts[prevCards[pIdx].picture]++;
      }
    }
    for (let tIdx = 0; tIdx < targets.length; tIdx++) {
      if (primaries.has(tIdx) || match[tIdx] === -1) continue;
      const avoid = [...nearest2[tIdx].map((j) => assignedPics[j]), prevCards[match[tIdx]].picture];
      assignedPics[tIdx] = opts.aspects
        .map((_, p) => p)
        .sort((a, b) => Number(avoid.includes(a)) - Number(avoid.includes(b)) || picCounts[a] - picCounts[b] || a - b)[0];
      picCounts[assignedPics[tIdx]]++;
    }

    const diag = Math.hypot(vp.width, vp.height);
    const flights: FlightSpec[] = [];
    const scrollPx = ch.over * TIMING_K.each * vp.height;
    const baseDur = (d: number) => lerp(ch.takes[0], ch.takes[1], clamp(d / diag, 0, 1));
    const speedDur = (d: number) => clamp(Math.max(baseDur(d), d / (ch.pace * scrollPx)), ch.takes[0], ch.takes[1]);
    const effDist = (tIdx: number, pIdx: number) => {
      const sv = screenVel(lens, prevCards[pIdx].at, velOf(prevCards[pIdx]));
      const sp = toScreen(lens, prevCards[pIdx].at);
      const st = toScreen(lens, targets[tIdx].at);
      const dist = pairDist(tIdx, pIdx);
      const dot = (sv[0] * (st[0] - sp[0]) + sv[1] * (st[1] - sp[1])) / Math.max(1e-9, dist);
      return dist + 2 * MAX_HERMITE_VEL * speedDur(dist) * Math.max(0, -dot);
    };
    const flightDur = (tIdx: number, pIdx: number) =>
      clamp(Math.max(baseDur(pairDist(tIdx, pIdx)), effDist(tIdx, pIdx) / (ch.pace * scrollPx)), ch.takes[0], ch.takes[1]);
    const qSign = (a: CardPose, b: PresetCardSpec) =>
      a.q.reduce((s, v, i) => s + v * b.q[i], 0) < 0 ? -1 : 1;

    for (let tIdx = 0; tIdx < targets.length; tIdx++) {
      const pIdx = match[tIdx];
      if (pIdx < 0) continue;
      const target = targets[tIdx];
      bonds.set(target.key, { wall: -1, picture: assignedPics[tIdx] });
      const src = prevCards[pIdx];
      if (primaries.has(tIdx)) {
        flights.push({
          key: target.key,
          twin: src.key,
          from: src,
          sets: prevLook.keeps ? undefined : prevSpecs[pIdx].layer,
          seenBy: lens,
          velocity: velOf(src),
          to: target.key,
          a: 0,
          b: flightDur(tIdx, pIdx),
          sign: qSign(src, target),
          turn: ch.turns,
          lift: ch.lift,
        });
        continue;
      }
      const backScale = 1.05;
      const [sx, sy, sz] = src.at;
      const direct = effDist(tIdx, pIdx) / (ch.pace * scrollPx) <= baseDur(pairDist(tIdx, pIdx));
      const cloneCard: CardPose = { ...specToCard(target, 0, lens), key: target.key, picture: assignedPics[tIdx] };
      const [tx, ty] = toScreen(lens, target.at);
      const cornerOffs = cardCorners(cloneCard, ...shapeOf(cloneCard)).map((p): Vec3 => {
        const [px, py] = toScreen(lens, p);
        return [px - tx, py - ty, 0];
      });
      const { at: [hx, hy], k: hk } = fitInsideHull(lens, src, cornerOffs, [tx, ty]);
      const farDepth = backScale * Math.max(...cardOutline(src, ...shapeOf(src), 8).map((p) => FOCAL - p[2]));
      flights.push({
        key: target.key,
        from:
          direct && !src.drum
            ? {
                ...src,
                key: target.key,
                picture: assignedPics[tIdx],
                at: [sx * backScale, sy * backScale, FOCAL - (FOCAL - sz) * backScale],
                size: src.size * backScale * 0.9,
                shape: shapeOf(src),
              }
            : {
                ...cloneCard,
                at: fromScreen(lens, [hx, hy, lens.zoom / farDepth]),
                size: (hk * cloneCard.size * farDepth) / (FOCAL - target.at[2]),
                clip: src.clip,
              },
        seenBy: lens,
        velocity: velOf(src),
        to: target.key,
        a: 0,
        b: flightDur(tIdx, pIdx),
        sign: qSign(src, target),
        turn: ch.turns,
        lift: ch.lift,
        behind: targets[prevPrimary.get(pIdx)!].key,
      });
    }

    for (let pIdx = 0; pIdx < prevCards.length; pIdx++) {
      if (fanout[pIdx]) continue;
      const src = prevCards[pIdx];
      flights.push({
        key: src.key,
        twin: src.key,
        from: src,
        sets: prevLook.keeps ? undefined : prevSpecs[pIdx].layer,
        seenBy: lens,
        velocity: velOf(src),
        cut: prevLook.framed ? 2 : undefined,
        fades: rising.length ? ch.rise[0] : undefined,
        to: { ...src, at: [4 * src.at[0], 4 * src.at[1], FOCAL - 4 * (FOCAL - src.at[2])], haze: 1 },
        a: 0,
        b: ch.takes[1],
      });
    }

    for (const spec of entering) {
      flights.push({
        key: spec.key,
        from: specToCard(nextLook.comes(spec, tNext), nextLook.framed ? 2 : 0, lens),
        seenBy: lens,
        velocity: [0, 0, 0],
        to: spec.key,
        a: 0,
        b: ch.takes[1],
        comes: true,
      });
    }

    return {
      into: intoIdx,
      flights,
      from: fromRect,
      to: toRect,
      orders: [],
      rises: new Set(rising.map((s) => s.key)),
    };
  };

  const buildWay = (
    wallCards: CardPose[],
    wRect: Rect,
    wLens: LensState,
    slid: number,
    reversing: boolean,
    catIdx = activeCat,
    t = activeTime,
    extraMaps: Array<Map<number, CardPose>> = [],
  ) => {
    const look = presetSet!.looks[catIdx];
    const fLens = lensForRect(fieldRect!, presetSet!.zoom);
    const ov = CAT_CFG.over;
    const visBox = intersectRect(padRect(wRect, 2 + WALL_CFG.slide * (1 - slid)), fullRect());
    const diagScore = (c: CardPose) => {
      const [sx, sy] = toScreen(wLens, c.at);
      return (sx - visBox.left) / visBox.width + (visBox.top + visBox.height - sy) / visBox.height;
    };
    const seenExtra = (c: CardPose) =>
      extraMaps.some((m) => {
        const hit = m.get(c.key);
        return !!hit && boundsTouch(screenBounds(wLens, hit), intersectRect(wRect, fullRect()));
      });
    const sourceCards = wallCards
      .filter((c) => boundsTouch(screenBounds(wLens, c), visBox) || seenExtra(c))
      .sort((a, b) => diagScore(a) - diagScore(b));

    const [vcx, vcy] = [visBox.left + visBox.width / 2, visBox.top + visBox.height / 2];
    const distFromWall = (s: PresetCardSpec) => {
      const [sx, sy] = toScreen(fLens, s.at);
      return Math.hypot(sx - vcx, sy - vcy);
    };
    const targets = lookLives(look, t)
      .filter((s) => s.haze < 0.99 && boundsTouch(screenBounds(fLens, specToCard(s, 0, fLens)), fieldRect!))
      .sort((a, b) => a.at[2] - b.at[2] || distFromWall(b) - distFromWall(a));
    const takeable = (s: PresetCardSpec) => look.takes?.(s) ?? true;

    const matchMap = new Map<number, PresetCardSpec>();
    const arriveMap = new Map<number, number>();
    const leaveMap = new Map<number, number>();
    let gathers = ov.gathers;

    if (reversing) {
      const byKey = new Map(targets.map((s) => [s.key, s]));
      for (const [k, b] of bonds) {
        const hit = byKey.get(k);
        if (hit && takeable(hit)) matchMap.set(b.wall, hit);
      }
    } else if (look.round) {
      bonds.clear();
      const cand = targets.filter(takeable);
      const n = Math.min(cand.length, sourceCards.length);
      const picked: CardPose[] = [];
      const counts = new Map<number, number>();
      let cursor = sourceCards.length - 1;
      for (let i = 0; i < n; i++) {
        const nearPics = [i - 1, i - 2, i + 1 - n, i + 2 - n].flatMap((j) =>
          j >= 0 && j < i ? [picked[j].picture] : [],
        );
        let bestIdx = cursor;
        let bestCost = Infinity;
        for (let r = cursor; r >= n - 1 - i; r--) {
          const pic = sourceCards[r].picture;
          const cost = (counts.get(pic) ?? 0) * 10 + (nearPics.includes(pic) ? 100 : 0) + (cursor - r);
          if (cost < bestCost) {
            bestIdx = r;
            bestCost = cost;
          }
        }
        const card = sourceCards[bestIdx];
        picked.push(card);
        counts.set(card.picture, (counts.get(card.picture) ?? 0) + 1);
        cursor = bestIdx - 1;
        while (cursor >= 0 && picked.includes(sourceCards[cursor])) cursor--;
        if (bestIdx < sourceCards.length - 1 && !picked.includes(sourceCards[bestIdx + 1])) cursor = bestIdx + 1;
      }
      picked.sort((a, b) => sourceCards.indexOf(a) - sourceCards.indexOf(b));
      const dupRing = (i: number) =>
        [i - 2, i - 1, i + 1, i + 2].some(
          (j) => picked[(j + n) % n] !== picked[i] && picked[(j + n) % n].picture === picked[i].picture,
        );
      for (let i = 0; i < n; i++) {
        if (!dupRing(i)) continue;
        for (let j = Math.max(0, i - 3); j < Math.min(n, i + 4); j++) {
          if (j === i) continue;
          [picked[i], picked[j]] = [picked[j], picked[i]];
          if (!dupRing(i) && !dupRing(j)) break;
          [picked[i], picked[j]] = [picked[j], picked[i]];
        }
      }

      const sinking = sourceCards.filter((c) => !picked.includes(c));
      for (let i = 0; i < sinking.length; i++) {
        leaveMap.set(sinking[i].key, lerp(ov.away[0], ov.away[1], sinking.length > 1 ? i / (sinking.length - 1) : 0));
      }

      gathers = ov.gathers;
      const [g0, g1] = ov.gathers;
      const t0 = ringTimeAtOver(look, g0, gathers);
      const entryPt = lookLives(look, t0)
        .filter((s) => takeable(s) && qRot(s.q, [0, 0, 1])[2] > ov.round.faces)
        .map((s) => toScreen(fLens, s.at))
        .sort((a, b) => Math.hypot(a[0] - vcx, a[1] - vcy) - Math.hypot(b[0] - vcx, b[1] - vcy))[0];

      const arriveOver = picked.map((_, i) => {
        const targetT = t0 + (i * look.round!) / lookCount(look);
        let lo = g0;
        let hi = g1;
        for (let k = 0; k < 40; k++) {
          const mid = (lo + hi) / 2;
          if (ringTimeAtOver(look, mid, gathers) < targetT) lo = mid;
          else hi = mid;
        }
        return i ? hi : g0;
      });
      const rideDur = (i: number) => {
        const targetT = ringTimeAtOver(look, arriveOver[i], gathers) - (ov.round.ride * look.round!) / lookCount(look);
        let lo = arriveOver[i] - 0.5;
        let hi = arriveOver[i];
        for (let k = 0; k < 40; k++) {
          const mid = (lo + hi) / 2;
          if (ringTimeAtOver(look, mid, gathers) < targetT) lo = mid;
          else hi = mid;
        }
        return arriveOver[i] - hi;
      };

      let lastLeave = ov.away[1];
      for (let i = 0; i < picked.length; i++) {
        const [sx, sy] = toScreen(wLens, picked[i].at);
        const dist = entryPt ? Math.hypot(entryPt[0] - sx, entryPt[1] - sy) : 0;
        const rd = rideDur(i);
        lastLeave = Math.max(
          lastLeave + ov.after,
          arriveOver[i] - rd - clamp(dist / (TIMING_K.over * vp.height * ov.speed), ov.takes[0], ov.takes[1]),
        );
        leaveMap.set(picked[i].key, Math.max(ov.away[1], Math.min(lastLeave, arriveOver[i] - rd - ov.takes[0])));
      }

      const pool = new Set(cand.map((s) => s.key));
      let aim: Vec2 = entryPt ? [entryPt[0], entryPt[1]] : [vcx, vcy];
      for (let i = 0; i < picked.length; i++) {
        const ti = ringTimeAtOver(look, arriveOver[i], gathers);
        let best: PresetCardSpec | null = null;
        let bestD = Infinity;
        for (const k of pool) {
          const s = lookLife(look, k, ti);
          if (!s || qRot(s.q, [0, 0, 1])[2] < 0.25) continue;
          const [sx, sy] = toScreen(fLens, s.at);
          const d = Math.hypot(sx - aim[0], sy - aim[1]);
          if (d < bestD) {
            best = s;
            bestD = d;
          }
        }
        if (best && !i) {
          const p0 = toScreen(fLens, best.at);
          aim = [p0[0], p0[1]];
        }
        if (best) {
          pool.delete(best.key);
          matchMap.set(picked[i].key, best);
          arriveMap.set(picked[i].key, arriveOver[i]);
          bonds.set(best.key, { wall: picked[i].key, picture: picked[i].picture });
        }
      }
    } else {
      bonds.clear();
      const cand = targets.filter(takeable);
      const chosen = new Set<CardPose>();
      const counts = new Map<number, number>();
      for (let lim = 1; chosen.size < Math.min(cand.length, sourceCards.length); lim++) {
        for (let i = sourceCards.length - 1; i >= 0 && chosen.size < cand.length; i--) {
          const c = sourceCards[i];
          if (!chosen.has(c) && (counts.get(c.picture) ?? 0) < lim) {
            chosen.add(c);
            counts.set(c.picture, (counts.get(c.picture) ?? 0) + 1);
          }
        }
      }
      const picked = sourceCards.filter((c) => chosen.has(c));
      const slots = cand.slice(cand.length - picked.length);
      const picOf = new Map(targets.map((s) => [s.key, s.picture]));
      for (let i = 0; i < slots.length; i++) picOf.set(slots[i].key, picked[i].picture);
      const d3 = (a: PresetCardSpec, b: PresetCardSpec) =>
        Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]);
      let minStep = Infinity;
      for (let i = 0; i < targets.length; i++) {
        for (let j = i + 1; j < targets.length; j++) minStep = Math.min(minStep, d3(targets[i], targets[j]));
      }
      const neigh = new Map(slots.map((s) => [s.key, targets.filter((o) => o !== s && d3(o, s) < 2.05 * minStep)]));
      const conflict = (s: PresetCardSpec, pic: number) => neigh.get(s.key)!.some((o) => picOf.get(o.key) === pic);
      for (let i = 0; i < slots.length; i++) {
        if (!conflict(slots[i], picked[i].picture)) continue;
        for (let j = Math.max(0, i - 4); j < Math.min(slots.length, i + 5); j++) {
          if (j === i) continue;
          const [a, b] = [picked[i], picked[j]];
          [picked[i], picked[j]] = [b, a];
          picOf.set(slots[i].key, b.picture);
          picOf.set(slots[j].key, a.picture);
          if (!conflict(slots[i], b.picture) && !conflict(slots[j], a.picture)) break;
          [picked[i], picked[j]] = [a, b];
          picOf.set(slots[i].key, a.picture);
          picOf.set(slots[j].key, b.picture);
        }
      }
      for (let i = 0; i < slots.length; i++) {
        matchMap.set(picked[i].key, slots[i]);
        bonds.set(slots[i].key, { wall: picked[i].key, picture: picked[i].picture });
      }
    }

    const rankOfTarget = new Map(targets.map((s, idx) => [s.key, idx]));
    const tgtRank = (s?: PresetCardSpec) => (s ? (rankOfTarget.get(s.key) ?? Infinity) : Infinity);
    const pairs = sourceCards.map((c) => ({ c, l: matchMap.get(c.key) }));
    if (reversing) pairs.sort((a, b) => tgtRank(a.l) - tgtRank(b.l));

    const flights: FlightSpec[] = [];
    const endPt = look.end();
    const planned = pairs.map(({ c, l }, idx) => {
      const rank = pairs.length > 1 ? idx / (pairs.length - 1) : 0;
      const outCard: CardPose = reversing
        ? { ...pushNearestEdge(wLens, c), lens: wLens }
        : look.round
          ? { ...c, at: [c.at[0], c.at[1], c.at[2] - 5 * (FOCAL - c.at[2])], haze: 1, lens: wLens }
          : { ...c, at: endPt, haze: 1, lens: fLens };
      const p0 = toScreen(wLens, c.at);
      const p1 = l ? toScreen(fLens, l.at) : toScreen(outCard.lens!, outCard.at);
      const trip = Math.max(1, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
      const a = leaveMap.get(c.key) ?? lerp(ov.leaves[0], ov.leaves[1], rank);
      const b =
        arriveMap.get(c.key) ??
        a +
          (!l && look.round && !reversing
            ? ov.takes[1]
            : clamp(trip / (TIMING_K.over * vp.height * ov.speed), ov.takes[0], ov.takes[1]));
      return { c, l, rank, out: outCard, trip, a, b };
    });

    let lastEnd = -Infinity;
    for (const item of planned
      .filter((x) => x.l && !arriveMap.has(x.c.key))
      .sort((a, b) => tgtRank(a.l) - tgtRank(b.l))) {
      item.b = Math.max(item.b, lastEnd + ov.after);
      lastEnd = item.b;
    }
    const byLeave = [...planned].sort((a, b) => a.a - b.a);
    for (let i = 0; i < byLeave.length; i++) byLeave[i].rank = byLeave.length > 1 ? i / (byLeave.length - 1) : 0;

    const slideFrac = (a: number, b: number) => {
      const rideT = (ov.round.ride * look.round!) / lookCount(look);
      let lo = 0.3;
      let hi = 0.95;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (ringTimeAtOver(look, b, gathers) - ringTimeAtOver(look, a + mid * (b - a), gathers) > rideT) lo = mid;
        else hi = mid;
      }
      return lo;
    };

    const arriveOrder = new Map([...arriveMap].sort((a, b) => a[1] - b[1]).map(([k], i) => [k, i]));
    for (const { c, l, rank, out, trip, a, b } of planned) {
      const turnStart = clamp(1 - (ov.turns.last * Math.hypot(vp.width, vp.height)) / trip, ov.turns.from[0], ov.turns.from[1]);
      const end = Math.min(b, ov.done);
      flights.push({
        key: l ? l.key : c.key,
        twin: c.key,
        from: c,
        seenBy: wLens,
        velocity: [0, 0, 0],
        to: l ? l.key : out,
        a,
        b: end,
        sinks: !l,
        rank,
        turns: turnStart,
        round: arriveMap.has(c.key),
        slides: arriveMap.has(c.key) ? slideFrac(a, end) : undefined,
        order: arriveMap.has(c.key) ? (arriveOrder.get(c.key) ?? 0) : undefined,
        far: !l && !!look.round && !reversing,
      });
    }

    const matchedKeys = new Set(pairs.flatMap((x) => (x.l ? [x.l.key] : [])));
    const extra = targets.filter((s) => !matchedKeys.has(s.key) && takeable(s));
    const rises = new Map<number, Vec2>();
    for (let i = 0; i < extra.length; i++) {
      if (!look.rises?.(extra[i])) continue;
      const start = lerp(ov.far[0], ov.far[1] - ov.comes, extra.length > 1 ? i / (extra.length - 1) : 0);
      rises.set(extra[i].key, [start, start + ov.comes]);
    }
    for (const s of targets) {
      if (matchedKeys.has(s.key) || rises.has(s.key)) continue;
      const idx = extra.indexOf(s);
      const start =
        idx < 0 ? ov.near[0] : lerp(ov.far[0], ov.far[1] - ov.comes, extra.length > 1 ? idx / (extra.length - 1) : 0);
      flights.push({
        key: s.key,
        from: specToCard(look.comes(s, t), 1, fLens),
        seenBy: fLens,
        velocity: [0, 0, 0],
        to: s.key,
        a: start,
        b: idx < 0 ? ov.near[1] : start + ov.comes,
        comes: true,
      });
    }

    const behind = Math.min(...sourceCards.map((c) => toScreen(wLens, c.at)[2])) / 1.08;
    const ahead = look.round
      ? ov.round.ahead *
        Math.max(
          ...[0, 0.5].flatMap((step) =>
            lookLives(look, ringTimeAtOver(look, ov.gathers[0], gathers) + (step * look.round!) / targets.length)
              .map((s) => specToCard(s, 0, fLens))
              .flatMap((c) => [c.at, ...cardCorners(c, ...shapeOf(c))])
              .map((p) => toScreen(fLens, p)[2]),
          ),
          ...sourceCards.flatMap((c) => cardCorners(c, ...shapeOf(c)).map((p) => toScreen(wLens, p)[2])),
        )
      : 0;

    way = { flights, wall: wRect, behind, ahead, rises, gathers };
  };

  const evalWayFlight = (
    fl: FlightSpec,
    over: number,
    look: PresetLook,
    t: number,
    src: CardPose,
  ): CardPose => {
    const fLens = lensForRect(fieldRect!, presetSet!.zoom);
    const u = remap(over, [fl.a, fl.b]);
    const isRound = !!fl.round && typeof fl.to === 'number';
    const d = isRound ? fl.slides! : 1;
    const joinOver = fl.a + d * (fl.b - fl.a);
    const p = softLinear(u / d, clamp(CAT_CFG.over.soft / (d * (fl.b - fl.a)), 0.25, 0.4));
    const pushOut = isRound ? 1 - quinticRemap(p, [1 - CAT_CFG.over.round.sinks, 1]) : 1;

    const ringAhead = (key: number, rt: number, outAmt: number): CardPose => {
      const card = specToCard(lookLife(look, key, rt)!, 1, fLens);
      const lift = outAmt * CAT_CFG.over.round.out * card.size * shapeOf(card)[0];
      const dir = norm3([-card.at[0], -card.at[1], FOCAL - card.at[2]]);
      return { ...card, at: [card.at[0] + dir[0] * lift, card.at[1] + dir[1] * lift, card.at[2] + dir[2] * lift] };
    };

    const dst =
      typeof fl.to === 'number'
        ? isRound && u < d
          ? ringAhead(fl.to, ringTimeAtOver(look, joinOver), pushOut)
          : specToCard(lookLife(look, fl.to, t)!, 1, fLens)
        : fl.to;

    if (fl.comes) {
      const s = softLinear(u, 0.4);
      return { ...lerpCard(src, dst, s), key: fl.key, q: dst.q, clip: look.framed ? 2 : 0, lens: fLens };
    }

    const s0 = toScreen(fl.seenBy, src.at);
    const s1 = toScreen(dst.lens ?? fLens, dst.at);
    let screenSize = lerp(src.size * s0[2], dst.size * s1[2], p);
    const backScale = way!.behind / (1 + 0.1 * (1 - (fl.rank ?? 1)));
    const dipScale = lerp(s0[2], backScale, quinticRemap(u, [0, 0.35]));
    const forward = quinticRemap(u, fl.sinks ? [0.05, 0.8] : [0.08, 1]);
    const frontScale = lerp(
      s0[2],
      way!.ahead * CAT_CFG.over.round.apart ** (fl.order ?? 0),
      quinticRemap(u, [0, 0.35 * d]),
    );
    const sc = isRound
      ? 1 / lerp(1 / frontScale, 1 / s1[2], quinticRemap(u, [0.5 * d, d]))
      : 1 / lerp(1 / (dipScale + (s1[2] - backScale) * forward), 1 / dipScale + (1 / s1[2] - 1 / backScale) * forward, 0.15);

    let sx = lerp(s0[0], s1[0], p);
    let sy = lerp(s0[1], s1[1], p);
    let q = qNlerp(
      src.q,
      dst.q,
      quinticRemap(
        u,
        isRound
          ? [CAT_CFG.over.round.turns[0] * d, CAT_CFG.over.round.turns[1] * d]
          : [fl.turns ?? 0.5, CAT_CFG.over.turns.to],
      ),
    );

    if (isRound && u < d) {
      const eps = 0.001;
      const nxt = ringAhead(fl.to as number, ringTimeAtOver(look, joinOver + eps), pushOut);
      const sn = toScreen(fLens, nxt.at);
      const gain = (-hermiteVel(1 - u / d) * d * (fl.b - fl.a)) / eps;
      sx += (sn[0] - s1[0]) * gain;
      sy += (sn[1] - s1[1]) * gain;
      screenSize += (nxt.size * sn[2] - dst.size * s1[2]) * gain;
      const [rx, ry, rz, rw] = qMul(nxt.q, [-dst.q[0], -dst.q[1], -dst.q[2], dst.q[3]]);
      const vLen = Math.hypot(rx, ry, rz) * Math.sign(rw || 1);
      const k = Math.abs(vLen) < 1e-12 ? 0 : (2 * Math.atan2(Math.abs(vLen), Math.abs(rw)) * gain) / vLen;
      q = qMul(qAxisAngle([rx * k, ry * k, rz * k]), q);
    }

    const lens: LensState = {
      zoom: fl.seenBy.zoom * (fLens.zoom / fl.seenBy.zoom) ** p,
      shift: [lerp(fl.seenBy.shift[0], fLens.shift[0], p), lerp(fl.seenBy.shift[1], fLens.shift[1], p)],
    };
    const [sa, sb] = [shapeOf(src), shapeOf(dst)];
    return {
      ...lerpCard(src, { ...dst, key: fl.key }, p),
      key: fl.key,
      picture: src.picture,
      at: fromScreen(lens, [sx, sy, sc]),
      felt: isRound ? fromScreen(lens, [sx, sy, 1 / lerp(1 / s0[2], 1 / s1[2], p)]) : undefined,
      size: screenSize / sc,
      q,
      haze: lerp(src.haze, dst.haze, quinticRemap(u, fl.sinks ? [0.65, 0.92] : [0.4, 1])),
      clip: 1,
      shape: src.shape || dst.shape ? [lerp(sa[0], sb[0], p), lerp(sa[1], sb[1], p)] : null,
      lens,
    };
  };

  const evalSwapFlight = (
    fl: FlightSpec,
    u: number,
    look: PresetLook,
    t: number,
    src: CardPose,
  ): CardPose => {
    const fLens = lensForRect(fieldRect!, presetSet!.zoom);
    const dst =
      typeof fl.to === 'number'
        ? (() => {
            const spec = lookLife(look, fl.to, t);
            return spec ? specToCard(spec, 1, fLens) : src;
          })()
        : fl.to;
    const s = septic(u);
    const h0 = hermiteInv(u);
    const dur = fl.b - fl.a;
    const p0 = toScreen(fl.seenBy, src.at);
    const p1 = toScreen(fLens, dst.at);
    const vel = screenVel(fl.seenBy, src.at, fl.velocity);
    const sx = h0 * p0[0] + hermiteVel(u) * vel[0] * dur + (1 - h0) * p1[0];
    const sy = h0 * p0[1] + hermiteVel(u) * vel[1] * dur + (1 - h0) * p1[1];
    const size = lerp(src.size, dst.size, s);
    const screenSize = h0 * src.size * p0[2] + hermiteVel(u) * src.size * vel[2] * dur + (1 - h0) * dst.size * p1[2];
    const lift = fl.lift
      ? 1 + fl.lift * (quinticRemap(u, [0, 0.3]) - quinticRemap(u, [fl.turn?.[1] ?? 0.85, 1]))
      : 1;
    const screenPt: Vec3 = [sx, sy, (screenSize / size) * lift];
    const lens: LensState = {
      zoom: fl.seenBy.zoom * (fLens.zoom / fl.seenBy.zoom) ** (1 - h0),
      shift: [lerp(fl.seenBy.shift[0], fLens.shift[0], 1 - h0), lerp(fl.seenBy.shift[1], fLens.shift[1], 1 - h0)],
    };
    const [sa, sb] = [shapeOf(src), shapeOf(dst)];
    const turnT = fl.turn ? quinticRemap(u, fl.turn) : s;
    const q = fl.sign
      ? qNorm([
          lerp(src.q[0], fl.sign * dst.q[0], turnT),
          lerp(src.q[1], fl.sign * dst.q[1], turnT),
          lerp(src.q[2], fl.sign * dst.q[2], turnT),
          lerp(src.q[3], fl.sign * dst.q[3], turnT),
        ])
      : qNlerp(src.q, dst.q, turnT);
    const blended = lerpCard(src, { ...dst, key: fl.key }, s);
    return {
      ...blended,
      key: fl.key,
      picture: src.picture,
      at: fromScreen(lens, screenPt),
      size: size / lift,
      drum: scaleDrum(blended.drum, size / lift / (dst.drum ? dst.size : src.size)),
      felt: fl.lift ? fromScreen(lens, [sx, sy, screenSize / size]) : undefined,
      q,
      haze: look.hazeAt
        ? lerp(src.haze, look.hazeAt(fromScreen(fLens, screenPt)), quinticRemap(u, [0, 0.35]))
        : lerp(src.haze, dst.haze, fl.fades ? quinticRemap(u, [0, fl.fades]) : s),
      clip: fl.cut ?? (fl.comes ? (look.framed ? 2 : 0) : 1),
      shape: src.shape || dst.shape ? [lerp(sa[0], sb[0], s), lerp(sa[1], sb[1], s)] : null,
      lens,
    };
  };

  interface EvalFrame {
    items: CatSortItem[];
    flying: Map<number, number>;
    quiet: Set<number>;
    cut: Rect;
    change?: SwapData;
    u?: number;
  }

  const evalSwap = (sw: SwapData, u: number, lens: LensState): { items: CatSortItem[]; flying: Map<number, number> } => {
    const look = presetSet!.looks[sw.into];
    const t = presetTime(sw.into, sw.into + u * CAT_CFG.change.over);
    const items: CatSortItem[] = [];
    const flying = new Map<number, number>();
    const active = new Set<number>();
    for (const fl of sw.flights) {
      const f = remap(u, [fl.a, fl.b]);
      if (f >= 1) continue;
      active.add(fl.key);
      if (f > 0) flying.set(fl.key, f);
      const card = evalSwapFlight(fl, f, look, t, fl.from);
      const spec = typeof fl.to === 'number' ? lookLife(look, fl.to, t) : null;
      const goal = fl.comes ? card : spec ? specToCard(spec, 1, lens) : (fl.to as CardPose);
      items.push({
        card,
        goal,
        twin: fl.twin,
        free: !!fl.comes && f > 0,
        under: fl.behind,
        goes: spec?.layer,
        sinks: !spec && !fl.comes,
        sets: f > 0 ? undefined : fl.sets,
      });
    }
    for (const item of items) {
      if (item.under === undefined) continue;
      const parent = items.find((x) => x.card.key === item.under);
      if (!parent) continue;
      const pChild = { key: item.card.key, ...projectPoly(item.card, lens) };
      const pParent = { key: parent.card.key, ...projectPoly(parent.card, lens) };
      if (!polyOverlap2D(pChild.seen, pParent.seen) || overlapDepthOrder(pChild, pParent, EYE) !== 0) continue;
      const nearChild = Math.min(...pChild.corners.map((c) => FOCAL - c[2]));
      const push = (1.01 * Math.max(...pParent.corners.map((c) => FOCAL - c[2]))) / Math.max(1, nearChild);
      const [ax, ay, az] = item.card.at;
      item.card = {
        ...item.card,
        at: [ax * push, ay * push, FOCAL - (FOCAL - az) * push],
        size: item.card.size * push,
        drum: scaleDrum(item.card.drum, push),
      };
    }
    for (const item of evalLookItems(look, t, active, lens, sw)) {
      const rises = sw.rises.has(item.card.key) && u < CAT_CFG.change.rise[1];
      const haze = rises ? Math.max(item.card.haze, 1 - quinticRemap(u, CAT_CFG.change.rise)) : item.card.haze;
      const card = { ...item.card, haze };
      items.push({ ...item, card, goal: card, rises });
    }
    return { items, flying };
  };

  const evalWay = (over: number, lens: LensState, getSrc: (fl: FlightSpec) => CardPose): EvalFrame => {
    const look = presetSet!.looks[0];
    const t = ringTimeAtOver(look, over);
    const liveKeys = new Set(look.lives(t).map((s) => s.key));
    const items: CatSortItem[] = [];
    const flying = new Map<number, number>();
    const quiet = new Set<number>();
    const active = new Set<number>();
    for (const fl of way!.flights) {
      const u = remap(over, [fl.a, fl.b]);
      active.add(fl.key);
      if ((fl.sinks && u >= 1) || (fl.comes && u <= 0) || (typeof fl.to === 'number' && u >= 1 && !liveKeys.has(fl.to))) {
        continue;
      }
      const spec = typeof fl.to === 'number' ? lookLife(look, fl.to, t) : null;
      const landed = u >= 1 && spec !== null;
      const card = landed
        ? specToCard(spec, fl.comes ? (look.framed ? 2 : 0) : 1, lens)
        : evalWayFlight(fl, over, look, t, getSrc(fl));
      if (u > 0 && u < 1) flying.set(fl.key, u);
      if (fl.far) quiet.add(fl.key);
      const goal = spec ? (fl.comes ? card : specToCard(spec, 1, lens)) : (fl.to as CardPose);
      items.push({
        card,
        goal,
        twin: fl.twin,
        free: !(look.round && u < 1),
        layer: landed && !look.keeps ? spec.layer : undefined,
        goes: spec?.layer,
      });
    }
    for (const item of evalLookItems(look, t, active, lens)) {
      const rRange = way!.rises.get(item.card.key);
      const haze = rRange ? Math.max(item.card.haze, 1 - quinticRemap(over, rRange)) : item.card.haze;
      const card = { ...item.card, haze };
      items.push({ ...item, card, goal: card, free: true });
    }
    const union = unionRect(way!.wall, fieldRect!);
    const cut =
      over <= CAT_CFG.over.close[0]
        ? lerpRect(quinticRemap(over, CAT_CFG.over.open), way!.wall, union)
        : lerpRect(quinticRemap(over, CAT_CFG.over.close), union, fieldRect!);
    return { items, flying, quiet, cut };
  };

  const evalPick = (pick: number, lens: LensState): EvalFrame => {
    const idx = clamp(Math.floor(pick), 0, 6);
    if (hasTransition(idx) && pick - idx < CAT_CFG.change.over) {
      const sw = swaps.get(idx)!;
      const u = (pick - idx) / CAT_CFG.change.over;
      const { items, flying } = evalSwap(sw, u, lens);
      const cut = lerpRect(easeInOutCubicRange(u, [0, 1]), sw.from, sw.to);
      return { items, flying, quiet: new Set(), cut, change: sw, u };
    }
    const look = presetSet!.looks[idx];
    return {
      items: evalLookItems(look, presetTime(idx, pick), new Set(), lens, swaps.get(groupStart(idx))),
      flying: new Map(),
      quiet: new Set(),
      cut: fieldRect!,
    };
  };

  const pickCoord = (p: number) => TIMING_K.over + p * TIMING_K.each;

  const evalAtCoord = (coord: number, lens: LensState): EvalFrame => {
    if (coord >= TIMING_K.over) return evalPick((coord - TIMING_K.over) / TIMING_K.each, lens);
    const map = aheadFn ? aheadMap(hOverStart + coord) : null;
    return evalWay(coord / TIMING_K.over, lens, (fl) => (fl.twin !== undefined ? map?.get(fl.twin) : undefined) ?? fl.from);
  };

  const airPosOf = (card: CardPose, lens: LensState) => {
    const baseLens = fieldRect && presetSet ? lensForRect(fieldRect, presetSet.zoom) : lens;
    return { at: fromScreen(baseLens, toScreen(card.lens ?? lens, card.felt ?? card.at)), zoom: baseLens.zoom };
  };

  const isAirCalm = (air: PaperAirState, card: CardPose) =>
    Math.abs(air.bend) < 0.001 &&
    Math.abs(air.bends) < 0.01 &&
    air.flutter < 1e-4 &&
    Math.abs(air.flutters) < 0.001 &&
    (Math.abs(card.bend) < 1e-6 || air.line === undefined || Math.abs(wrapHalfAngle(air.line - card.axis)) < 0.001);

  const stepTrackAir = (
    prev: Map<number, PaperAirState>,
    frame: EvalFrame,
    dt: number,
    lens: LensState,
  ): Map<number, PaperAirState> => {
    const next = new Map<number, PaperAirState>();
    for (const { card, twin } of frame.items) {
      const p = prev.get(card.key) ?? (twin !== undefined ? prev.get(twin) : undefined);
      const u = frame.flying.get(card.key);
      if (u === undefined && !p) continue;
      const { at, zoom } = airPosOf(card, lens);
      const env =
        u === undefined
          ? 0
          : CAT_CFG.felt *
            smoothstep(0, CAT_CFG.air, u) *
            (1 - smoothstep(CAT_CFG.lands, 1, u)) *
            (frame.quiet.has(card.key) ? CAT_CFG.goes : 1);
      const stepped =
        u === undefined
          ? relaxPaperAir(p!, at, dt)
          : stepPaperAir(p, at, card.q, dt, (env * zoom * FOCAL) / Math.max(1, FOCAL - at[2]));
      const [, air] = blendCardAir(card, { ...stepped, line: p?.line, aim: p?.aim }, dt, true);
      if (!(u === undefined && isAirCalm(air, card))) next.set(card.key, air);
    }
    return next;
  };

  const stepPaperBake = (k: number, lens: LensState): boolean => {
    if (!paperTracks.has(k)) {
      const nextK = [0, 1, 2, 3, 4, 5, 6].find((i) => i > k && hasTransition(i)) ?? 7;
      paperTracks.set(k, {
        from: k ? pickCoord(k) : 0,
        to: pickCoord(nextK),
        rests: k ? pickCoord(k + CAT_CFG.change.over) : TIMING_K.over,
        steps: [],
        done: false,
      });
    }
    const tr = paperTracks.get(k)!;
    if (tr.done) return false;
    const step = 1 / CAT_CFG.paper.steps;
    const idx = tr.steps.length;
    const coord = tr.from + idx * step;
    const prevTr = [...paperTracks.values()].find((t) => t.to === tr.from);
    const prevEnd = prevTr?.steps.length ? getTrackAir(prevTr, prevTr.steps.length - 1) : undefined;
    const prevAir = idx ? getTrackAir(tr, idx - 1) : (prevEnd ?? EMPTY_AIR_MAP);
    const dt = idx || prevEnd ? step / CAT_CFG.paper.pace : 0;
    const nextAir = stepTrackAir(prevAir, evalAtCoord(coord, lens), dt, lens);
    tr.steps.push(nextAir);
    if (coord + step >= tr.to - 1e-9 || (coord >= tr.rests && !nextAir.size)) tr.done = true;
    return true;
  };

  const trackForCoord = (coord: number): PaperTrack | undefined => {
    let best: PaperTrack | undefined;
    for (const tr of paperTracks.values()) {
      if (tr.from <= coord && (!best || tr.from > best.from)) best = tr;
    }
    return best?.steps.length ? best : undefined;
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

  const sampleTrackAir = (coord: number): Map<number, PaperAirState> => {
    const tr = trackForCoord(coord);
    if (!tr) return EMPTY_AIR_MAP;
    const f = (coord - tr.from) * CAT_CFG.paper.steps;
    const maxI = tr.steps.length - 1;
    if (f >= maxI) return getTrackAir(tr, maxI);
    const i = Math.max(0, Math.floor(f));
    const frac = f - i;
    const a = getTrackAir(tr, i);
    const b = getTrackAir(tr, i + 1);
    const out = new Map<number, PaperAirState>();
    for (const [k, v] of a) {
      const nb = b.get(k);
      out.set(k, nb ? lerpAir(v, nb, frac) : v);
    }
    for (const [k, v] of b) if (!a.has(k)) out.set(k, v);
    return out;
  };

  const bakeOneUnit = (lens: LensState): boolean => {
    const looks = presetSet!.looks;
    if (!way && aheadFn && wallRectRef) {
      const snap = aheadFn(hOverSample);
      const slid = evalStoryBasic(hOverSample).slide;
      buildWay(snap.cards, wallRectRef, snap.lens, slid, false, 0, 0, [aheadMap(hOverStart), aheadMap(SLIDE_RANGE[1])]);
      return true;
    }
    if (way && stepPaperBake(0, lens)) return true;
    const waySteps = TIMING_K.over * CAT_CFG.paper.steps;
    if (way && aheadFn && wayOrders.length <= waySteps) {
      const i = wayOrders.length;
      const { items } = evalAtCoord((i / waySteps) * TIMING_K.over, lens);
      wayOrders.push(sortCatItems(items, lens, i ? getOrderAt(wayOrders, i - 1) : EMPTY_ORDER_STATE).last);
      return true;
    }
    for (let k = 0; k < 7; k++) {
      if (hasTransition(k)) {
        if (!swaps.has(k)) {
          swaps.set(k, buildSwap(k, lens));
          return true;
        }
        if (stepPaperBake(k, lens)) return true;
        const sw = swaps.get(k)!;
        const i = sw.orders.length;
        if (i <= CAT_CFG.change.steps) {
          const prevOrd = i
            ? getOrderAt(sw.orders, i - 1)
            : looks[k - 1].keeps
              ? (readOrder(restOrders.get(k - 1), restStepCount(k - 1)) ?? EMPTY_ORDER_STATE)
              : EMPTY_ORDER_STATE;
          const { items } = evalSwap(sw, i / CAT_CFG.change.steps, lens);
          sw.orders.push(sortCatItems(items, lens, prevOrd, i > 0).last);
          return true;
        }
      }
      if (looks[k].keeps) {
        let arr = restOrders.get(k);
        if (!arr) {
          arr = [];
          restOrders.set(k, arr);
        }
        const total = restStepCount(k);
        const i = arr.length;
        if (i <= total) {
          const prevOrd = i
            ? getOrderAt(arr, i - 1)
            : hasTransition(k)
              ? (readOrder(swaps.get(k)!.orders, CAT_CFG.change.steps) ?? EMPTY_ORDER_STATE)
              : looks[k - 1] === looks[k]
                ? (readOrder(restOrders.get(k - 1), restStepCount(k - 1)) ?? EMPTY_ORDER_STATE)
                : EMPTY_ORDER_STATE;
          const [a, b] = restRange(k);
          const t = presetTime(k, a + ((b - a) * i) / total);
          const items = evalLookItems(looks[k], t, new Set(), lens, swaps.get(groupStart(k)));
          arr.push(sortCatItems(items, lens, prevOrd, false).last);
          return true;
        }
      }
    }
    return false;
  };

  const bakeBudget = (lens: LensState) => {
    const deadline = performance.now() + (opts.budget ?? CAT_CFG.change.budget);
    while (performance.now() < deadline && bakeOneUnit(lens));
  };

  const sampleOrderArr = (arr: Array<OrderState | Float64Array> | undefined, u: number, count: number) =>
    arr?.length ? getOrderAt(arr, Math.min(clamp(Math.floor(u * count + 1e-9), 0, count), arr.length - 1)) : undefined;

  const emittedPieces = new Set<string>();
  const packOrderArr = (arr: Array<OrderState | Float64Array>) => arr.map((_, i) => packOrderState(getOrderAt(arr, i)));

  return {
    get field() {
      return fieldRect;
    },
    makeOne() {
      return !!fieldRect && !!presetSet && bakeOneUnit(lensForRect(fieldRect, presetSet.zoom));
    },
    pieces() {
      const out: CategoriesPiece[] = [];
      const emit = (tag: string, ready: boolean, make: () => CategoriesPiece) => {
        if (ready && !emittedPieces.has(tag)) {
          emittedPieces.add(tag);
          out.push(make());
        }
      };
      emit('way', !!way, () => ({ kind: 'way', way: way!, bonds: [...bonds] }));
      for (const [k, tr] of paperTracks) {
        emit(`paper ${k}`, tr.done, () => ({
          kind: 'paper',
          k,
          paper: { ...tr, steps: tr.steps.map((_, i) => packAirMap(getTrackAir(tr, i))) },
        }));
      }
      emit('way orders', wayOrders.length > TIMING_K.over * CAT_CFG.paper.steps, () => ({
        kind: 'way orders',
        steps: packOrderArr(wayOrders),
      }));
      for (const [k, sw] of swaps) {
        emit(`swap ${k}`, true, () => ({
          kind: 'swap',
          k,
          swap: { ...sw, orders: [] },
          bonds: [...bonds],
        }));
        emit(`orders ${k}`, sw.orders.length > CAT_CFG.change.steps, () => ({
          kind: 'orders',
          k,
          steps: packOrderArr(sw.orders),
        }));
      }
      for (const [k, arr] of restOrders) {
        emit(`rest ${k}`, arr.length > restStepCount(k), () => ({
          kind: 'rest',
          k,
          steps: packOrderArr(arr),
        }));
      }
      return out;
    },
    feed(cast, piece) {
      if (cast !== curCast || manualWay) return;
      if ('bonds' in piece) {
        for (const [k, v] of piece.bonds) bonds.set(k, v);
      }
      if (piece.kind === 'way') way ??= piece.way;
      else if (piece.kind === 'paper') paperTracks.set(piece.k, piece.paper);
      else if (piece.kind === 'way orders') wayOrders = piece.steps;
      else if (piece.kind === 'swap') {
        if (!swaps.has(piece.k)) swaps.set(piece.k, piece.swap);
      } else if (piece.kind === 'orders') {
        const sw = swaps.get(piece.k);
        if (sw) sw.orders = piece.steps;
      } else {
        restOrders.set(piece.k, piece.steps);
      }
    },
    resize(nextVp) {
      vp = nextVp;
      presetSet = null;
      way = null;
      resetCache();
      bonds.clear();
    },
    step(_dt, input, passage) {
      fieldRect = input.field;
      if (input.wall) wallRectRef = input.wall;
      for (const c of passage.cards) liveWallCards.set(c.key, c);
      aheadFn = passage.ahead ?? null;
      if (aheadFn && passage.casts !== curCast) {
        curCast = passage.casts;
        way = null;
        resetCache();
        bonds.clear();
        manualWay = false;
      }
      const allowLocalBake = opts.fed ? manualWay : !aheadFn || passage.made;
      if (!fieldRect || input.over <= 0) {
        prevOver = input.over;
        activeTime = 0;
        activeCat = 0;
        liveWallCards = new Map(passage.cards.map((c) => [c.key, c]));
        liveOrder = EMPTY_ORDER_STATE;
        if (!fieldRect) return null;
        ensurePresets(fieldRect);
        if (aheadFn) {
          if (allowLocalBake) bakeBudget(lensForRect(fieldRect, presetSet!.zoom));
        } else {
          way = null;
          resetCache();
          bonds.clear();
        }
        return null;
      }

      ensurePresets(fieldRect);
      const looks = presetSet!.looks;
      const fLens = lensForRect(fieldRect, presetSet!.zoom);
      const over = input.over;
      let evalRes: EvalFrame;
      let coord: number;
      let bakedOrd: OrderState | null = null;
      let preferGoal = false;

      if (over < 1) {
        activeCat = 0;
        if (!way || (!aheadFn && prevOver <= 0 && over > 0)) {
          if (!input.wall) return null;
          resetCache();
          buildWay(passage.cards, input.wall, passage.lens, input.slide ?? 1, prevOver >= 1);
          manualWay = true;
        } else if (allowLocalBake) {
          bakeBudget(fLens);
        }
        activeTime = ringTimeAtOver(looks[0], over);
        evalRes = evalWay(over, fLens, (fl) => (fl.twin === undefined ? fl.from : (liveWallCards.get(fl.twin) ?? fl.from)));
        coord = over * TIMING_K.over;
        if (!evalRes.items.every((it) => it.layer !== undefined)) {
          bakedOrd = sampleOrderArr(wayOrders, over, TIMING_K.over * CAT_CFG.paper.steps) ?? null;
        }
      } else {
        const pick = Math.max(0, input.pick ?? 0);
        const cat = clamp(Math.floor(pick), 0, 6);
        activeCat = cat;
        activeTime = presetTime(cat, pick);
        for (const sw of [...swaps.values()].sort((a, b) => b.into - a.into)) {
          if (pick >= sw.into) continue;
          const alias = new Map<number, number>();
          for (const fl of sw.flights) {
            if (fl.twin !== undefined && fl.twin !== fl.key) alias.set(fl.key, fl.twin);
          }
          liveOrder = remapOrderState(liveOrder, alias);
        }
        if (allowLocalBake) bakeBudget(fLens);
        for (let i = 1; i <= cat; i++) {
          if (hasTransition(i) && !swaps.has(i)) swaps.set(i, buildSwap(i, fLens));
        }
        evalRes = evalPick(pick, fLens);
        coord = pickCoord(pick);
        if (evalRes.change) {
          bakedOrd = sampleOrderArr(evalRes.change.orders, evalRes.u!, CAT_CFG.change.steps) ?? liveOrder;
          preferGoal = true;
        } else if (looks[cat].keeps) {
          const [a, b] = restRange(cat);
          bakedOrd = sampleOrderArr(restOrders.get(cat), (pick - a) / (b - a), restStepCount(cat)) ?? null;
        }
      }
      prevOver = over;

      const curTr = trackForCoord(coord);
      if (curTr && prevTrack === null && coord > curTr.from + 1e-9) paperFadeStart = coord;
      prevTrack = curTr ?? null;

      let airMap = sampleTrackAir(coord);
      if (paperFadeStart !== null) {
        const u = clamp(Math.abs(coord - paperFadeStart) / CAT_CFG.paper.fade, 0, 1);
        if (u >= 1) {
          paperFadeStart = null;
        } else {
          const k = u * u * (3 - 2 * u);
          airMap = new Map([...airMap].map(([key, a]) => [key, { ...a, bend: a.bend * k, flutter: a.flutter * k }]));
        }
      }

      const bentItems = evalRes.items.map((it) => {
        const air = airMap.get(it.card.key) ?? (it.twin !== undefined ? airMap.get(it.twin) : undefined);
        return air ? { ...it, card: blendCardAir(it.card, air, 0, true)[0] } : it;
      });

      if (!bakedOrd) {
        return { cards: sortCatLive(bentItems, fLens), cut: evalRes.cut, field: fieldRect, lens: fLens };
      }
      const sorted = sortCatItems(bentItems, fLens, bakedOrd, preferGoal);
      liveOrder = sorted.last;
      return { cards: sorted.order.map((idx) => bentItems[idx].card), cut: evalRes.cut, field: fieldRect, lens: fLens };
    },
  };
}
