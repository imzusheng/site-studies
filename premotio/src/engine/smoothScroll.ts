/**
 * Lenis smooth scrolling controller wired to gsap.ticker and ScrollTrigger.
 * Ported from `SmoothScroll` in `docs/forensics/app-code/dvl-shell.js` (L1736-1806).
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { cubicInOut } from './math';

gsap.registerPlugin(ScrollTrigger);

const TOUCH_INERTIA = {
  tau: 0.4,
  most: 3,
} as const;

interface TouchSample {
  t: number;
  y: number;
}

function measureTouchVelocity(samples: TouchSample[], now: number, windowMs = 100, staleMs = 80): number {
  const last = samples[samples.length - 1];
  if (!last || now - last.t > staleMs) return 0;
  let idx = samples.findIndex((s) => s.t >= last.t - windowMs);
  if (idx < 0) idx = 0;
  while (idx > 0 && samples[idx].t >= last.t) idx--;
  const first = samples[idx];
  return last.t > first.t ? ((first.y - last.y) / (last.t - first.t)) * 1000 : 0;
}

export interface SmoothScrollOptions {
  onScroll?: (lenis: Lenis) => void;
}

export interface ScrollToOptions {
  duration?: number;
  easing?: (t: number) => number;
  immediate?: boolean;
  force?: boolean;
  onComplete?: () => void;
}

export class SmoothScrollManager {
  private lenis: Lenis | null = null;
  private tickerCb: ((time: number) => void) | null = null;
  private unsubScroll: (() => void) | null = null;
  private unsubUserScroll: (() => void) | null = null;
  private reducedMotion = false;
  private locked = false;
  private mediaQuery: MediaQueryList | null = null;
  private onMotionChange: ((e: MediaQueryListEvent) => void) | null = null;
  private userOnScroll?: (lenis: Lenis) => void;

  constructor(options: SmoothScrollOptions = {}) {
    this.userOnScroll = options.onScroll;
    if (typeof window === 'undefined') return;

    this.mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.mediaQuery.matches;
    this.initLenis();

    this.onMotionChange = (e: MediaQueryListEvent) => {
      this.reducedMotion = e.matches;
      this.destroyLenis();
      this.initLenis();
    };
    this.mediaQuery.addEventListener('change', this.onMotionChange);
  }

  private initLenis(): void {
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const samples: TouchSample[] = [];
    let lastMove: TouchEvent | null = null;

    const virtualScroll = ({ event }: { event: WheelEvent | TouchEvent }): boolean => {
      if (!('touches' in event)) return true;
      const te = event as TouchEvent;
      if (te.type === 'touchstart') {
        samples.length = 0;
        lastMove = null;
      } else if (te.type === 'touchmove') {
        lastMove = te;
      }
      const touch = te.touches[0];
      if (touch) {
        samples.push({ t: te.timeStamp, y: touch.clientY });
      }
      while (samples.length && samples[0].t < te.timeStamp - 300) {
        samples.shift();
      }
      if (te.type !== 'touchend') return true;

      const vel = measureTouchVelocity(samples, te.timeStamp);
      const maxDist = TOUCH_INERTIA.most * window.innerHeight;
      const coast = Math.min(maxDist, Math.max(-maxDist, vel * TOUCH_INERTIA.tau));
      if (this.lenis && !this.lenis.isStopped && lastMove?.defaultPrevented && coast) {
        this.lenis.scrollTo(this.lenis.targetScroll + coast, {
          programmatic: false,
          lerp: 1 / (60 * TOUCH_INERTIA.tau),
        });
      }
      return false;
    };

    const lenis = new Lenis({
      autoRaf: false,
      duration: 0.5,
      easing: (t: number) => 1 - (1 - t) ** 3,
      smoothWheel: !this.reducedMotion,
      allowNestedScroll: true,
      ...(isCoarse && !this.reducedMotion
        ? {
            syncTouch: true,
            virtualScroll,
          }
        : {}),
    });

    this.lenis = lenis;
    this.unsubScroll = lenis.on('scroll', () => {
      ScrollTrigger.update();
    });

    if (this.userOnScroll) {
      const cb = this.userOnScroll;
      this.unsubUserScroll = lenis.on('scroll', () => cb(lenis));
    }

    this.tickerCb = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(this.tickerCb, false, true);

    if (this.locked) {
      lenis.stop();
    }
  }

  private destroyLenis(): void {
    if (this.tickerCb) {
      gsap.ticker.remove(this.tickerCb);
      this.tickerCb = null;
    }
    this.unsubScroll?.();
    this.unsubScroll = null;
    this.unsubUserScroll?.();
    this.unsubUserScroll = null;
    this.lenis?.destroy();
    this.lenis = null;
  }

  lock(): void {
    this.locked = true;
    this.lenis?.stop();
  }

  unlock(): void {
    this.locked = false;
    this.lenis?.start();
  }

  isLocked(): boolean {
    return this.locked || Boolean(this.lenis?.isStopped);
  }

  getLenis(): Lenis | null {
    return this.lenis;
  }

  getScroll(): number {
    return this.lenis ? this.lenis.animatedScroll : window.scrollY;
  }

  getLimit(): number {
    if (this.lenis) return this.lenis.limit;
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }

  resize(): void {
    this.lenis?.resize();
  }

  /** Smooth programmatic scroll matching premotio's distance-scaled cubicInOut timing (`Mt`). */
  scrollTo(targetY: number, opts: ScrollToOptions = {}): void {
    if (!this.lenis) {
      window.scrollTo({ top: targetY, behavior: opts.immediate ? 'instant' : 'smooth' });
      opts.onComplete?.();
      return;
    }

    const distanceInVh = Math.abs(targetY - window.scrollY) / Math.max(1, window.innerHeight);
    const defaultDuration = Math.min(2.4, 0.8 + 0.05 * distanceInVh);

    this.lenis.scrollTo(targetY, {
      duration: opts.duration ?? defaultDuration,
      easing: opts.easing ?? cubicInOut,
      immediate: opts.immediate ?? this.reducedMotion,
      force: opts.force ?? false,
      onComplete: opts.onComplete ? () => opts.onComplete?.() : undefined,
    });
  }

  /** Instant jump without animation (`Nt`). */
  scrollToImmediate(targetY: number): void {
    if (!this.lenis) {
      window.scrollTo({ top: targetY, behavior: 'instant' });
      return;
    }
    const wasStopped = this.lenis.isStopped;
    this.lenis.stop();
    this.lenis.resize();
    this.lenis.scrollTo(targetY, { immediate: true, force: true });
    if (!wasStopped) {
      this.lenis.start();
    }
  }

  destroy(): void {
    if (this.mediaQuery && this.onMotionChange) {
      this.mediaQuery.removeEventListener('change', this.onMotionChange);
      this.mediaQuery = null;
      this.onMotionChange = null;
    }
    this.destroyLenis();
  }
}

export function createSmoothScroll(options?: SmoothScrollOptions): SmoothScrollManager {
  return new SmoothScrollManager(options);
}
