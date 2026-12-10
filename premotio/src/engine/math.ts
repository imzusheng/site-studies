/**
 * Core mathematical & spring physics primitives for premotio.com recreation.
 * Ported directly from DQQoFbHY.js, ce-story-timeline.js, and au-part1-engine.js.
 */

export interface SpringState {
  x: number;
  v: number;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Standard cubic Hermite smoothstep on [0..1]. */
export function hermite(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Quintic smootherstep on [0..1]: t^3 * (t * (6t - 15) + 10). */
export function quintic(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * c * (c * (6 * c - 15) + 10);
}

/** Cubic ease-in-out on [0..1]. */
export function cubicInOut(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2;
}

/** Clamped linear range progress [0..1] across [start, end]. */
export function rangeProgress(x: number, range: readonly [number, number]): number {
  const [start, end] = range;
  if (end === start) return x >= end ? 1 : 0;
  return clamp((x - start) / (end - start), 0, 1);
}

/**
 * Exact critically damped spring integrator (DQQoFbHY.js `e`).
 */
export function stepCriticalSpring(
  s: SpringState,
  target: number,
  dt: number,
  omega: number
): SpringState {
  const a = s.x - target;
  const o = s.v + omega * a;
  const e = Math.exp(-omega * dt);
  return {
    x: target + (a + o * dt) * e,
    v: (s.v - omega * o * dt) * e,
  };
}

/** Exact settle check for critically damped spring (DQQoFbHY.js `t`). */
export function isSpringSettled(s: SpringState, target: number): boolean {
  return Math.abs(s.x - target) < 1e-5 && Math.abs(s.v) < 1e-4;
}

/**
 * Semi-implicit damped harmonic oscillator step (au-part1-engine.js `Up` / `nb`).
 */
export function stepDampedSpring(
  s: SpringState,
  target: number,
  dt: number,
  omega: number,
  zeta: number
): SpringState {
  const force = omega * omega * target;
  const nextV = (s.v + (force - omega * omega * s.x) * dt) / (1 + 2 * zeta * omega * dt);
  return {
    x: s.x + nextV * dt,
    v: clamp(nextV, -1e5, 1e5),
  };
}

/**
 * Damped-oscillation easing curve with quintic tail settle (DQQoFbHY.js `n` / `rn`).
 * Used by SplitText heading reveals (`springEase(0.5)`), PriceRoll odometer (`springEase(0.5)`),
 * and AppConsent dialog morphs (`0.6`, `0.7`, `0.85`).
 */
export function springEase(zeta = 0.42, settle = 0.85): (t: number) => number {
  const d = Math.log(100) / settle;
  const w = (d / zeta) * Math.sqrt(Math.max(1e-9, 1 - zeta * zeta));
  return (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const osc = Math.exp(-d * t) * (Math.cos(w * t) + (d / w) * Math.sin(w * t));
    const tail = Math.max(0, (t - settle) / (1 - settle));
    return 1 - osc * (1 - tail * tail * tail * (tail * (6 * tail - 15) + 10));
  };
}

/**
 * Smooth tanh soft-clamp for scroll lag limiting (index.vue `N` with knee=0.08, most=0.16).
 */
export function softClamp(diff: number, knee: number, most: number): number {
  const r = Math.abs(diff);
  if (r <= knee || most <= knee) return diff;
  return Math.sign(diff) * (knee + (most - knee) * Math.tanh((r - knee) / (most - knee)));
}

/**
 * Smooth upper-bound cap with quadratic knee (au-part1-engine.js `sm`).
 */
export function softCap(value: number, limit: number, margin: number): number {
  if (margin <= 0) return Math.min(value, limit);
  if (value <= limit - margin) return value;
  if (value >= limit + margin) return limit;
  return limit - (limit + margin - value) ** 2 / (4 * margin);
}
