import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';

export interface LogoCarouselProps {
  className?: string;
}

export const RING_SPEC = {
  n: 24,
  elev: 22,
  f: 17.6503,
  cy: 9.4349,
  gap: 0.176,
  greys: [0, 5, 15, 29, 45, 64, 84, 102, 119, 133, 143, 148] as const,
  radius: 5.17 / 22,
  rInner: 1,
  rOuter: 2,
  cardHeight: 1.36,
  camDist: 5.2,
  stepDeg: 360 / 24,
  carouselPeriod: 1.2,
} as const;

const RING_BACKGROUNDS = {
  dark: '#fff',
  light: '#000',
} as const;

export type LogoRingTheme = keyof typeof RING_BACKGROUNDS;

function sampleGrey(deg: number): number {
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
  const t = (Math.abs(wrapped) - RING_SPEC.stepDeg / 2) / RING_SPEC.stepDeg;
  const lut = RING_SPEC.greys;
  if (t <= 0) return lut[0];
  const idx = Math.floor(t);
  if (idx >= lut.length - 1) return lut[lut.length - 1];
  return lut[idx] + (lut[idx + 1] - lut[idx]) * (t - idx);
}

interface ProjectedCard {
  deg: number;
  quad: Array<{ x: number; y: number }>;
  depth: number;
}

function projectRingCards(angleDeg: number): ProjectedCard[] {
  const elevRad = (RING_SPEC.elev * Math.PI) / 180;
  const cosE = Math.cos(elevRad);
  const sinE = Math.sin(elevRad);

  const project = (r: number, theta: number, yLocal: number) => {
    const x3 = r * Math.sin(theta);
    const y3 = yLocal - RING_SPEC.cardHeight / 2;
    const z3 = r * Math.cos(theta);
    const yRot = y3 * cosE - z3 * sinE;
    const depth = RING_SPEC.camDist - (y3 * sinE + z3 * cosE);
    return {
      x: 11 + (RING_SPEC.f * x3) / depth,
      y: RING_SPEC.cy - (RING_SPEC.f * yRot) / depth,
      depth,
    };
  };

  const cards: ProjectedCard[] = [];
  for (let i = 0; i < RING_SPEC.n; i++) {
    const deg = RING_SPEC.stepDeg / 2 + RING_SPEC.stepDeg * i + angleDeg;
    const rad = (deg * Math.PI) / 180;
    const corners = [
      project(RING_SPEC.rInner, rad, RING_SPEC.cardHeight),
      project(RING_SPEC.rOuter, rad, RING_SPEC.cardHeight),
      project(RING_SPEC.rOuter, rad, 0),
      project(RING_SPEC.rInner, rad, 0),
    ];
    cards.push({
      deg,
      quad: corners.map(({ x, y }) => ({ x, y })),
      depth: project(1.5, rad, RING_SPEC.cardHeight / 2).depth,
    });
  }

  return cards.sort((a, b) => b.depth - a.depth);
}

export function ringAngleAtTime(seconds: number): number {
  return ((RING_SPEC.stepDeg * seconds) / RING_SPEC.carouselPeriod) % 360;
}

export function drawLogoRing(
  ctx: CanvasRenderingContext2D,
  size: number,
  angleDeg: number,
  theme: LogoRingTheme = 'dark'
): void {
  const scale = size / 22;
  const bg = RING_BACKGROUNDS[theme];

  ctx.fillStyle = bg;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(0, 0, size, size, size * RING_SPEC.radius);
  } else {
    const r = size * RING_SPEC.radius;
    ctx.moveTo(r, 0);
    ctx.arcTo(size, 0, size, size, r);
    ctx.arcTo(size, size, 0, size, r);
    ctx.arcTo(0, size, 0, 0, r);
    ctx.arcTo(0, 0, size, 0, r);
    ctx.closePath();
  }
  ctx.fill();

  ctx.lineJoin = 'round';
  ctx.lineWidth = RING_SPEC.gap * scale;
  ctx.strokeStyle = bg;

  for (const card of projectRingCards(angleDeg)) {
    const raw = Math.round(sampleGrey(card.deg));
    const shade = theme === 'dark' ? raw : 255 - raw;
    ctx.beginPath();
    card.quad.forEach(({ x, y }, idx) => {
      if (idx === 0) ctx.moveTo(x * scale, y * scale);
      else ctx.lineTo(x * scale, y * scale);
    });
    ctx.closePath();
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fill();
    ctx.stroke();
  }
}

export function LogoCarousel({ className }: LogoCarouselProps) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawn, setIsDrawn] = useState(false);

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;

    const reducedMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let side = 0;
    let elapsed = 0;
    let lastAngle = -1;
    let ticking = false;

    const paint = (angle: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx || !side) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(canvas.width / side, 0, 0, canvas.width / side, 0, 0);
      drawLogoRing(ctx, side, angle, 'dark');
      lastAngle = angle;
      setIsDrawn(true);
    };

    const resize = () => {
      side = box.offsetWidth;
      if (!side) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = canvas.height = Math.round(side * dpr);
      paint(Math.max(lastAngle, 0));
    };

    const tick = (_time: number, deltaMs: number) => {
      elapsed += Math.min(deltaMs, 100) / 1000;
      const angle = reducedMotionMq.matches ? 0 : ringAngleAtTime(elapsed);
      if (angle !== lastAngle) {
        paint(angle);
      }
    };

    const setTicking = (active: boolean) => {
      if (active === ticking) return;
      ticking = active;
      if (active) gsap.ticker.add(tick);
      else gsap.ticker.remove(tick);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(box);

    const io = new IntersectionObserver((entries) => {
      const latest = entries[entries.length - 1];
      setTicking(Boolean(latest?.isIntersecting));
    });
    io.observe(box);

    resize();

    return () => {
      setTicking(false);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  const classes = ['logo-carousel', isDrawn ? 'is-drawn' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <span ref={boxRef} className={classes} aria-hidden="true">
      <img
        className="logo-carousel__still"
        src="/svg/mark-on-dark.svg"
        alt=""
        width={24}
        height={24}
      />
      <canvas ref={canvasRef} className="logo-carousel__canvas" />
    </span>
  );
}
