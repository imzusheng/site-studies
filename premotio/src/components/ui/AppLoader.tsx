import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { clamp } from '../../engine/math';
import { drawLogoRing } from './LogoCarousel';

export interface AppLoaderProps {
  readyProgress: number;
  onRevealHero: () => void;
  onRevealNav: () => void;
  onComplete: () => void;
}

const LOADER_CFG = {
  shares: { page: 0.35, scene: 0.15, ready: 0.5 },
  page: { by: 1.2, most: 0.9 },
  count: { least: 1.2, k: 6, slowest: 0.5 },
  longest: 8,
  latest: 20,
  hold: 0.2,
  digits: {
    duration: 0.45,
    ease: 'power3.out',
    stagger: 0.025,
    away: 135,
    stretch: 1.3,
  },
  side: 64,
  cardPeriod: 0.1,
  flight: {
    at: 0.15,
    duration: 0.9,
    ease: 'power3.inOut',
  },
  heroAt: 0.6,
  navAt: 0.8,
  stillDuration: 0.3,
} as const;

const SPIN_DEG_PER_SEC = 15 / LOADER_CFG.cardPeriod; // 150 deg/s

function weightedProgress(state: { page: number; scene: number; ready: number }): number {
  return (
    LOADER_CFG.shares.page * state.page +
    LOADER_CFG.shares.scene * state.scene +
    LOADER_CFG.shares.ready * state.ready
  );
}

function targetProgress(
  elapsedSec: number,
  state: { page: number; scene: number; ready: number }
): number {
  if (elapsedSec > LOADER_CFG.latest) return 1;
  if (elapsedSec > LOADER_CFG.longest) {
    return weightedProgress({ page: 1, scene: state.scene, ready: 1 });
  }
  return weightedProgress(state);
}

function softPageRamp(elapsedSec: number): number {
  return Math.min(LOADER_CFG.page.most, 1 - Math.exp(-Math.max(0, elapsedSec) / LOADER_CFG.page.by));
}

function stepDisplayProgress(current: number, target: number, dt: number): number {
  const diff = target - current;
  if (diff <= 0) return current;
  const { least, k, slowest } = LOADER_CFG.count;
  const speed = Math.min(1 / least, Math.max(slowest, k * diff));
  return Math.min(target, current + speed * dt);
}

/** Cubic Hermite angular deceleration snapping cleanly to a multiple of 15 degrees (`Sc`). */
function makeFlightAngleCurve(
  startDeg: number,
  velDegPerSec: number,
  durationSec: number
): (u: number) => number {
  const m0 = velDegPerSec * durationSec;
  const endDeg = Math.ceil((startDeg + m0 / 3) / 15) * 15;
  return (u: number) => {
    const t = clamp(u, 0, 1);
    return startDeg + m0 * (t - 2 * t * t + t * t * t) + (endDeg - startDeg) * (3 * t * t - 2 * t * t * t);
  };
}

export function AppLoader({
  readyProgress,
  onRevealHero,
  onRevealNav,
  onComplete,
}: AppLoaderProps) {
  const [done, setDone] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const countRef = useRef<HTMLDivElement>(null);

  const readyRef = useRef(readyProgress);
  readyRef.current = readyProgress;

  const callbacksRef = useRef({ onRevealHero, onRevealNav, onComplete });
  callbacksRef.current = { onRevealHero, onRevealNav, onComplete };

  useEffect(() => {
    const root = rootRef.current;
    const mark = markRef.current;
    const canvas = canvasRef.current;
    const count = countRef.current;
    if (!root || !mark || !canvas || !count) return;

    const html = document.documentElement;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = canvas.getContext('2d');

    html.classList.add('is-loading');

    let fontsReady = !document.fonts;
    document.fonts?.ready.then(() => {
      fontsReady = true;
    });

    const mountTime = performance.now();
    let shown = 0;
    let shownText = '0';
    let angle = 0;
    let markWidth = mark.getBoundingClientRect().width || LOADER_CFG.side;
    let finishing = false;
    let flying = false;
    let disposed = false;

    const anims: gsap.core.Animation[] = [];

    const drawMark = (size: number) => {
      if (!ctx || !size) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const px = Math.round(size * dpr);
      if (canvas.width !== px) {
        canvas.width = canvas.height = px;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, px, px);
      ctx.setTransform(px / size, 0, 0, px / size, 0, 0);
      drawLogoRing(ctx, size, angle, 'light');
      mark.classList.add('is-drawn');
    };

    const setDigits = (text: string) => {
      if (text === shownText) return;
      shownText = text;
      while (count.children.length < text.length) {
        count.append(document.createElement('span'));
      }
      while (count.children.length > text.length) {
        count.lastElementChild?.remove();
      }
      Array.from(count.children).forEach((child, idx) => {
        child.className = 'app-loader__digit';
        child.textContent = text[idx];
      });
      root.setAttribute('aria-valuenow', text);
    };

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      gsap.ticker.remove(tick);
      ro.disconnect();
      for (const a of anims) a.kill();
      html.classList.remove('is-loading', 'is-landing');
    };

    const finishAll = () => {
      cleanup();
      setDone(true);
      callbacksRef.current.onComplete();
    };

    const startFlight = () => {
      const startRect = mark.getBoundingClientRect();
      const findTargetRect = () => {
        const candidates = Array.from(document.querySelectorAll<HTMLElement>('.app-nav__logo .logo-mark'));
        const visible = candidates.map((el) => el.getBoundingClientRect()).find((r) => r.width > 0);
        return visible ?? startRect;
      };

      const angleCurve = makeFlightAngleCurve(angle, SPIN_DEG_PER_SEC, LOADER_CFG.flight.duration);
      const easeFn = gsap.parseEase(LOADER_CFG.flight.ease);
      const state = { u: 0 };

      const updateFlight = () => {
        const targetRect = findTargetRect();
        const s = easeFn(state.u);
        const curSize = startRect.width + (targetRect.width - startRect.width) * s;
        angle = angleCurve(state.u);
        const dx = (targetRect.left - startRect.left) * s;
        const dy = (targetRect.top - startRect.top) * s;
        mark.style.transform = `translate(${dx}px, ${dy}px)`;
        mark.style.width = mark.style.height = `${curSize}px`;
        drawMark(curSize);
      };

      flying = true;
      updateFlight();
      anims.push(
        gsap.to(state, {
          u: 1,
          duration: LOADER_CFG.flight.duration,
          ease: 'none',
          onUpdate: updateFlight,
          onComplete: finishAll,
        })
      );
    };

    const beginLanding = () => {
      html.classList.replace('is-loading', 'is-landing');
      if (reducedMotion) {
        callbacksRef.current.onRevealHero();
        callbacksRef.current.onRevealNav();
        root.classList.add('is-fading');
        anims.push(gsap.delayedCall(LOADER_CFG.stillDuration, finishAll));
        return;
      }

      root.classList.add('is-flying');
      startFlight();
      anims.push(
        gsap.delayedCall(LOADER_CFG.heroAt, () => callbacksRef.current.onRevealHero()),
        gsap.delayedCall(LOADER_CFG.navAt, () => callbacksRef.current.onRevealNav())
      );
    };

    const launchCompletion = () => {
      finishing = true;
      const tl = gsap.timeline({ delay: LOADER_CFG.hold });
      const { duration, ease, stagger, away, stretch } = LOADER_CFG.digits;
      if (!reducedMotion) {
        tl.to(
          Array.from(count.children),
          {
            yPercent: -away,
            scaleY: stretch,
            transformOrigin: '50% 100%',
            force3D: false,
            duration,
            ease,
            stagger,
          },
          0
        );
      }
      tl.call(beginLanding, [], reducedMotion ? 0 : LOADER_CFG.flight.at);
      anims.push(tl);
    };

    const tick = (_time: number, deltaMs: number) => {
      const dt = Math.min(deltaMs, 100) / 1000;
      if (!reducedMotion && !flying) {
        angle = (angle + SPIN_DEG_PER_SEC * dt) % 360;
      }
      if (!finishing) {
        const elapsedSec = (performance.now() - mountTime) / 1000;
        const r = clamp(readyRef.current, 0, 1);
        const pageVal = fontsReady ? 1 : softPageRamp(elapsedSec);
        const sceneVal = r > 0 ? 1 : 0;
        const goal = targetProgress(elapsedSec, {
          page: pageVal,
          scene: sceneVal,
          ready: r,
        });
        shown = stepDisplayProgress(shown, goal, dt);
        setDigits(String(Math.floor(shown * 100)));
        if (shown >= 1) {
          launchCompletion();
        }
      }
      if (!flying) {
        drawMark(markWidth);
      }
    };

    const ro = new ResizeObserver(([entry]) => {
      if (!flying && entry) {
        markWidth = entry.contentRect.width;
      }
    });
    ro.observe(mark);
    gsap.ticker.add(tick);

    return () => {
      cleanup();
    };
  }, []);

  if (done) return null;

  return (
    <div
      ref={rootRef}
      className="app-loader"
      role="progressbar"
      aria-label="Loading"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={0}
    >
      <div className="app-loader__ground" />
      <div ref={markRef} className="app-loader__mark" aria-hidden="true">
        <svg viewBox="0 0 22 22" xmlns="http://www.w3.org/2000/svg">
          <rect width="22" height="22" rx="5.17" fill="#000" />
          <path d="M10.607 6.42L10.321 5.862L10.368 9.163L10.639 10.152Z" fill="rgb(107,107,107)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M11.393 6.42L11.679 5.862L11.632 9.163L11.361 10.152Z" fill="rgb(107,107,107)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M12.164 6.464L13.029 5.929L12.885 9.283L12.07 10.23Z" fill="rgb(112,112,112)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M9.836 6.464L8.971 5.929L9.115 9.283L9.93 10.23Z" fill="rgb(112,112,112)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M12.891 6.553L14.349 6.066L14.103 9.527L12.736 10.385Z" fill="rgb(122,122,122)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M9.109 6.553L7.651 6.066L7.897 9.527L9.264 10.385Z" fill="rgb(122,122,122)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M8.458 6.685L6.389 6.278L6.746 9.902L8.674 10.615Z" fill="rgb(136,136,136)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M13.542 6.685L15.611 6.278L15.254 9.902L13.326 10.615Z" fill="rgb(136,136,136)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M14.077 6.858L16.767 6.572L16.291 10.419L13.807 10.915Z" fill="rgb(153,153,153)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M7.923 6.858L5.233 6.572L5.709 10.419L8.193 10.915Z" fill="rgb(153,153,153)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M7.546 7.068L4.253 6.957L4.856 11.085L7.862 11.276Z" fill="rgb(171,171,171)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M14.454 7.068L17.747 6.957L17.144 11.085L14.138 11.276Z" fill="rgb(171,171,171)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M14.627 7.307L18.441 7.436L17.714 11.901L14.281 11.683Z" fill="rgb(191,191,191)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M7.373 7.307L3.559 7.436L4.286 11.901L7.719 11.683Z" fill="rgb(191,191,191)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M14.552 7.562L18.7 8.002L17.873 12.847L14.197 12.113Z" fill="rgb(210,210,210)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M7.448 7.562L3.3 8.002L4.127 12.847L7.803 12.113Z" fill="rgb(210,210,210)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M14.196 7.813L18.338 8.628L17.474 13.868L13.863 12.534Z" fill="rgb(226,226,226)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M7.804 7.813L3.662 8.628L4.526 13.868L8.137 12.534Z" fill="rgb(226,226,226)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M13.552 8.037L17.186 9.252L16.395 14.862L13.277 12.905Z" fill="rgb(240,240,240)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M8.448 8.037L4.814 9.252L5.605 14.862L8.723 12.905Z" fill="rgb(240,240,240)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M12.652 8.207L15.18 9.772L14.611 15.674L12.469 13.184Z" fill="rgb(250,250,250)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M9.348 8.207L6.82 9.772L7.389 15.674L9.531 13.184Z" fill="rgb(250,250,250)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M11.572 8.299L12.483 10.073L12.274 16.138L11.508 13.334Z" fill="rgb(255,255,255)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
          <path d="M10.428 8.299L9.517 10.073L9.726 16.138L10.492 13.334Z" fill="rgb(255,255,255)" stroke="#000" strokeWidth="0.176" strokeLinejoin="round" />
        </svg>
        <canvas ref={canvasRef} className="app-loader__canvas" />
      </div>
      <div ref={countRef} className="app-loader__count" aria-hidden="true">
        <span className="app-loader__digit">0</span>
      </div>
    </div>
  );
}
