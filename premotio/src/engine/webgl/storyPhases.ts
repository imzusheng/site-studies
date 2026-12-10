import type {
  AgentsAnchorRects,
  CardPose,
  DistortionLook,
  ExportJellyState,
  LensState,
  PhonePose,
  Quat,
  Rect,
  Vec2,
  Vec3,
  Vec4,
  ViewportSize,
} from '../../types/story';
import {
  CARD_ASPECT,
  CUSTOM_TEX_INDEX,
  DEFAULT_LENS,
  FOCAL,
  H_AGENTS_START,
  H_CUSTOM_START,
  H_DEVICES_START,
  H_DISTORT_START,
  H_EXPORT_START,
  H_SHORTCUT_START,
  TIMING_K,
  angleDiff,
  clamp,
  lerp,
  makeCard,
  qAxisAngle,
  qMul,
  qNlerp,
  qRot,
  quintic,
  remap,
  smoothstep,
  stepDampedSpringForce,
  type Spring1D,
} from './geometryMath';

// ============================================================================
// Phase 4: Shortcut (hn, vn, bn)
// ============================================================================

const SHORTCUT_CFG = {
  card: [250, 250 / CARD_ASPECT] as Vec2,
  step: [18, -4] as Vec2,
  turn: 2.5,
  sets: [0, 0.34] as Vec2,
  takes: 0.22,
  dip: 0.18,
  jelly: { size: 0.06, turn: 3, bend: 0.25, swings: 40, dies: 12, settles: 0.25 },
  still: 0.81,
};

function shortcutCardWidth(vp: ViewportSize): number {
  if (vp.width > 1024) return SHORTCUT_CFG.card[0] * Math.max(0.75, vp.width / 1440);
  return vp.width > 640 || vp.width > vp.height ? 225 : 150;
}

function shortcutSlots(vp: ViewportSize) {
  const w = shortcutCardWidth(vp);
  const scale = w / SHORTCUT_CFG.card[0];
  const h = (w * SHORTCUT_CFG.card[1]) / SHORTCUT_CFG.card[0];
  return Array.from({ length: 9 }, (_, i) => ({
    x: vp.width / 2 + (i - 4) * SHORTCUT_CFG.step[0] * scale,
    y: vp.height / 2 + (i - 4) * SHORTCUT_CFG.step[1] * scale,
    width: w,
    height: h,
    turn: -10 + SHORTCUT_CFG.turn * i,
  }));
}

export function computeShortcutProgress(heights: number): number {
  return clamp((heights - H_SHORTCUT_START) / TIMING_K.shortcut, 0, 1);
}

export function computeShortcutCards(
  cards: CardPose[],
  lens: LensState,
  vp: ViewportSize,
  progress: number,
): CardPose[] {
  const cfg = SHORTCUT_CFG;
  const slots = shortcutSlots(vp);
  const targetShape: Vec2 = [cfg.card[0] / cfg.card[1], 1];
  const offset = 9 - Math.min(9, cards.length);
  return cards.slice(-9).map((card, idx) => {
    const slotIdx = offset + idx;
    const slot = slots[slotIdx];
    const cl = card.lens ?? lens;
    const dz = Math.max(1, FOCAL - card.at[2]);
    const mag = (cl.zoom * FOCAL) / dz;
    const sx = vp.width / 2 + cl.shift[0] + mag * card.at[0];
    const sy = vp.height / 2 + cl.shift[1] - mag * card.at[1];
    const curTurn = (-2 * Math.atan2(card.q[2], card.q[3]) * 180) / Math.PI;
    const start = lerp(cfg.sets[0], cfg.sets[1], slotIdx / 8);
    const u = quintic((progress - start) / cfg.takes);
    const after = progress - start - cfg.takes;
    const j = cfg.jelly;
    const osc =
      after <= 0 ? 0 : Math.exp(-j.dies * after) * Math.sin(j.swings * after) * (1 - smoothstep(0, j.settles, after));
    const px = lerp(sx, slot.x, u);
    const py = lerp(sy, slot.y, u) + cfg.dip * vp.height * Math.sin(Math.PI * u);
    const size = lerp(card.size * mag, slot.height, u) * (1 + j.size * osc);
    const turn = lerp(curTurn, slot.turn, u) + Math.sign(slot.turn - curTurn || 1) * j.turn * osc;
    const [sw, sh] = card.shape ?? targetShape;
    return {
      ...card,
      at: [px - vp.width / 2, vp.height / 2 - py, 0],
      q: qAxisAngle([0, 0, (-turn * Math.PI) / 180]),
      size,
      shape: [lerp(sw, targetShape[0], u), lerp(sh, targetShape[1], u)],
      bend: lerp(card.bend, 0, u) + j.bend * osc,
      flutter: lerp(card.flutter, 0, u),
      shows: lerp(card.shows ?? 1, 1, u),
      haze: lerp(card.haze, 0, u),
      clip: 0,
      lens: DEFAULT_LENS,
    };
  });
}

// ============================================================================
// Phases 5 & 7: Customization + Agents / MCP (or, sr, jr, Nr, Fr, Br)
// ============================================================================

const STEP_RATIO = 1.5 / TIMING_K.step; // ar = 3

const CUSTOM_CFG = {
  panel: 755 / 698,
  shot: [680.4 / 755, 2880 / 1536] as Vec2,
  corners: { panel: 20 / 755, shot: 12 / 680.4 },
  stage: [1037 / 2880, 152 / 1536, 726 / 2880, 1026 / 1536] as Vec4,
  track: [632 / 2880, 1400 / 1536, 1536 / 2880, 104 / 1536] as Vec4,
  rises: [0, 0.3] as Vec2,
  sets: [-2 + SHORTCUT_CFG.sets[0] * STEP_RATIO, -2 + SHORTCUT_CFG.sets[1] * STEP_RATIO] as Vec2,
  takes: SHORTCUT_CFG.takes * STEP_RATIO,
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
  ] as Vec2[],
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
      { types: [0.3, 0.36], sends: [0.36, 0.4], replies: [0.48, 0.5], changes: [0.5, 0.55] as Vec2 },
      { types: [0.52, 0.58], sends: [0.59, 0.62], replies: [0.62, 0.64], changes: [0.64, 0.7] as Vec2 },
      { types: [0.68, 0.74], sends: [0.75, 0.78], replies: [0.78, 0.8], changes: [0.8, 0.86] as Vec2 },
      { types: [0.85, 0.9], sends: [0.91, 0.94], replies: [0.94, 0.96], changes: [0.96, 0.99] as Vec2 },
    ],
    ring: { count: 16, radius: 0.36, card: 0.17, tilt: [50, -28] as Vec2, pace: 3 },
    carousel: { count: 10, radius: 0.32, card: 0.22, tilt: 8, lift: 0.05, pace: 1.2 },
    whip: 1.8,
  },
};

const AGENTS_EDITOR_CFG = {
  aspect: 1440 / 900,
  stage: [458.125 / 1440, 76 / 900, 483.75 / 1440, 645 / 900] as Vec4,
  sound: [473.125 / 1440, 76 / 900, 453.75 / 1440, 605 / 900] as Vec4,
  corner: 8 / 868,
};

const agentStep = (u: number) => 4 + (TIMING_K.wall + TIMING_K.distort + u * TIMING_K.agents) / TIMING_K.step; // cr
const BACK_WIPES = ['cream', 'purple', 'red'] as const;
const EDITOR_KEY_BASE = 9e7;
const WALL5_KEY_BASE = 8e7;
const POSTER_SHAPE: Vec2 = [CARD_ASPECT, 1];
const STAGE_ASPECT = (CUSTOM_CFG.stage[2] * CUSTOM_CFG.shot[1]) / CUSTOM_CFG.stage[3];

const jellyPulse = (after: number) => {
  const j = SHORTCUT_CFG.jelly;
  return after > 0 ? Math.exp(-j.dies * after) * Math.sin(j.swings * after) * (1 - smoothstep(0, j.settles, after)) : 0;
};
const wrapSigned = (v: number, span: number) => v - span * Math.round(v / span);
const rectCenter = (r: Rect): Vec2 => [r.left + r.width / 2, r.top + r.height / 2];
const rectFromCenter = ([cx, cy]: Vec2, w: number, h: number): Rect => ({
  left: cx - w / 2,
  top: cy - h / 2,
  width: w,
  height: h,
});
const shotRectInPanel = (panel: Rect, aspect = CUSTOM_CFG.shot[1]): Rect => {
  const w = CUSTOM_CFG.shot[0] * panel.width;
  return rectFromCenter(rectCenter(panel), w, w / aspect);
};
const subRect = (r: Rect, [x, y, w, h]: Vec4): Rect => ({
  left: r.left + x * r.width,
  top: r.top + y * r.height,
  width: w * r.width,
  height: h * r.height,
});
const lerpRect = (a: Rect, b: Rect, t: number): Rect => ({
  left: lerp(a.left, b.left, t),
  top: lerp(a.top, b.top, t),
  width: lerp(a.width, b.width, t),
  height: lerp(a.height, b.height, t),
});
const remapAgent = (step: number, range: Vec2) => remap(step, [agentStep(range[0]), agentStep(range[1])]);

function activeShotMeta(step: number, agents: AgentsAnchorRects | null) {
  return agents && step >= agentStep(CUSTOM_CFG.agents.moves)
    ? { aspect: AGENTS_EDITOR_CFG.aspect, stage: AGENTS_EDITOR_CFG.stage, key: 90000010, texture: 'editor-2', corner: AGENTS_EDITOR_CFG.corner }
    : { aspect: CUSTOM_CFG.shot[1], stage: CUSTOM_CFG.stage, key: 90000001, texture: 'shot', corner: CUSTOM_CFG.corners.shot };
}

function computeAgentsLateLayout(
  step: number,
  agents: AgentsAnchorRects,
  base: { shot: Rect; frame: Rect },
) {
  const ag = CUSTOM_CFG.agents;
  const open = quintic(remapAgent(step, ag.opens));
  const { shot, frame } = base;
  const pic = lerpRect(shot, agents.picture, open);
  const expand = (pad: number): Rect => {
    const dl = shot.left - frame.left - pad;
    const dt = shot.top - frame.top - pad;
    const dr = frame.left + frame.width - pad - (shot.left + shot.width);
    const db = frame.top + frame.height - pad - (shot.top + shot.height);
    return {
      left: pic.left - dl * (1 - open),
      top: pic.top - dt * (1 - open),
      width: pic.width + (dl + dr) * (1 - open),
      height: pic.height + (dt + db) * (1 - open),
    };
  };
  const layers: Array<{ key: number; texture: string; shows: number }> = [
    { key: 90000010, texture: 'editor-2', shows: 1 },
  ];
  for (let i = 0; i < ag.turns.length; i++) {
    const ch0 = ag.turns[i].changes[0];
    if (step < agentStep(ch0)) break;
    layers.push({
      key: 90000011 + i,
      texture: `editor-${3 + i}`,
      shows: quintic(remapAgent(step, [ch0, ch0 + ag.fades])),
    });
  }
  const soundTurn = ag.turns[3].changes;
  const soundT = quintic(remapAgent(step, [soundTurn[0] + ag.fades, soundTurn[1]]));
  const stageRel: Vec4 = [0, 1, 2, 3].map((i) => lerp(AGENTS_EDITOR_CFG.stage[i], AGENTS_EDITOR_CFG.sound[i], soundT)) as Vec4;
  let lastOpaque = 0;
  for (let i = layers.length - 1; i >= 0; i--) {
    if (layers[i].shows >= 1) {
      lastOpaque = i;
      break;
    }
  }
  return {
    picture: pic,
    stage: subRect(pic, stageRel),
    panel: expand(0),
    cut: expand(0),
    rounded: lerp(CUSTOM_CFG.corners.panel * frame.width, AGENTS_EDITOR_CFG.corner * pic.width, open),
    covered: open >= 1,
    layers: layers.slice(lastOpaque),
    corner: AGENTS_EDITOR_CFG.corner,
  };
}

function buildEditorTransform(
  vp: ViewportSize,
  panel: Rect,
  comes: number,
  step: number,
  agents: AgentsAnchorRects | null,
) {
  const cfg = CUSTOM_CFG;
  const down = (1 - quintic(remap(comes, cfg.rises))) * (vp.height - panel.top + 24);
  const pic = activeShotMeta(step, agents);
  const shot = shotRectInPanel(panel, pic.aspect);
  const stage = subRect(shot, pic.stage);
  const fillScale = (cfg.fill * panel.height) / stage.height;
  const [sx, sy] = rectCenter(stage);
  const [px, py] = rectCenter(panel);
  const fitBack = fillScale > 1 ? Math.min(1, Math.max(0, (panel.height / shot.height - 1) / (fillScale - 1))) : 0;
  const backT = quintic(remap(step, cfg.back)) * (1 - quintic(remap(step, cfg.rests)));
  const near = quintic(remap(step, cfg.zooms)) * (1 - (1 - fitBack) * quintic(remap(step, cfg.back))) * (1 - quintic(remap(step, cfg.rests)));
  const backDy = py - (lerp(sy, py, fitBack) + (rectCenter(shot)[1] - sy) * lerp(1, fillScale, fitBack));
  const fullScale = Math.max(vp.width / stage.width, vp.height / stage.height);
  const undeepRange: Vec2 = [agentStep(cfg.agents.undeep[0]), agentStep(cfg.agents.undeep[1])];
  const deepScale = fullScale ** (quintic(remap(step, cfg.deep)) * (1 - quintic(remap(step, undeepRange))));
  const pivX = fullScale === 1 ? sx : (vp.width / 2 - sx * fullScale) / (1 - fullScale);
  const pivY = fullScale === 1 ? sy : (vp.height / 2 - sy * fullScale) / (1 - fullScale);
  const deepPt = ([x, y]: Vec2): Vec2 => [pivX + (x - pivX) * deepScale, pivY + (y - pivY) * deepScale];
  const growT = agents ? quintic(remapAgent(step, cfg.agents.grow)) : 0;
  const [shx, shy] = rectCenter(shot);
  const [ax, ay] = agents ? rectCenter(agents.shot) : [shx, shy];
  const growScale = lerp(1, agents ? agents.shot.width / shot.width : 1, growT);
  const [gx, gy] = [lerp(shx, ax, growT), lerp(shy, ay, growT)];
  const totalScale = lerp(1, fillScale, near) * deepScale * growScale;
  const [dx, dy] = deepPt([lerp(sx, px, near), lerp(sy, py, near) + backDy * backT + down]);
  const [ox, oy] = [gx + (dx - shx) * growScale, gy + (dy - shy) * growScale];
  const to = ([x, y]: Vec2): Vec2 => [ox + (x - sx) * totalScale, oy + (y - sy) * totalScale];
  const from = ([x, y]: Vec2): Vec2 => [sx + (x - ox) / totalScale, sy + (y - oy) / totalScale];
  const mapRect = (r: Rect) => rectFromCenter(to(rectCenter(r)), r.width * totalScale, r.height * totalScale);

  const late =
    agents && step >= agentStep(cfg.agents.opens[0])
      ? computeAgentsLateLayout(step, agents, {
          shot: lerpRect(shot, agents.shot, growT),
          frame: lerpRect(agents.panel, agents.frame, growT),
        })
      : null;

  if (late) {
    const scale = late.stage.height / stage.height;
    const [lx, ly] = rectCenter(late.stage);
    const lTo = ([x, y]: Vec2): Vec2 => [lx + (x - sx) * scale, ly + (y - sy) * scale];
    return {
      down,
      near,
      scale,
      to: lTo,
      from: ([x, y]: Vec2): Vec2 => [sx + (x - lx) / scale, sy + (y - ly) / scale],
      map: (r: Rect) => rectFromCenter(lTo(rectCenter(r)), r.width * scale, r.height * scale),
      panelled: () => late.panel,
      late,
      pic,
      shot,
      stage,
    };
  }
  return {
    down,
    near,
    scale: totalScale,
    to,
    from,
    map: mapRect,
    panelled: (r: Rect) => {
      const c = deepPt(rectCenter(r));
      const base = rectFromCenter(c, r.width * deepScale, r.height * deepScale);
      if (!agents || growT <= 0) return base;
      return lerpRect(base, agents.frame, growT);
    },
    late: null,
    pic,
    shot,
    stage,
  };
}

export function computeCustomizationProgress(heights: number): { comes: number; step: number } {
  return {
    comes: clamp((heights - H_CUSTOM_START) / TIMING_K.custom, 0, 1),
    step: (heights - H_CUSTOM_START - TIMING_K.custom) / TIMING_K.step,
  };
}

export function lerpPanelRect(
  panel: Rect,
  later: Rect,
  step: number,
  agents: AgentsAnchorRects | null,
): Rect {
  if (agents && step >= agentStep(CUSTOM_CFG.agents.moves)) return agents.panel;
  const t = quintic(remap(step, CUSTOM_CFG.rests));
  return lerpRect(panel, later, t);
}

function computeEditorBoxes(
  vp: ViewportSize,
  panel: Rect,
  comes: number,
  step: number,
  agents: AgentsAnchorRects | null,
) {
  const tr = buildEditorTransform(vp, panel, comes, step, agents);
  const late = tr.late;
  return {
    panel: tr.panelled({ ...panel, top: panel.top + tr.down }),
    shot: late ? late.picture : tr.map(tr.shot),
    stage: late ? late.stage : tr.map(tr.stage),
    layers: late?.layers ?? [{ key: tr.pic.key, texture: tr.pic.texture, shows: 1 }],
    corner: late ? late.corner : tr.pic.corner,
    covered: late?.covered ?? false,
    cut: late?.cut ?? null,
    rounded: late?.rounded ?? 0,
  };
}

export function computeCustomizationClip(
  vp: ViewportSize,
  panel: Rect,
  comes: number,
  step: number,
  agents: AgentsAnchorRects | null,
): { cut: Rect; field: Rect; round: number } {
  const boxes = computeEditorBoxes(vp, panel, comes, step, agents);
  const cut = boxes.cut ?? boxes.panel;
  const left = Math.max(boxes.stage.left, cut.left);
  const top = Math.max(boxes.stage.top, cut.top);
  const field: Rect = {
    left,
    top,
    width: Math.max(0, Math.min(boxes.stage.left + boxes.stage.width, cut.left + cut.width) - left),
    height: Math.max(0, Math.min(boxes.stage.top + boxes.stage.height, cut.top + cut.height) - top),
  };
  return {
    cut,
    field,
    round: boxes.cut ? boxes.rounded : CUSTOM_CFG.corners.panel * boxes.panel.width,
  };
}

function laneProgress(step: number): number {
  const { moves, hold } = CUSTOM_CFG.lane;
  const r = remap(step, [CUSTOM_CFG.lays[1], 3]) * moves;
  const i = Math.min(Math.floor(r), moves - 1);
  return i + quintic((r - i) / (1 - hold));
}

function stackBounds(
  cards: Array<{ x: number; y: number; turn: number; size: number }>,
  shape: Vec2,
): Rect {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const c of cards) {
    const hw = (c.size * shape[0]) / 2;
    const hh = (c.size * shape[1]) / 2;
    const cos = Math.cos(c.turn);
    const sin = Math.sin(c.turn);
    for (const [dx, dy] of [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ]) {
      xs.push(c.x + dx * cos + dy * sin);
      ys.push(c.y - dx * sin + dy * cos);
    }
  }
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { left: minX, top: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

function fillWall5Grid(existing: Map<string, number>, cols: number, rows: number) {
  const hc = (cols - 1) / 2;
  const hr = (rows - 1) / 2;
  const key = (c: number, r: number) => `${c} ${r}`;
  const map = new Map(existing);
  const counts = Array.from({ length: 9 }, (_, p) => [...existing.values()].filter((v) => v === p).length);
  const coords: Vec2[] = [];
  for (let c = -hc; c <= hc; c++) for (let r = -hr; r <= hr; r++) coords.push([c, r]);
  coords.sort((a, b) => Math.max(Math.abs(a[0]), Math.abs(a[1])) - Math.max(Math.abs(b[0]), Math.abs(b[1])) || a[1] - b[1] || a[0] - b[0]);
  const added: Array<{ col: number; row: number; picture: number }> = [];
  for (const [c, r] of coords) {
    if (map.has(key(c, r))) continue;
    const banned = new Set<number>();
    for (const dc of [-1, 0, 1]) {
      for (const dr of [-1, 0, 1]) {
        const nr = ((r + dr + hr + rows) % rows) - hr;
        const p = map.get(key(c + dc, nr));
        if (p !== undefined) banned.add(p);
      }
    }
    let pick = -1;
    for (let p = 0; p < 9; p++) {
      if (!banned.has(p) && (pick < 0 || counts[p] < counts[pick])) pick = p;
    }
    if (pick < 0) pick = (c + r + 36) % 9;
    map.set(key(c, r), pick);
    counts[pick]++;
    added.push({ col: c, row: r, picture: pick });
  }
  return added;
}

export function computeCustomizationCards(
  cards: CardPose[],
  vp: ViewportSize,
  panel: Rect,
  comes: number,
  step: number,
  agents: AgentsAnchorRects | null,
): CardPose[] {
  const cfg = CUSTOM_CFG;
  const count = cards.length;
  const lastIdx = count - 1;
  const tr = buildEditorTransform(vp, panel, comes, step, agents);
  const boxes = computeEditorBoxes(vp, panel, comes, step, agents);
  const stage = tr.stage;
  const [stx, sty] = rectCenter(stage);
  const idQ: Quat = [0, 0, 0, 1];
  const sampleCard = cards[0];

  const place = (
    center: Vec2,
    size: number,
    q: Quat,
    base: CardPose,
    picture: number,
    clip: number,
    shape: Vec2 = POSTER_SHAPE,
    corner = 0,
  ): CardPose => ({
    ...base,
    picture,
    at: [center[0] - vp.width / 2, vp.height / 2 - center[1], 0],
    q,
    size,
    shape,
    corner,
    bend: 0,
    flutter: 0,
    tube: null,
    drum: undefined,
    felt: undefined,
    shows: 1,
    haze: 0,
    clip,
    lens: DEFAULT_LENS,
  });

  const uiRect = (id: number, r: Rect, tex: number, clip: number, corner = 0): CardPose => ({
    ...place(rectCenter(r), r.height, idQ, sampleCard, tex, clip, [r.width / r.height, 1], corner),
    key: EDITOR_KEY_BASE + id,
  });

  const bgCards: CardPose[] = [
    uiRect(0, boxes.panel, CUSTOM_TEX_INDEX['panel-dark'], 0, cfg.corners.panel),
    ...boxes.layers.map((l) => ({
      ...uiRect(l.key - EDITOR_KEY_BASE, boxes.shot, CUSTOM_TEX_INDEX[l.texture], 1, boxes.corner),
      shows: l.shows,
    })),
    uiRect(2, boxes.stage, CUSTOM_TEX_INDEX.black, 2),
  ];

  const dropStart = (idx: number) => lerp(cfg.sets[0], cfg.sets[1], idx / Math.max(1, lastIdx));
  const dropEnd0 = dropStart(0) + cfg.takes;
  const lit = quintic(remap(remap(step, [dropStart(0), dropEnd0]), cfg.zone.lights));
  const fadeOut = quintic(remap(step, [dropEnd0, dropEnd0 + cfg.zone.goes]));
  if (fadeOut < 1) {
    bgCards.push({ ...uiRect(3, boxes.stage, CUSTOM_TEX_INDEX.drop, 2), shows: 1 - fadeOut });
    if (lit > 0) {
      bgCards.push({ ...uiRect(7, boxes.stage, CUSTOM_TEX_INDEX['drop-lit'], 2), shows: lit * (1 - fadeOut) });
    }
  }

  let coverIdx = -1;
  const addWipe = (id: number, range: Vec2, tex: number) => {
    const t = quintic(remap(step, range));
    if (t >= 1) coverIdx = bgCards.length;
    if (t > 0) {
      bgCards.push(uiRect(id, { ...boxes.stage, top: boxes.stage.top + (1 - t) * boxes.stage.height }, tex, 2));
    }
  };
  for (let i = 0; i < cfg.backs.length; i++) {
    addWipe(4 + i, cfg.backs[i], CUSTOM_TEX_INDEX[BACK_WIPES[i]]);
  }
  addWipe(8, cfg.unfills, CUSTOM_TEX_INDEX.black);

  const cornerInset = 0.5 * cfg.corners.panel * boxes.panel.width;
  const coversScreen = (r: Rect, pad: number) =>
    r.left + pad <= 0.5 &&
    r.top + pad <= 0.5 &&
    r.left + r.width - pad >= vp.width - 0.5 &&
    r.top + r.height - pad >= vp.height - 0.5;
  const occluded = (c: CardPose, idx: number) =>
    (idx < coverIdx && c.key >= 90000002 && c.key <= 90000008) ||
    ((c.key <= 90000001 || (c.key >= 90000010 && c.key <= 90000014)) &&
      coversScreen(boxes.stage, 0) &&
      coversScreen(boxes.panel, cornerInset) &&
      coverIdx >= 0) ||
    (c.key === EDITOR_KEY_BASE && boxes.covered);
  const prunedBg = bgCards.filter((c, i) => !occluded(c, i));

  // Poster cards inside the editor
  const halfW = vp.width / 2;
  const halfH = vp.height / 2;
  const stackMeta = cards.map((c) => ({
    x: halfW + c.at[0],
    y: halfH - c.at[1],
    turn: 2 * Math.atan2(c.q[2], c.q[3]),
    size: c.size,
  }));
  const bounds = stackBounds(stackMeta, POSTER_SHAPE);
  const stackScale = cfg.stack.fit * Math.min(stage.width / bounds.width, stage.height / bounds.height);
  const [bcx, bcy] = rectCenter(bounds);
  const layT = quintic(remap(step, cfg.lays));
  const laneH = cfg.lane.card * stage.height;
  const laneW = laneH * POSTER_SHAPE[0];
  const lanePitch = laneW + cfg.lane.gap * stage.width;
  const laneCursor = lastIdx + laneProgress(step);
  const pushDist = stage.width + lanePitch + laneW / 2;
  const pushT = quintic(remap(step, cfg.push));
  const isLaneKept = (idx: number) => Math.abs(wrapSigned(idx - lastIdx - laneProgress(3), count)) <= 1;
  const rosetteIdxs = cards.map((_, i) => i).filter((i) => !isLaneKept(i));
  const rosetteSpin = ((cfg.spin * Math.PI) / 180) * quintic(remap(step, cfg.spins));
  const rosetteJelly = jellyPulse((step - cfg.push[1]) / STEP_RATIO);

  const poseBeforeWall = (idx: number) => {
    if (step > cfg.push[0] && rosetteIdxs.includes(idx)) {
      const k = rosetteIdxs.indexOf(idx);
      const ang = (2 * Math.PI * k) / rosetteIdxs.length + rosetteSpin;
      const rad = cfg.rosette.out * stage.height;
      const j = SHORTCUT_CFG.jelly;
      return {
        at: [stx + rad * Math.sin(ang) + (1 - pushT) * pushDist, sty - rad * Math.cos(ang)] as Vec2,
        size: cfg.rosette.card * stage.height * (1 + j.size * rosetteJelly),
        turn: -ang + ((j.turn * Math.PI) / 180) * rosetteJelly,
        clip: 2,
        bend: j.bend * rosetteJelly,
      };
    }
    const sm = stackMeta[idx];
    const inStage: Vec2 = [stx + (sm.x - bcx) * stackScale, sty + (sm.y - bcy) * stackScale];
    const d0 = dropStart(idx);
    const dropT = quintic((step - d0) / cfg.takes);
    if (dropT < 1) {
      const pt = tr.from([
        lerp(sm.x, inStage[0], dropT),
        lerp(sm.y, inStage[1], dropT) + SHORTCUT_CFG.dip * vp.height * Math.sin(Math.PI * dropT),
      ]);
      return {
        at: pt,
        size: lerp(sm.size, sm.size * stackScale, dropT) / tr.scale,
        turn: sm.turn,
        clip: 0,
        bend: 0,
      };
    }
    const j = SHORTCUT_CFG.jelly;
    const osc = jellyPulse((step - d0 - cfg.takes) / STEP_RATIO);
    const lanePt: Vec2 = [stx + wrapSigned(idx - laneCursor, count) * lanePitch - pushT * pushDist, sty];
    return {
      at: [lerp(inStage[0], lanePt[0], layT), lerp(inStage[1], lanePt[1], layT)] as Vec2,
      size: lerp(sm.size * stackScale * (1 + j.size * osc), laneH, layT),
      turn: (sm.turn + ((j.turn * Math.PI) / 180) * osc) * (1 - layT),
      clip: 2,
      bend: j.bend * osc * (1 - layT),
    };
  };

  // 5x5 Wall expansion
  const wCfg = cfg.wall;
  const wallUnit =
    (stage.height * Math.max(vp.width, STAGE_ASPECT * vp.height)) /
    Math.max(vp.width / (stage.width / stage.height), vp.height);
  const wCardW = wCfg.card * wallUnit;
  const wCardH = wCardW / POSTER_SHAPE[0];
  const pitchX = wCardW + wCfg.gap * wallUnit;
  const pitchY = wCardH + wCfg.gap * wallUnit;
  const wallScroll = (s: number) => {
    const dt = s - cfg.walls[0];
    return dt > 0 ? wCfg.speed * dt * quintic(dt / wCfg.gathers) : 0;
  };
  const curScroll = wallScroll(step);
  const wallCellPos = (col: number, row: number, sc = curScroll): Vec2 => {
    const dir = col & 1 ? 1 : -1;
    return [stx + col * pitchX, sty + wrapSigned((row + dir * sc) * pitchY, wCfg.rows * pitchY)];
  };
  const wallT = quintic(remap(step, cfg.walls));
  const spinAtWall = ((cfg.spin * Math.PI) / 180) * quintic(remap(cfg.walls[0], cfg.spins));

  let wall5: {
    deck: Map<number, Vec2>;
    more: Array<{ col: number; row: number; picture: number }>;
  } | null = null;

  if (step > cfg.walls[0]) {
    const deck = new Map<number, Vec2>();
    for (const idx of cards.map((_, i) => i).filter(isLaneKept)) {
      deck.set(idx, [-1, Math.round(wrapSigned(idx - lastIdx - laneProgress(3), count))]);
    }
    const rx = (wCfg.card + wCfg.gap) * STAGE_ASPECT;
    const ry = (wCfg.card / POSTER_SHAPE[0] + wCfg.gap) * STAGE_ASPECT;
    const cands = rosetteIdxs
      .flatMap((idx, k) => {
        const ang = (2 * Math.PI * k) / rosetteIdxs.length + spinAtWall;
        const [px, py] = [cfg.rosette.out * Math.sin(ang), -cfg.rosette.out * Math.cos(ang)];
        return [0, 1].flatMap((col) =>
          [-1, 0, 1].map((row) => ({
            i: idx,
            col,
            row,
            d: Math.round(Math.hypot(px - col * rx, py - row * ry) * 1e6),
          })),
        );
      })
      .sort((a, b) => a.d - b.d || a.i - b.i || a.col - b.col || a.row - b.row);
    for (const c of cands) {
      if (!deck.has(c.i) && ![...deck.values()].some(([cc, rr]) => cc === c.col && rr === c.row)) {
        deck.set(c.i, [c.col, c.row]);
      }
    }
    wall5 = {
      deck,
      more: fillWall5Grid(
        new Map([...deck].map(([i, [c, r]]) => [`${c} ${r}`, cards[i].picture])),
        wCfg.columns,
        wCfg.rows,
      ),
    };
  }

  // Phase 7: Agents (MCP) live stage presets (Ring 07 -> Carousel -> Whip)
  if (wall5 && agents && step >= agentStep(cfg.agents.turns[0].changes[0])) {
    const ag = cfg.agents;
    const sh = stage.height;
    const agP = (step - agentStep(0)) / (agentStep(1) - agentStep(0));
    const [t0, t1, t2] = [0, 1, 2].map((i) => quintic(remapAgent(step, ag.turns[i].changes)));
    const scroll0 = wallScroll(agentStep(ag.turns[0].changes[0]));
    const flatPose = (at: Vec2) => ({ at, z: 0, size: wCardH, q: idQ });
    const allCards = [
      ...cards.map((c, idx) => {
        const [col, row] = wall5!.deck.get(idx)!;
        return { card: c, picture: c.picture, key: c.key, from: flatPose(wallCellPos(col, row, scroll0)) };
      }),
      ...wall5.more.map((m) => ({
        card: sampleCard,
        picture: m.picture,
        key: WALL5_KEY_BASE + (m.col + 50) * 100 + (m.row + 50),
        from: flatPose(wallCellPos(m.col, m.row, scroll0)),
      })),
    ];

    const distKey = (x: (typeof allCards)[number]) => Math.round((Math.hypot(x.from.at[0] - stx, x.from.at[1] - sty) / sh) * 1e6);
    const angKey = (x: (typeof allCards)[number]) => Math.atan2(x.from.at[0] - stx, sty - x.from.at[1]);
    const ringSet = [...allCards]
      .sort((a, b) => distKey(a) - distKey(b) || a.key - b.key)
      .slice(0, ag.ring.count)
      .sort((a, b) => angKey(a) - angKey(b) || a.key - b.key);
    const carSet = ringSet.slice(0, ag.carousel.count);
    const extraCard = { card: sampleCard, picture: 4, key: 80009999, from: flatPose([stx, sty]) };
    const whipSet = [...allCards.filter((x) => !carSet.includes(x)), extraCard];
    const DEG = Math.PI / 180;

    const ringTiltQ = (rc: typeof ag.ring, yaw: number, w: number) =>
      qMul(qMul(qAxisAngle([0, 0, rc.tilt[1] * DEG * w]), qAxisAngle([rc.tilt[0] * DEG * w, 0, 0])), qAxisAngle([0, yaw * w, 0]));
    const ringAng = (idx: number, total: number, rc: typeof ag.ring, p = agP) =>
      (2 * Math.PI * idx) / total + 2 * Math.PI * rc.pace * p;
    const ringYaw = (idx: number, total: number, rc: typeof ag.ring, refP: number) =>
      ringAng(idx, total, rc) - 2 * Math.PI * Math.round(ringAng(idx, total, rc, refP) / (2 * Math.PI));

    const evalRing = (idx: number, total: number, rc: typeof ag.ring) => {
      const a = ringAng(idx, total, rc);
      const tilt = qMul(qAxisAngle([0, 0, rc.tilt[1] * DEG]), qAxisAngle([rc.tilt[0] * DEG, 0, 0]));
      const rad = rc.radius * sh;
      const p = qRot(tilt, [rad * Math.sin(a), 0, rad * Math.cos(a)]);
      return { at: [stx + p[0], sty - p[1]] as Vec2, z: p[2], size: rc.card * sh, q: qMul(tilt, qAxisAngle([0, a, 0])) };
    };
    const evalCar = (idx: number, total: number, cc: typeof ag.carousel) => {
      const a = (2 * Math.PI * idx) / total + 2 * Math.PI * cc.pace * agP;
      const rx = cc.radius * sh * Math.sin(a);
      const rz = cc.radius * sh * Math.cos(a);
      const ry = -rz * Math.sin(cc.tilt * DEG) + (idx % 2 ? 1 : -1) * cc.lift * sh;
      return { at: [stx + rx, sty - ry] as Vec2, z: rz, size: cc.card * sh, q: idQ };
    };
    const lerpPose = (a: { at: Vec2; z: number; size: number; q: Quat }, b: typeof a, t: number) => ({
      at: [lerp(a.at[0], b.at[0], t), lerp(a.at[1], b.at[1], t)] as Vec2,
      z: lerp(a.z, b.z, t),
      size: lerp(a.size, b.size, t),
      q: qNlerp(a.q, b.q, t),
    });
    const flingOut = (p: { at: Vec2; z: number; size: number; q: Quat }) => {
      const dx = p.at[0] - stx;
      const dy = p.at[1] - sty;
      const d = Math.hypot(dx, dy) || 1;
      return { ...p, at: [p.at[0] + (dx / d) * 1.1 * sh, p.at[1] + (dy / d) * 1.1 * sh] as Vec2 };
    };
    const shiftX = (p: { at: Vec2; z: number; size: number; q: Quat }, dx: number) => ({
      ...p,
      at: [p.at[0] + dx, p.at[1]] as Vec2,
    });

    const whipSpan = ag.whip * stage.width;
    const inWhip = step >= agentStep(ag.turns[2].changes[0]);
    const ref0 = ag.turns[0].changes[0];
    const ref1 = ag.turns[1].changes[0];

    const stageCards = [...allCards, ...(inWhip ? [extraCard] : [])]
      .map((item, n) => {
        const ri = ringSet.indexOf(item);
        const ci = carSet.indexOf(item);
        let p =
          ri >= 0
            ? {
                ...lerpPose(item.from, evalRing(ri, ringSet.length, ag.ring), t0),
                q: ringTiltQ(ag.ring, ringYaw(ri, ringSet.length, ag.ring, ref0), t0),
              }
            : lerpPose(item.from, flingOut(item.from), t0);
        if (t1 > 0) {
          p =
            ci >= 0
              ? {
                  ...lerpPose(p, evalCar(ci, carSet.length, ag.carousel), t1),
                  q: ringTiltQ(ag.ring, ringYaw(ri, ringSet.length, ag.ring, ref1), 1 - t1),
                }
              : ri >= 0
                ? lerpPose(p, flingOut(evalRing(ri, ringSet.length, ag.ring)), t1)
                : p;
        }
        if (inWhip) {
          p = ci >= 0 ? shiftX(p, -whipSpan * t2) : shiftX(evalRing(whipSet.indexOf(item), whipSet.length, ag.ring), whipSpan * (1 - t2));
        }
        return { o: item, p, n };
      })
      .sort((a, b) => a.p.z - b.p.z || a.n - b.n)
      .map(({ o, p }) => {
        const placed = place(tr.to(p.at), p.size * tr.scale, p.q, o.card, o.picture, 2);
        return { ...placed, key: o.key, at: [placed.at[0], placed.at[1], p.z * tr.scale] as Vec3 };
      });
    return [...prunedBg, ...stageCards];
  }

  const fgCards: CardPose[] = [];
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const p = poseBeforeWall(i);
    if (!wall5) {
      fgCards.push({
        ...place(tr.to(p.at), p.size * tr.scale, qAxisAngle([0, 0, p.turn]), card, card.picture, p.clip),
        bend: p.bend,
      });
      continue;
    }
    const [col, row] = wall5.deck.get(i)!;
    const wp = wallCellPos(col, row);
    const pt = tr.to([lerp(p.at[0], wp[0], wallT), lerp(p.at[1], wp[1], wallT)]);
    const rk = rosetteIdxs.indexOf(i);
    const baseTurn = step > cfg.push[0] && rk >= 0 ? -((2 * Math.PI * rk) / rosetteIdxs.length + spinAtWall) : 0;
    const turn = lerp(p.turn, baseTurn + angleDiff(baseTurn, 0), wallT);
    fgCards.push(place(pt, lerp(p.size, wCardH, wallT) * tr.scale, qAxisAngle([0, 0, turn]), card, card.picture, 2));
  }
  if (wall5) {
    for (const m of wall5.more) {
      fgCards.push({
        ...place(tr.to(wallCellPos(m.col, m.row)), wCardH * tr.scale, idQ, sampleCard, m.picture, 2),
        key: WALL5_KEY_BASE + (m.col + 50) * 100 + (m.row + 50),
      });
    }
  }
  return [...prunedBg, ...fgCards];
}

// ============================================================================
// Phase 6: Distortion (hv, bv, xv)
// ============================================================================

export const DISTORT_CFG = {
  looks: {
    bend: { reach: 45, smear: 18, split: 12 },
    prism: { reach: 55, smear: 30, split: 40 },
    flare: { reach: 42, smear: 44, split: 32 },
    tunnel: { reach: 45, smear: 10, split: 6 },
  },
  modes: [
    { mode: 'bend' as const, keys: [[0, 0], [0.3, 190], [0.45, 137]] as Vec2[] },
    { mode: 'prism' as const, keys: [[0.45, 163], [0.54, 219], [0.62, 159]] as Vec2[] },
    { mode: 'flare' as const, keys: [[0.62, 203], [0.71, 260], [0.8, 187]] as Vec2[] },
    { mode: 'tunnel' as const, keys: [[0.8, 88], [0.9, 120], [1, 87]] as Vec2[] },
  ],
  blends: 0.08,
  calms: [0, 0.07] as Vec2,
  dark: [0.08, 0.3] as Vec2,
  lightens: [0, 0.05] as Vec2,
};

const BEND_BOOST = 1.2;

function evalKeyframes(keys: Vec2[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [a, b] = [keys[i - 1], keys[i]];
    if (t <= b[0]) return lerp(a[1], b[1], quintic((t - a[0]) / (b[0] - a[0])));
  }
  return keys[keys.length - 1][1];
}

export function computeDistortionProgress(heights: number): number {
  return clamp((heights - H_DISTORT_START) / TIMING_K.distort, 0, 1);
}

export function computeAgentsProgress(heights: number): number {
  return clamp((heights - H_AGENTS_START) / TIMING_K.agents, 0, 1);
}

export function evaluateDistortionLook(progress: number): DistortionLook {
  const cfg = DISTORT_CFG;
  const look: DistortionLook = {
    bend: [0, 0, 0],
    prism: [0, 0, 0],
    flare: [0, 0, 0],
    tunnel: [0, 0, 0],
  };
  const weights = cfg.modes.map((m, i) => {
    const prevStart = i === 0 ? -Infinity : m.keys[0][0];
    const next = cfg.modes[i + 1];
    const nextStart = next ? next.keys[0][0] : Infinity;
    const enter = i === 0 ? 1 : quintic((progress - prevStart + cfg.blends / 2) / cfg.blends);
    const exit = next ? quintic((progress - nextStart + cfg.blends / 2) / cfg.blends) : 0;
    return enter * (1 - exit);
  });
  for (let i = 0; i < cfg.modes.length; i++) {
    const m = cfg.modes[i];
    const w = weights[i];
    const amt = evalKeyframes(m.keys, progress);
    const { reach, smear, split } = cfg.looks[m.mode];
    const strength = m.mode === 'bend' || m.mode === 'tunnel' ? (amt / 100) * BEND_BOOST : amt / 100;
    const rays = ((smear + split) / 1080) * (m.mode === 'prism' ? amt / 100 : Math.min(1, amt / 100));
    look[m.mode] = [strength * w, reach / 100, rays * w];
  }
  return look;
}

export function calmDistortionLook(look: DistortionLook, agentsProgress: number): DistortionLook {
  const [c0, c1] = DISTORT_CFG.calms;
  const keep = 1 - quintic((agentsProgress - c0) / (c1 - c0));
  return {
    bend: [look.bend[0] * keep, look.bend[1], look.bend[2] * keep],
    prism: [look.prism[0] * keep, look.prism[1], look.prism[2] * keep],
    flare: [look.flare[0] * keep, look.flare[1], look.flare[2] * keep],
    tunnel: [look.tunnel[0] * keep, look.tunnel[1], look.tunnel[2] * keep],
  };
}

// ============================================================================
// Phase 8: Devices (Hr, Xr, Zr, $r)
// ============================================================================

const DEV_SCALE = 3 / TIMING_K.devices;

export const DEVICES_CFG = {
  clear: [0, 0.08 * DEV_SCALE] as Vec2,
  warp: { cut: 0.24 * DEV_SCALE, lead: 0.16 * DEV_SCALE, tail: 0.24 * DEV_SCALE, k: 22, zoom: 1.3 },
  shot: [0.24 * DEV_SCALE, 0.9333 * DEV_SCALE] as Vec2,
  frames: 360,
  words: [0.47 * DEV_SCALE, 0.57 * DEV_SCALE] as Vec2,
  sheet: [0.6 * DEV_SCALE, 0.78 * DEV_SCALE] as Vec2,
  phone: 1.466,
  fov: 2 * Math.atan((18 / 70) * (9 / 16)),
  alive: {
    from: [0.52 * DEV_SCALE, 0.6 * DEV_SCALE] as Vec2,
    rise: 0.015,
    period: 5,
    sway: 0.8,
    turn: 8,
    tilt: 5,
    follow: 10,
  },
  aspect: 16 / 9,
  apart: 0.55,
};

const DEG_RAD = Math.PI / 180;
const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;
const easeOutSine = (t: number) => Math.sin((t * Math.PI) / 2);
const easeInCubic = (t: number) => t ** 3;
const easeInOutCubicLocal = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const tweenVal = (v: number, a: number, b: number, y0: number, y1: number, ease: (t: number) => number) =>
  lerp(y0, y1, ease(clamp((v - a) / (b - a), 0, 1)));

export function computeDevicesProgress(heights: number): number {
  return clamp((heights - H_DEVICES_START) / TIMING_K.devices, 0, 1);
}

export function evaluateDevicesWarp(progress: number): { k: number; z: number } {
  const w = DEVICES_CFG.warp;
  if (progress < w.cut - w.lead || progress >= w.cut + w.tail) return { k: 0, z: 1 };
  if (progress < w.cut) {
    const u = (progress - (w.cut - w.lead)) / w.lead;
    return { k: w.k * u ** 4, z: 1 + w.zoom * u ** 2.6 };
  }
  const u = (progress - w.cut) / w.tail;
  return { k: w.k * (1 - u) ** 4.2, z: 1 + 0.1 * (1 - u) ** 3 };
}

export function evaluateDevicesIdle(
  progress: number,
  timeSec: number,
  cursor: { x: number; y: number },
): { y: number; turn: number; tilt: number } {
  const al = DEVICES_CFG.alive;
  const w = smoothstep(al.from[0], al.from[1], progress);
  if (w === 0) return { y: 0, turn: 0, tilt: 0 };
  const ang = (2 * Math.PI * timeSec) / al.period;
  return {
    y: w * al.rise * Math.sin(ang),
    turn: w * al.turn * DEG_RAD * clamp(cursor.x, -1, 1),
    tilt: w * DEG_RAD * (al.sway * Math.sin(ang - 0.6) - al.tilt * clamp(cursor.y, -1, 1)),
  };
}

export interface DevicesRenderState {
  distance: number;
  phones: [PhonePose, PhonePose, PhonePose];
  sheet: number;
}

export function evaluateDevicesState(
  progress: number,
  vp: ViewportSize,
  phoneRect: Rect,
): DevicesRenderState {
  const cfg = DEVICES_CFG;
  const frame = 1 + (cfg.frames - 1) * remap(progress, cfg.shot);
  const targetDist = (cfg.phone * vp.height) / (2 * Math.tan(cfg.fov / 2) * phoneRect.height);
  const pxToWorld = (2 * targetDist * Math.tan(cfg.fov / 2)) / vp.height;
  const cx = (phoneRect.left + phoneRect.width / 2 - vp.width / 2) * pxToWorld;
  const cy = -(phoneRect.top + phoneRect.height / 2 - vp.height / 2) * pxToWorld;
  const settle = easeInOutCubicLocal(clamp((frame - 76) / 94, 0, 1));
  const distance = frame < 76 ? tweenVal(frame, 1, 76, 8.8, 8.2, (x) => x) : lerp(8.2, targetDist, settle);
  const centerPhone: PhonePose = {
    x: cx * settle,
    y: cy * settle,
    z: 0,
    turn: tweenVal(frame, 1, 158, -520 * DEG_RAD, 0, easeOutQuart),
    tilt: tweenVal(frame, 1, 158, 10 * DEG_RAD, 0, easeOutQuart),
    lean: 0,
  };
  const spreadScale = clamp(vp.width / vp.height / cfg.aspect, cfg.apart, 1);
  const sidePhone = (x0: number, leanDeg: number, turnDeg: number, x1: number): PhonePose => {
    const peel = easeInCubic(clamp((frame - 72) / 78, 0, 1));
    return {
      x: lerp(x0 * spreadScale, x1, peel),
      y: 0,
      z: -lerp(0.35, 1.2, peel),
      turn: tweenVal(frame, 1, 240, (turnDeg - 470) * DEG_RAD, turnDeg * DEG_RAD, easeOutSine),
      tilt: tweenVal(frame, 1, 240, 8 * DEG_RAD, 4 * DEG_RAD, easeOutSine),
      lean: leanDeg * DEG_RAD,
    };
  };
  return {
    distance,
    phones: [centerPhone, sidePhone(-1.28, -5, 120, -4.6), sidePhone(1.28, 6, 300, 4.6)],
    sheet: easeInOutCubicLocal(remap(progress, cfg.sheet)),
  };
}

// ============================================================================
// Phase 9: Export (ti, si, ci, ui, di, hi, nb)
// ============================================================================

const EXPORT_OUT_START = 1 + TIMING_K.last / TIMING_K.export;

export const EXPORT_CFG = {
  leave: [0, 0.1] as Vec2,
  enter: [0.1, 0.2] as Vec2,
  formats: { square: [0.355, 0.535] as Vec2, wide: [0.685, 0.865] as Vec2 },
  out: [EXPORT_OUT_START, EXPORT_OUT_START + 0.18] as Vec2,
  shrink: 0.2,
  shapes: [
    [305.94 / 544, 1],
    [439.79 / 544, 439.79 / 544],
    [535.4 / 544, 301.16 / 544],
  ] as Vec2[],
  round: 20 / 544,
  ring: { count: 22, radius: 0.35, fill: 0.96, tip: 26, roll: -8, pace: 1 },
  shape: [CARD_ASPECT, 1] as Vec2,
};

const EXPORT_KEY_BASE = 7e7;
const smooth01 = (t: number) => t * t * (3 - 2 * t);

export function computeExportProgress(heights: number): number {
  return Math.max(0, (heights - H_EXPORT_START) / TIMING_K.export);
}

export function exportPhoneLeaveTurn(expProgress: number): number {
  return (Math.PI / 2) * remap(expProgress, EXPORT_CFG.leave) ** 2;
}

function exportFrameEnterTurn(expProgress: number): number {
  return -(Math.PI / 2) * (1 - remap(expProgress, EXPORT_CFG.enter)) ** 2;
}

export function exportFormatTarget(expProgress: number): number {
  return smooth01(remap(expProgress, EXPORT_CFG.formats.square)) + smooth01(remap(expProgress, EXPORT_CFG.formats.wide));
}

export function exportOutTarget(expProgress: number): number {
  return smooth01(remap(expProgress, EXPORT_CFG.out));
}

function exportFrameRect(f: number, room: Rect): Rect {
  const idx = Math.max(0, Math.min(1, Math.floor(f)));
  const a = EXPORT_CFG.shapes[idx];
  const b = EXPORT_CFG.shapes[idx + 1];
  const frac = f - idx;
  const w = (a[0] + (b[0] - a[0]) * frac) * room.height;
  const h = (a[1] + (b[1] - a[1]) * frac) * room.height;
  return { left: room.left + (room.width - w) / 2, top: room.top + (room.height - h) / 2, width: w, height: h };
}

export function computeExportScene(
  expProgress: number,
  room: Rect,
  vp: ViewportSize,
  jelly: ExportJellyState = { f: exportFormatTarget(expProgress), out: exportOutTarget(expProgress) },
): { cards: CardPose[]; cut: Rect } | null {
  if (expProgress < EXPORT_CFG.enter[0]) return null;
  const ringCfg = EXPORT_CFG.ring;
  const frameRect = exportFrameRect(jelly.f, room);
  const out = exportOutTarget(expProgress);
  const frameAlpha = 1 - out;
  const shrinkScale = 1 - EXPORT_CFG.shrink * jelly.out;
  const roomH = room.height * shrinkScale;
  const enterTurn = exportFrameEnterTurn(expProgress);
  const enterQ = qAxisAngle([0, enterTurn, 0]);
  const frameCenter: Vec3 = [
    frameRect.left + frameRect.width / 2 - vp.width / 2,
    vp.height / 2 - (frameRect.top + frameRect.height / 2),
    0,
  ];
  const ringRadius = ringCfg.radius * roomH;
  const cardW = (ringCfg.fill * 2 * Math.PI * ringRadius) / ringCfg.count;
  const cardH = cardW / EXPORT_CFG.shape[0];
  const explodeDist = Math.hypot(vp.width, vp.height);
  const tiltQ = qMul(qAxisAngle([0, 0, ringCfg.roll * DEG_RAD]), qAxisAngle([ringCfg.tip * DEG_RAD, 0, 0]));

  const ringCards = Array.from({ length: ringCfg.count }, (_, idx) => {
    const ang = (2 * Math.PI * idx) / ringCfg.count + 2 * Math.PI * ringCfg.pace * expProgress;
    const localP = qRot(enterQ, qRot(tiltQ, [ringRadius * Math.sin(ang), 0, ringRadius * Math.cos(ang)]));
    const at: Vec3 = [
      room.left + room.width / 2 - vp.width / 2 + localP[0],
      vp.height / 2 - (room.top + room.height / 2) + localP[1],
      localP[2],
    ];
    const q = qMul(enterQ, qMul(tiltQ, qAxisAngle([0, ang, 0])));
    const base: CardPose = {
      ...makeCard(EXPORT_KEY_BASE + 1 + idx, idx % 9, at, q, cardH),
      lens: DEFAULT_LENS,
      shape: EXPORT_CFG.shape,
      bend: -cardW / ringRadius,
    };
    if (out <= 0) return { ...base, clip: 2 };
    const d = Math.hypot(localP[0], localP[1]) || 1;
    const targetX = at[0] + (localP[0] / d) * explodeDist;
    const targetY = at[1] + (localP[1] / d) * explodeDist;
    return { ...base, at: [lerp(at[0], targetX, out), lerp(at[1], targetY, out), at[2]] as Vec3 };
  })
    .filter((c) => {
      const mag = FOCAL / (FOCAL - c.at[2]);
      return Math.abs(c.at[0] * mag) < vp.width / 2 + c.size * mag && Math.abs(c.at[1] * mag) < vp.height / 2 + c.size * mag;
    })
    .sort((a, b) => a.at[2] - b.at[2] || a.key - b.key);

  const fw = frameRect.width * shrinkScale;
  const fh = frameRect.height * shrinkScale;
  const projW = fw * Math.abs(Math.cos(enterTurn));
  const fcx = frameRect.left + frameRect.width / 2;
  const fcy = frameRect.top + frameRect.height / 2;
  const cut: Rect = { left: fcx - projW / 2, top: fcy - fh / 2, width: projW, height: fh };

  if (frameAlpha < 0.002) {
    return { cards: ringCards, cut: { ...cut, width: 0, height: 0 } };
  }
  const backdrop: CardPose = {
    ...makeCard(EXPORT_KEY_BASE, CUSTOM_TEX_INDEX.black, frameCenter, enterQ, fh),
    lens: DEFAULT_LENS,
    shape: [fw / fh, 1],
    corner: (EXPORT_CFG.round * roomH) / fw,
    shows: frameAlpha,
  };
  return { cards: [backdrop, ...ringCards], cut };
}

// 240Hz Export spring jelly physics ($y, eb, tb, nb)
const JELLY_OMEGA = (2 * Math.PI) / 0.6;
const JELLY_ZETA = 0.3;
const JELLY_DT = 1 / 240;

export interface ExportJellySpring {
  f: Spring1D;
  out: Spring1D;
}

export function initExportJelly(f: number, out: number): ExportJellySpring {
  return { f: { x: f, v: 0 }, out: { x: out, v: 0 } };
}

export function stepExportJelly(
  state: ExportJellySpring,
  target: ExportJellyState,
  dt: number,
): ExportJellySpring {
  const k2 = JELLY_OMEGA * JELLY_OMEGA;
  let { f, out } = state;
  for (let rem = dt; rem > 1e-9; rem -= JELLY_DT) {
    const h = Math.min(JELLY_DT, rem);
    f = stepDampedSpringForce(f, k2 * target.f, h, JELLY_OMEGA, JELLY_ZETA);
    out = stepDampedSpringForce(out, k2 * target.out, h, JELLY_OMEGA, JELLY_ZETA);
  }
  return { f, out };
}
