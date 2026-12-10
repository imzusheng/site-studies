import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clamp } from '../../engine/math';

export interface AppRulerProps {
  position: number;
  span?: number;
  active?: boolean;
  className?: string;
}

export interface RulerTick {
  y: number;
  length: number;
  swell: number;
}

export type RgbTuple = [number, number, number];

export const RULER_CONFIG = {
  pitch: 11,
  rest: 10,
  full: 20,
  least: 88,
  ramp: 55,
  stays: 1,
  grows: 0.3,
} as const;

export function computeTickLayout(height: number, pitch: number): { count: number; first: number } {
  if (height < 1 || pitch <= 0) return { count: 0, first: 0 };
  const count = Math.floor((height - 1) / pitch) + 1;
  return {
    count,
    first: (height - 1 - (count - 1) * pitch) / 2,
  };
}

export function computeThumbLength(
  height: number,
  view: number,
  limit: number,
  least: number
): number {
  return limit <= 0 ? height : Math.min(height, Math.max(least, (height * view) / (view + limit)));
}

export function computeThumbMiddle(ratio: number, height: number, length: number): number {
  return length / 2 + clamp(ratio, 0, 1) * (height - length);
}

export function computeScrubRatio(
  y: number,
  height: number,
  length: number,
  grabOffset = 0
): number {
  const track = height - length;
  return track > 0 ? clamp((y - grabOffset - length / 2) / track, 0, 1) : 0;
}

export function computeSwell(delta: number, length: number, ramp: number): number {
  const dist = Math.abs(delta) - length / 2;
  if (dist <= 0) return 1;
  if (dist >= ramp) return 0;
  return 0.5 + 0.5 * Math.cos((Math.PI * dist) / ramp);
}

export function readCssHexRgb(varName: string): RgbTuple {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(varName)
    .trim()
    .replace('#', '');
  const hex = raw.length === 3 ? [...raw].map((ch) => ch + ch).join('') : raw;
  return [
    parseInt(hex.slice(0, 2), 16) || 0,
    parseInt(hex.slice(2, 4), 16) || 0,
    parseInt(hex.slice(4, 6), 16) || 0,
  ];
}

export function drawRulerCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  ticks: RulerTick[],
  align: 'left' | 'right',
  colors: [RgbTuple, RgbTuple]
): void {
  const dpr = window.devicePixelRatio || 1;
  const pixelW = Math.max(1, Math.round(width * dpr));
  const pixelH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const [restColor, activeColor] = colors;
  for (const { y, length, swell } of ticks) {
    if (length <= 0) continue;
    const r = Math.round(restColor[0] + (activeColor[0] - restColor[0]) * swell);
    const g = Math.round(restColor[1] + (activeColor[1] - restColor[1]) * swell);
    const b = Math.round(restColor[2] + (activeColor[2] - restColor[2]) * swell);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(align === 'left' ? 0 : width - length, y, length, 1);
  }
}

export function AppRuler({ position, span, active = true, className }: AppRulerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const colorsRef = useRef<[RgbTuple, RgbTuple] | null>(null);
  const [dims, setDims] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setDims((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const { width, height } = dims;
    if (!canvas || !width || !height) return;

    const remScale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    const pitch = RULER_CONFIG.pitch * remScale;
    const { count, first } = computeTickLayout(height, pitch);
    if (!count) return;

    const thumbLen =
      span !== undefined && span > 0
        ? span <= 1
          ? Math.max(RULER_CONFIG.least * remScale, height * span)
          : span
        : RULER_CONFIG.least * remScale;

    let middle: number | null = null;
    if (active && Number.isFinite(position) && position >= 0) {
      middle =
        position <= 1
          ? computeThumbMiddle(position, height, Math.min(height, thumbLen))
          : position;
    }

    const dpr = window.devicePixelRatio || 1;
    const ramp = RULER_CONFIG.ramp * remScale;
    const ticks: RulerTick[] = Array.from({ length: count }, (_, idx) => {
      const y = Math.round((first + idx * pitch) * dpr) / dpr;
      const swell = middle === null ? 0 : computeSwell(y + 0.5 - middle, thumbLen, ramp);
      const tickPx = RULER_CONFIG.rest + (RULER_CONFIG.full - RULER_CONFIG.rest) * swell;
      return {
        y,
        length: (width * tickPx) / RULER_CONFIG.full,
        swell,
      };
    });

    colorsRef.current ??= [readCssHexRgb('--tick'), readCssHexRgb('--fg-muted')];
    drawRulerCanvas(canvas, width, height, ticks, 'left', colorsRef.current);
  }, [active, dims, position, span]);

  const classes = ['app-ruler', className ?? ''].filter(Boolean).join(' ');

  return (
    <div ref={rootRef} className={classes} aria-hidden="true">
      <canvas ref={canvasRef} className="app-ruler__canvas" />
    </div>
  );
}
