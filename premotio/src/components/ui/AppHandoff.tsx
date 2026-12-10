import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { clamp } from '../../engine/math';

export interface AppHandoffProps {
  onLockScroll?: (locked: boolean) => void;
}

const HANDOFF_URL = 'https://app.premotio.com/?from=site';
const ELIGIBLE_QUERY =
  '(width >= 1100px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';

const CFG = {
  rest: { scale: 0.66, radius: 20 },
  leaves: 0.75,
  capsule: { bottom: 24, height: 40, shadow: 24 },
  bar: {
    fills: 700,
    idle: 0.09,
    drain: 0.9,
    preview: 0.3,
    omega: 9,
    zeta: 0.8,
    expand: 1,
    delay: 0.1,
  },
} as const;

const LIGHT_ASSETS: ReadonlyArray<readonly [number, number]> = [
  [1280, 800],
  [1440, 900],
  [1920, 1200],
];

const DARK_ASSETS: ReadonlyArray<readonly [number, number]> = [[1440, 900]];

interface BarSpring {
  want: number;
  at: number;
  v: number;
  idle: number;
}

const REST_SPRING: BarSpring = { want: 0, at: 0, v: 0, idle: 0 };

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

function pickBestAsset(vw: number, vh: number, dark: boolean): readonly [number, number] {
  const pool = dark ? DARK_ASSETS : LIGHT_ASSETS;
  const dist = ([w, h]: readonly [number, number]) =>
    2 * Math.abs(Math.log(w / Math.max(1, vw))) + Math.abs(Math.log(h / Math.max(1, vh)));
  return pool.reduce((best, cur) => (dist(cur) < dist(best) ? cur : best), pool[0]);
}

function restScaleFor(vh: number, previewH: number): number {
  return CFG.rest.scale * Math.min(1, vh / Math.max(1, previewH));
}

function restTopOffset(vh: number, previewH: number): number {
  return (vh - restScaleFor(vh, previewH) * previewH) / 2;
}

function stepBarSpring(state: BarSpring, dt: number): BarSpring {
  const { idle: idleWait, drain, omega, zeta } = CFG.bar;
  const nextIdle = state.idle + dt;
  const nextWant =
    state.want < 1 && nextIdle > idleWait ? Math.max(0, state.want - dt / drain) : state.want;

  let { at, v } = state;
  const steps = Math.max(1, Math.ceil(dt * 240));
  const subDt = dt / steps;
  for (let i = 0; i < steps; i++) {
    v += (omega * omega * (nextWant - at) - 2 * zeta * omega * v) * subDt;
    at += v * subDt;
  }
  return { want: nextWant, at, v, idle: nextIdle };
}

function isBarIdle(state: BarSpring): boolean {
  return state.want === 0 && Math.abs(state.at) < 0.001 && Math.abs(state.v) < 0.01;
}

function hermiteSlopeEase(slope: number): (t: number) => number {
  return (t: number) => slope * t + (3 - 2 * slope) * t * t + (slope - 2) * t * t * t;
}

function normalizeWheelDelta(e: WheelEvent): number {
  return e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
}

const KEY_DELTAS: Record<string, (vh: number) => number> = {
  ArrowDown: () => 100,
  PageDown: (vh) => 0.8 * vh,
  ' ': (vh) => 0.8 * vh,
  End: (vh) => vh,
};

export function AppHandoff({ onLockScroll }: AppHandoffProps) {
  const [eligible, setEligible] = useState(false);
  const [dark, setDark] = useState(false);
  const [prefetched, setPrefetched] = useState(false);
  const [assetDims, setAssetDims] = useState<readonly [number, number]>([1440, 900]);

  const zoneRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLAnchorElement>(null);
  const capsuleRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);

  const onLockScrollRef = useRef(onLockScroll);
  onLockScrollRef.current = onLockScroll;

  const darkRef = useRef(dark);
  darkRef.current = dark;

  const prefetchedRef = useRef(false);
  const launchRef = useRef<() => void>(() => {});

  useEffect(() => {
    const eligibleMq = window.matchMedia(ELIGIBLE_QUERY);
    const darkMq = window.matchMedia('(prefers-color-scheme: dark)');

    const syncEligible = () => setEligible(eligibleMq.matches);
    const syncDark = () => setDark(darkMq.matches);

    syncEligible();
    syncDark();

    eligibleMq.addEventListener('change', syncEligible);
    darkMq.addEventListener('change', syncDark);
    return () => {
      eligibleMq.removeEventListener('change', syncEligible);
      darkMq.removeEventListener('change', syncDark);
    };
  }, []);

  useEffect(() => {
    if (!eligible) return;
    const zone = zoneRef.current;
    if (!zone) return;

    let footerEl: HTMLElement | null = null;
    let footerHeight = 0;
    let startY = Infinity;
    let bottomY = Infinity;
    let restY = 0;
    let remScale = 1;
    let aspect = 16 / 10;
    let spring: BarSpring = { ...REST_SPRING };
    const expandState = { q: 0, f: 0, on: false };
    let navigating = false;
    let layerVisible = false;
    let lastFooterShift = 0;

    const metrics = () => ({
      width: window.innerWidth,
      height: window.innerHeight,
      unit: remScale,
      rest: restY,
      aspect,
    });

    const navigateNow = () => {
      if (navigating) return;
      navigating = true;
      window.location.assign(HANDOFF_URL);
    };

    const ensurePrefetch = () => {
      if (prefetchedRef.current) return;
      prefetchedRef.current = true;
      setPrefetched(true);
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = HANDOFF_URL;
      document.head.append(link);
    };

    const renderFrame = () => {
      const y = window.scrollY;
      const vh = window.innerHeight;
      if (y > startY - vh) ensurePrefetch();

      const layer = layerRef.current;
      const screen = screenRef.current;
      if (!layer || !screen) return;

      const shouldShow = y > startY;
      if (shouldShow !== layerVisible) {
        layerVisible = shouldShow;
        layer.style.visibility = shouldShow ? 'visible' : '';
      }

      const m = metrics();
      const previewProgress = expandState.on ? expandState.q : spring.at * CFG.bar.preview;
      const footerProgress = expandState.on ? expandState.f : spring.at;

      const previewH = m.width / m.aspect;
      const minScale = restScaleFor(m.height, previewH);
      const scale = minScale + (1 - minScale) * previewProgress;
      const x = ((1 - scale) * m.width) / 2;
      const yPos = m.rest * (1 - previewProgress);
      const radius = CFG.rest.radius * m.unit * Math.sqrt(Math.max(0, 1 - previewProgress));
      const capsuleExit = easeInOutQuad(
        clamp((previewProgress - CFG.leaves) / (1 - CFG.leaves), 0, 1)
      );

      const scrollOffset = Math.max(0, m.height - footerHeight - Math.max(0, y - startY) - m.rest);

      screen.style.height = `${previewH}px`;
      screen.style.transform = `translate(${x}px, ${yPos + scrollOffset}px) scale(${scale})`;
      screen.style.setProperty('--scale', String(scale));
      screen.style.setProperty('--corner', `${radius / scale}px`);

      if (capsuleRef.current) {
        const { bottom, height, shadow } = CFG.capsule;
        capsuleRef.current.style.transform = `translate(-50%, ${capsuleExit * (bottom + height + shadow) * remScale}px)`;
      }
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${expandState.on ? 1 : Math.max(0, spring.want)})`;
      }

      const clampedFooter = clamp(footerProgress, 0, 1);
      const footerRise = m.rest * (1 - (1 - clampedFooter) * (1 - clampedFooter));
      const roundedShift = Math.round(footerRise * 10) / 10;
      if (footerEl && roundedShift !== lastFooterShift) {
        lastFooterShift = roundedShift;
        footerEl.style.transform = roundedShift ? `translate3d(0, ${-roundedShift}px, 0)` : '';
      }
    };

    const measure = () => {
      footerEl = zone.previousElementSibling as HTMLElement | null;
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      footerHeight = footerEl?.offsetHeight ?? 0;

      const picked = pickBestAsset(vw, vh, darkRef.current);
      setAssetDims((prev) => (prev[0] === picked[0] && prev[1] === picked[1] ? prev : picked));
      aspect = picked[0] / picked[1];

      const previewH = vw / aspect;
      restY = restTopOffset(vh, previewH);
      const zoneHeight = Math.max(0, vh - restY);
      zone.style.height = `${zoneHeight}px`;

      startY = zone.getBoundingClientRect().top + window.scrollY - vh;
      bottomY = startY + zoneHeight;
      remScale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      renderFrame();
    };

    const launch = () => {
      if (expandState.on) return;
      const { preview, expand, delay } = CFG.bar;
      expandState.q = spring.at * preview;
      expandState.f = clamp(spring.at, 0, 1);
      expandState.on = true;
      document.documentElement.classList.add('is-opening');
      onLockScrollRef.current?.(true);

      const computeSlope = (remaining: number, vel: number) =>
        Math.min(3, Math.max(0, (vel * expand) / Math.max(1e-6, remaining)));

      gsap.to(expandState, {
        f: 1,
        duration: expand,
        ease: hermiteSlopeEase(computeSlope(1 - expandState.f, spring.v)),
      });
      gsap.to(expandState, {
        q: 1,
        duration: expand,
        ease: hermiteSlopeEase(computeSlope(1 - expandState.q, spring.v * preview)),
        onUpdate: renderFrame,
        onComplete: () => {
          gsap.delayedCall(delay, navigateNow);
        },
      });
    };

    launchRef.current = launch;

    const atBottom = () => window.scrollY >= bottomY - 1;

    const feedOverscroll = (deltaPx: number) => {
      if (expandState.on || navigating || deltaPx <= 0 || !atBottom()) return;
      spring = {
        ...spring,
        want: Math.min(1, spring.want + deltaPx / CFG.bar.fills),
        idle: 0,
      };
    };

    const onWheel = (e: WheelEvent) => {
      feedOverscroll(normalizeWheelDelta(e));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const fn = KEY_DELTAS[e.key];
      if (!fn || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, [contenteditable]')) return;
      if (expandState.on) {
        e.preventDefault();
        return;
      }
      feedOverscroll(fn(window.innerHeight));
    };

    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      gsap.killTweensOf(expandState);
      document.documentElement.classList.remove('is-opening');
      onLockScrollRef.current?.(false);
      navigating = false;
      expandState.on = false;
      expandState.q = 0;
      expandState.f = 0;
      spring = { ...REST_SPRING };
      renderFrame();
    };

    const tick = (_time: number, deltaMs: number) => {
      if (expandState.on) return;
      if (spring.want === 0 && isBarIdle(spring)) return;
      spring = stepBarSpring(spring, Math.min(0.1, deltaMs / 1000));
      if (isBarIdle(spring)) {
        spring = { ...REST_SPRING };
      }
      renderFrame();
      if (spring.want >= 1) {
        launch();
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    window.addEventListener('scroll', renderFrame, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', measure, { passive: true });
    window.addEventListener('pageshow', onPageShow);
    gsap.ticker.add(tick);

    return () => {
      ro.disconnect();
      window.removeEventListener('scroll', renderFrame);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', measure);
      window.removeEventListener('pageshow', onPageShow);
      gsap.ticker.remove(tick);
      gsap.killTweensOf(expandState);
      document.documentElement.classList.remove('is-opening');
      if (footerEl) footerEl.style.transform = '';
    };
  }, [eligible, dark]);

  const handlePreviewClick = useCallback((e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    launchRef.current();
  }, []);

  if (!eligible) return null;

  const imgSrc = `/handoff/${assetDims[0]}x${assetDims[1]}-${dark ? 'dark' : 'light'}.webp`;

  return (
    <>
      <div ref={zoneRef} className="handoff" aria-hidden="true" />
      <div ref={layerRef} className="handoff-layer" aria-hidden="true">
        <a
          ref={screenRef}
          className="handoff-layer__screen"
          href={HANDOFF_URL}
          tabIndex={-1}
          onClick={handlePreviewClick}
        >
          {prefetched ? (
            <img className="handoff-layer__frame" src={imgSrc} alt="" />
          ) : null}
        </a>
        <div ref={capsuleRef} className="handoff-layer__capsule">
          <span className="handoff-layer__label">Opening premotio</span>
          <span className="handoff-layer__track">
            <span ref={fillRef} className="handoff-layer__fill" />
          </span>
        </div>
      </div>
    </>
  );
}
