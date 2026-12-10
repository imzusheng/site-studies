import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { springEase } from '../../engine/math';
import { AppButton } from './AppButton';
import {
  RULER_CONFIG,
  type RgbTuple,
  type RulerTick,
  computeScrubRatio,
  computeSwell,
  computeThumbLength,
  computeThumbMiddle,
  computeTickLayout,
  drawRulerCanvas,
  readCssHexRgb,
} from './AppRuler';

export interface AppConsentProps {
  openTrigger?: number;
}

type ConsentView = 'bar' | 'details' | null;

interface ConsentChoice {
  analytics: boolean;
  at: string;
}

const CONSENT_COOKIE = {
  name: 'premotio_consent',
  format: 1,
  maxAge: 15552000, // 6 months
} as const;

const NECESSARY_COOKIES = [
  { name: 'premotio_session', what: 'Keeps you signed in', long: '60 days' },
  { name: 'premotio_oauth', what: 'Finishes a Google sign-in', long: '10 minutes' },
  { name: 'premotio_consent', what: 'Remembers this choice', long: '6 months' },
  { name: 'Paddle', what: 'Only for a plan bought through Paddle', long: 'Set by Paddle' },
] as const;

const ANALYTICS_COOKIES = [
  { name: '_ga', what: 'Tells visitors apart', long: '6 months' },
  { name: '_ga_*', what: 'Keeps a visit together', long: '6 months' },
] as const;

const INPUT_EVENTS = [
  'pointermove',
  'pointerdown',
  'wheel',
  'touchstart',
  'keydown',
  'scroll',
] as const;

const MORPH_CFG = {
  duration: 0.6,
  leave: 0.3,
  leaveEase: 'power2.in',
  riseEase: 'power3.out',
  shape: 0.8,
  open: springEase(0.6),
  shut: springEase(0.85),
};

const ENTER_CFG = { duration: 0.8, ease: springEase(0.7) };
const EXIT_CFG = { duration: 0.5, ease: 'back.in(1)' };
const EXPAND_CFG = { duration: 0.4, ease: 'power3.inOut' };

function readConsentCookie(cookieStr: string): ConsentChoice | null {
  const entry = cookieStr
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${CONSENT_COOKIE.name}=`));
  if (!entry) return null;
  const val = entry.slice(CONSENT_COOKIE.name.length + 1);
  const match = val.match(/^(\d+)\.(yes|no)\.(\d{4}-\d{2}-\d{2})$/);
  if (!match || Number(match[1]) !== CONSENT_COOKIE.format) return null;
  return {
    analytics: match[2] === 'yes',
    at: match[3],
  };
}

function writeConsentCookie(analytics: boolean): ConsentChoice {
  const dateStr = new Date().toISOString().slice(0, 10);
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${CONSENT_COOKIE.name}=${CONSENT_COOKIE.format}.${analytics ? 'yes' : 'no'}.${dateStr}; Max-Age=${CONSENT_COOKIE.maxAge}; Path=/; SameSite=Lax${secure}`;
  return readConsentCookie(document.cookie) ?? { analytics, at: dateStr };
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface BoxMetrics {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number[];
}

function readBox(el: HTMLElement): BoxMetrics {
  const cs = getComputedStyle(el);
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const radii = [
    cs.borderTopLeftRadius,
    cs.borderTopRightRadius,
    cs.borderBottomRightRadius,
    cs.borderBottomLeftRadius,
  ].map((v) => Math.min(parseFloat(v) || 0, w / 2, h / 2));
  return { x: el.offsetLeft, y: el.offsetTop, w, h, r: radii };
}

function px(v: number): string {
  return `${v.toFixed(2)}px`;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clipInset(box: BoxMetrics, target: BoxMetrics, dy: number): string {
  return `inset(${px(target.y - box.y - dy)} ${px(box.x + box.w - target.x - target.w)} ${px(box.y + dy + box.h - target.y - target.h)} ${px(target.x - box.x)} round ${target.r.map(px).join(' ')})`;
}

interface AppToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}

function AppToggle({ checked, onChange, label }: AppToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      className={`app-toggle${checked ? ' is-on' : ''}`}
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    >
      <span className="app-toggle__fill" aria-hidden="true" />
      <span className="app-toggle__knob" aria-hidden="true" />
    </button>
  );
}

export function AppConsent({ openTrigger = 0 }: AppConsentProps) {
  const [choice, setChoice] = useState<ConsentChoice | null>(null);
  const [view, setView] = useState<ConsentView>(null);
  const [mounted, setMounted] = useState(false);
  const [analyticsDraft, setAnalyticsDraft] = useState(false);
  const [expanded, setExpanded] = useState({ necessary: false, analytics: false });
  const [isFinePointer, setIsFinePointer] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const skinRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const detailsBtnRef = useRef<HTMLButtonElement>(null);
  const necessaryRef = useRef<HTMLDivElement>(null);
  const analyticsRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const rulerCanvasRef = useRef<HTMLCanvasElement>(null);

  const openerRef = useRef<HTMLElement | null>(null);
  const choiceRef = useRef<ConsentChoice | null>(null);
  choiceRef.current = choice;
  const viewRef = useRef<ConsentView>(view);
  viewRef.current = view;
  const prevViewRef = useRef<ConsentView>(null);
  const prevTriggerRef = useRef(openTrigger);

  const morphRef = useRef({ p: 0, g: 0, y: 0 });
  const morphTweensRef = useRef<gsap.core.Tween[]>([]);
  const leaveEaseRef = useRef(gsap.parseEase(MORPH_CFG.leaveEase));
  const riseEaseRef = useRef(gsap.parseEase(MORPH_CFG.riseEase));

  // Fine pointer detection
  useEffect(() => {
    const mq = window.matchMedia('(pointer: fine)');
    const sync = () => setIsFinePointer(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Read cookie on mount and schedule first-input prompt if no choice exists
  useEffect(() => {
    const saved = readConsentCookie(document.cookie);
    if (saved) {
      setChoice(saved);
      setAnalyticsDraft(saved.analytics);
      return;
    }

    let fired = false;
    const onFirstInput = () => {
      if (fired) return;
      if (document.documentElement.classList.contains('is-loading')) return;
      fired = true;
      for (const evt of INPUT_EVENTS) {
        window.removeEventListener(evt, onFirstInput, true);
      }
      if (!choiceRef.current && !viewRef.current) {
        setMounted(true);
        setView('bar');
      }
    };

    for (const evt of INPUT_EVENTS) {
      window.addEventListener(evt, onFirstInput, { passive: true, capture: true });
    }
    return () => {
      for (const evt of INPUT_EVENTS) {
        window.removeEventListener(evt, onFirstInput, true);
      }
    };
  }, []);

  // Respond to external openTrigger (e.g. footer "Cookie settings" button)
  useEffect(() => {
    if (openTrigger === prevTriggerRef.current) return;
    prevTriggerRef.current = openTrigger;
    if (openTrigger <= 0) return;

    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAnalyticsDraft(choiceRef.current?.analytics ?? false);
    setMounted(true);
    setView('details');
  }, [openTrigger]);

  const paintMorph = useCallback(() => {
    const skin = skinRef.current;
    const bar = barRef.current;
    const panel = panelRef.current;
    if (!skin || !bar || !panel) return;

    const barBox = readBox(bar);
    const panelBox = readBox(panel);
    const { p, g, y } = morphRef.current;

    const cur: BoxMetrics = {
      x: mix(barBox.x, panelBox.x, g),
      y: mix(barBox.y, panelBox.y, g) + y,
      w: Math.max(0, mix(barBox.w, panelBox.w, g)),
      h: Math.max(0, mix(barBox.h, panelBox.h, g)),
      r: barBox.r.map((rVal, idx) => Math.max(0, mix(rVal, panelBox.r[idx], g))),
    };

    skin.style.cssText = `width:${px(cur.w)};height:${px(cur.h)};border-radius:${cur.r.map(px).join(' ')};transform:translate(${px(cur.x)},${px(cur.y)})`;

    const barDy = barBox.h * leaveEaseRef.current(Math.min(1, p / MORPH_CFG.leave)) + y;
    const riseProgress = riseEaseRef.current(
      Math.max(0, (p - MORPH_CFG.leave) / (1 - MORPH_CFG.leave))
    );
    const panelDy = cur.y + cur.h * (1 - riseProgress) - panelBox.y;

    bar.style.transform = `translateY(${px(barDy)})`;
    bar.style.clipPath = clipInset(barBox, cur, barDy);
    bar.style.visibility = p < 1 || viewRef.current === 'bar' ? 'visible' : 'hidden';

    panel.style.transform = `translateY(${px(panelDy)})`;
    panel.style.clipPath = clipInset(panelBox, cur, panelDy);
    panel.style.visibility = p > 0 || viewRef.current === 'details' ? 'visible' : 'hidden';
  }, []);

  const offscreenY = useCallback(() => {
    const activeEl = morphRef.current.p > 0.5 ? panelRef.current : barRef.current;
    return (rootRef.current?.clientHeight ?? 0) - (activeEl?.offsetTop ?? 0) + 40;
  }, []);

  const runMorphTweens = useCallback(
    (...varsList: gsap.TweenVars[]) => {
      for (const tw of morphTweensRef.current.splice(0)) tw.kill();
      for (const vars of varsList) {
        morphTweensRef.current.push(
          gsap.to(morphRef.current, {
            ...vars,
            onUpdate: paintMorph,
          })
        );
      }
    },
    [paintMorph]
  );

  const focusView = useCallback(
    (nextView: ConsentView) => {
      requestAnimationFrame(() => {
        paintMorph();
        if (nextView === 'details') {
          titleRef.current?.focus({ preventScroll: true });
        } else if (nextView === 'bar') {
          detailsBtnRef.current?.focus({ preventScroll: true });
        }
      });
    },
    [paintMorph]
  );

  // Initialize panel layout on mount
  useLayoutEffect(() => {
    if (!mounted) return;
    const initialIsDetails = viewRef.current === 'details' ? 1 : 0;
    morphRef.current.p = initialIsDetails;
    morphRef.current.g = initialIsDetails;
    prevViewRef.current = viewRef.current;

    if (necessaryRef.current) {
      gsap.set(necessaryRef.current, { height: 0, overflow: 'hidden' });
    }
    if (analyticsRef.current) {
      gsap.set(analyticsRef.current, { height: 0, overflow: 'hidden' });
    }

    if (prefersReducedMotion()) {
      morphRef.current.y = 0;
      paintMorph();
      if (viewRef.current === 'details') focusView('details');
      return;
    }

    morphRef.current.y = offscreenY();
    paintMorph();
    runMorphTweens({ y: 0, ...ENTER_CFG });
    if (viewRef.current === 'details') focusView('details');
  }, [focusView, mounted, offscreenY, paintMorph, runMorphTweens]);

  // Animate view transitions (`bar` <-> `details` <-> `null`)
  useEffect(() => {
    if (!mounted) return;
    const prev = prevViewRef.current;
    if (prev === view) return;
    prevViewRef.current = view;

    const reduced = prefersReducedMotion();

    if (view && !prev) {
      const target = view === 'details' ? 1 : 0;
      setAnalyticsDraft(choiceRef.current?.analytics ?? false);
      morphRef.current.p = target;
      morphRef.current.g = target;
      if (reduced) {
        morphRef.current.y = 0;
        paintMorph();
      } else {
        morphRef.current.y = offscreenY();
        paintMorph();
        runMorphTweens({ y: 0, ...ENTER_CFG });
      }
      if (view === 'details') focusView(view);
      return;
    }

    if (!view) {
      const finishClose = () => {
        setMounted(false);
        setExpanded({ necessary: false, analytics: false });
        if (openerRef.current?.isConnected) {
          openerRef.current.focus({ preventScroll: true });
        }
      };
      if (reduced) {
        finishClose();
        return;
      }
      runMorphTweens({ y: offscreenY(), ...EXIT_CFG, onComplete: finishClose });
      return;
    }

    const target = view === 'details' ? 1 : 0;
    if (reduced) {
      morphRef.current.p = target;
      morphRef.current.g = target;
      paintMorph();
    } else {
      runMorphTweens(
        {
          p: target,
          duration: MORPH_CFG.duration * Math.abs(target - morphRef.current.p),
          ease: 'none',
        },
        {
          g: target,
          duration: MORPH_CFG.shape,
          ease: target ? MORPH_CFG.open : MORPH_CFG.shut,
        }
      );
    }
    focusView(view);
  }, [focusView, mounted, offscreenY, paintMorph, runMorphTweens, view]);

  // Resize + Escape listeners while mounted
  useEffect(() => {
    if (!mounted) return;
    const panel = panelRef.current;
    const ro = panel ? new ResizeObserver(paintMorph) : null;
    if (panel && ro) ro.observe(panel);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && viewRef.current === 'details') {
        setView(choiceRef.current ? null : 'bar');
      }
    };

    window.addEventListener('resize', paintMorph, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', paintMorph);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mounted, paintMorph]);

  // Cleanup tweens on unmount
  useEffect(() => {
    return () => {
      for (const tw of morphTweensRef.current) tw.kill();
      gsap.killTweensOf([necessaryRef.current, analyticsRef.current].filter(Boolean));
    };
  }, []);

  // Internal Canvas2D scrollbar for `.app-consent__panel` on fine pointers
  useEffect(() => {
    if (!mounted || !isFinePointer) return;
    const ruler = rulerRef.current;
    const canvas = rulerCanvasRef.current;
    const scroller = scrollRef.current;
    if (!ruler || !canvas || !scroller) return;

    let width = 0;
    let height = 0;
    let remScale = 1;
    let ys: number[] = [];
    let colors: [RgbTuple, RgbTuple] | null = null;
    let lastKey = '';

    const vis = { at: 0 };
    let targetVis = 0;
    let visTween: gsap.core.Tween | null = null;
    let hovering = false;
    let dragging = false;
    let hideUntil = 0;
    let hideTimer: number | null = null;
    let grabOffset = 0;

    const setVis = (next: number) => {
      if (next === targetVis) return;
      targetVis = next;
      visTween?.kill();
      if (prefersReducedMotion()) {
        visTween = gsap.set(vis, { at: next });
      } else {
        visTween = gsap.to(vis, {
          at: next,
          duration: RULER_CONFIG.grows,
          ease: next ? 'power3.out' : 'power3.in',
        });
      }
    };

    const scheduleHide = () => {
      hideTimer = null;
      if (hovering || dragging) return;
      const rem = hideUntil - performance.now();
      if (rem > 1) {
        hideTimer = window.setTimeout(scheduleHide, rem);
      } else {
        setVis(0);
      }
    };

    const show = () => {
      setVis(1);
      hideUntil = performance.now() + RULER_CONFIG.stays * 1000;
      if (!hovering && !dragging && hideTimer === null) {
        hideTimer = window.setTimeout(scheduleHide, RULER_CONFIG.stays * 1000);
      }
    };

    const readThumb = () => {
      const limit = scroller.scrollHeight - scroller.clientHeight;
      if (limit <= 0 || height <= 0) return null;
      const length = computeThumbLength(
        height,
        scroller.clientHeight,
        limit,
        RULER_CONFIG.least * remScale
      );
      return {
        length,
        middle: computeThumbMiddle(Math.min(1, scroller.scrollTop / limit), height, length),
        limit,
      };
    };

    const rebuild = () => {
      width = ruler.clientWidth;
      height = ruler.clientHeight;
      remScale = width ? parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 : 1;
      const pitch = RULER_CONFIG.pitch * remScale;
      const { count, first } = computeTickLayout(height, pitch);
      const dpr = window.devicePixelRatio || 1;
      ys = Array.from({ length: count }, (_, idx) => Math.round((first + idx * pitch) * dpr) / dpr);
      lastKey = '';
    };

    const draw = () => {
      if (!width || !height) return;
      const thumb = readThumb();
      const key = `${thumb?.middle.toFixed(2)} ${thumb?.length.toFixed(2)} ${vis.at.toFixed(4)} ${ys.length} ${width}`;
      if (key === lastKey) return;
      lastKey = key;

      colors ??= [readCssHexRgb('--tick'), readCssHexRgb('--fg-muted')];
      const ramp = RULER_CONFIG.ramp * remScale;
      const ticks: RulerTick[] = ys.map((y) => {
        const swell = thumb ? computeSwell(y + 0.5 - thumb.middle, thumb.length, ramp) : 0;
        const tickPx = thumb
          ? vis.at * (RULER_CONFIG.rest + (RULER_CONFIG.full - RULER_CONFIG.rest) * swell)
          : 0;
        return {
          y,
          length: (width * tickPx) / RULER_CONFIG.full,
          swell,
        };
      });
      drawRulerCanvas(canvas, width, height, ticks, 'right', colors);
    };

    const scrubTo = (clientY: number) => {
      const thumb = readThumb();
      if (!thumb) return;
      const top = ruler.getBoundingClientRect().top;
      const ratio = computeScrubRatio(clientY - top, height, thumb.length, grabOffset);
      scroller.scrollTo({ top: ratio * thumb.limit });
    };

    const onMove = (e: PointerEvent) => {
      if (e.buttons === 0) {
        stopDrag();
        return;
      }
      scrubTo(e.clientY);
    };

    const stopDrag = () => {
      if (!dragging) return;
      dragging = false;
      document.documentElement.classList.remove('ruler-grabbing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
      window.removeEventListener('blur', stopDrag);
      show();
    };

    const onDown = (e: PointerEvent) => {
      const thumb = readThumb();
      if (e.button !== 0 || !thumb) return;
      e.preventDefault();
      const localY = e.clientY - ruler.getBoundingClientRect().top;
      grabOffset =
        Math.abs(localY - thumb.middle) <= thumb.length / 2 ? localY - thumb.middle : 0;
      dragging = true;
      document.documentElement.classList.add('ruler-grabbing');
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', stopDrag);
      window.addEventListener('pointercancel', stopDrag);
      window.addEventListener('blur', stopDrag);
      show();
      scrubTo(e.clientY);
    };

    const onEnter = () => {
      hovering = true;
      show();
    };
    const onLeave = () => {
      hovering = false;
      show();
    };

    rebuild();
    const ro = new ResizeObserver(rebuild);
    ro.observe(ruler);
    scroller.addEventListener('scroll', show, { passive: true });
    ruler.addEventListener('pointerdown', onDown);
    ruler.addEventListener('pointerenter', onEnter);
    ruler.addEventListener('pointerleave', onLeave);
    gsap.ticker.add(draw);

    return () => {
      ro.disconnect();
      scroller.removeEventListener('scroll', show);
      ruler.removeEventListener('pointerdown', onDown);
      ruler.removeEventListener('pointerenter', onEnter);
      ruler.removeEventListener('pointerleave', onLeave);
      gsap.ticker.remove(draw);
      visTween?.kill();
      if (hideTimer !== null) window.clearTimeout(hideTimer);
      stopDrag();
    };
  }, [isFinePointer, mounted]);

  const decide = useCallback((analytics: boolean) => {
    const next = writeConsentCookie(analytics);
    setChoice(next);
    setAnalyticsDraft(next.analytics);
    setView(null);
  }, []);

  const toggleGroup = useCallback(
    (group: 'necessary' | 'analytics') => {
      const el = group === 'necessary' ? necessaryRef.current : analyticsRef.current;
      setExpanded((prev) => {
        const nextOpen = !prev[group];
        if (el) {
          if (prefersReducedMotion()) {
            gsap.set(el, {
              height: nextOpen ? 'auto' : 0,
              overflow: nextOpen ? 'visible' : 'hidden',
            });
            paintMorph();
          } else {
            gsap.set(el, { overflow: 'hidden' });
            gsap.to(el, {
              height: nextOpen ? 'auto' : 0,
              ...EXPAND_CFG,
              overwrite: 'auto',
              onUpdate: paintMorph,
              onComplete: () => {
                gsap.set(el, {
                  height: nextOpen ? 'auto' : 0,
                  overflow: nextOpen ? 'visible' : 'hidden',
                });
                paintMorph();
              },
            });
          }
        }
        return { ...prev, [group]: nextOpen };
      });
    },
    [paintMorph]
  );

  if (!mounted) return null;

  return (
    <div ref={rootRef} className="app-consent">
      <div ref={skinRef} className="app-consent__skin" aria-hidden="true" />

      <section
        ref={barRef}
        className="app-consent__bar"
        aria-label="Cookies"
        inert={view !== 'bar'}
      >
        <p className="app-consent__message">Can we use analytics cookies?</p>
        <div className="app-consent__choice">
          <button
            ref={detailsBtnRef}
            type="button"
            className="app-consent__link"
            aria-haspopup="dialog"
            onClick={() => setView('details')}
          >
            Manage
          </button>
          <div className="app-consent__buttons">
            <AppButton size="s" arrow={false} onClick={() => decide(false)}>
              Reject
            </AppButton>
            <AppButton size="s" arrow={false} onClick={() => decide(true)}>
              Accept
            </AppButton>
          </div>
        </div>
      </section>

      <section
        ref={panelRef}
        className="app-consent__panel"
        role="dialog"
        aria-labelledby="app-consent-title"
        inert={view !== 'details'}
      >
        <div
          ref={scrollRef}
          className={`app-consent__scroll${isFinePointer ? ' is-ruled' : ''}`}
          data-lenis-prevent=""
        >
          <div className="app-consent__head">
            <h2 id="app-consent-title" ref={titleRef} className="app-consent__title" tabIndex={-1}>
              Cookies
            </h2>
            <button
              type="button"
              className="app-consent__link"
              onClick={() => setView(choice ? null : 'bar')}
            >
              Hide details
            </button>
          </div>

          <p className="app-consent__text">
            One choice for premotio.com and the editor. Change it any time under Cookie settings, at
            the bottom of the site and in the editor’s Settings.
          </p>

          <div className="app-consent__group">
            <div className="app-consent__group-head">
              <span className="app-consent__name">Necessary</span>
              <span className="app-consent__state">Always on</span>
            </div>
            <p className="app-consent__text">
              Keep you signed in to the editor, take payments and remember this choice. premotio
              can’t work without them.
            </p>
            <button
              type="button"
              className="app-consent__link"
              aria-controls="app-consent-necessary"
              aria-expanded={expanded.necessary}
              onClick={() => toggleGroup('necessary')}
            >
              {expanded.necessary ? 'Hide cookies' : 'Show cookies'}
            </button>
            <div
              id="app-consent-necessary"
              ref={necessaryRef}
              className="app-consent__cookies"
              inert={!expanded.necessary}
            >
              <dl className="app-consent__list">
                {NECESSARY_COOKIES.map((row) => (
                  <div key={row.name} className="app-consent__row">
                    <dt className="app-consent__cookie">{row.name}</dt>
                    <dd className="app-consent__what">{row.what}</dd>
                    <dd className="app-consent__long">{row.long}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          <hr className="app-consent__hairline" />

          <div className="app-consent__group">
            <div className="app-consent__group-head">
              <span className="app-consent__name">Analytics</span>
              <AppToggle checked={analyticsDraft} onChange={setAnalyticsDraft} label="Analytics" />
            </div>
            <p className="app-consent__text">
              Count visits and see which parts of the site and the editor are used, so we can make
              them better. Set by Google Analytics.
            </p>
            <button
              type="button"
              className="app-consent__link"
              aria-controls="app-consent-analytics"
              aria-expanded={expanded.analytics}
              onClick={() => toggleGroup('analytics')}
            >
              {expanded.analytics ? 'Hide cookies' : 'Show cookies'}
            </button>
            <div
              id="app-consent-analytics"
              ref={analyticsRef}
              className="app-consent__cookies"
              inert={!expanded.analytics}
            >
              <dl className="app-consent__list">
                {ANALYTICS_COOKIES.map((row) => (
                  <div key={row.name} className="app-consent__row">
                    <dt className="app-consent__cookie">{row.name}</dt>
                    <dd className="app-consent__what">{row.what}</dd>
                    <dd className="app-consent__long">{row.long}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          <hr className="app-consent__hairline" />

          <div className="app-consent__actions">
            <AppButton
              className="app-consent__save"
              kind="secondary"
              arrow={false}
              onClick={() => decide(analyticsDraft)}
            >
              Save choices
            </AppButton>
            <div className="app-consent__buttons">
              <AppButton className="app-consent__all" arrow={false} onClick={() => decide(false)}>
                Reject all
              </AppButton>
              <AppButton className="app-consent__all" arrow={false} onClick={() => decide(true)}>
                Accept all
              </AppButton>
            </div>
          </div>

          <div className="app-consent__policies">
            <a
              className="app-consent__policy"
              href="https://premotio.com/legal/cookies"
              target="_blank"
              rel="noopener noreferrer"
            >
              Cookie Policy
            </a>
            <a
              className="app-consent__policy"
              href="https://premotio.com/legal/privacy"
              target="_blank"
              rel="noopener noreferrer"
            >
              Privacy Policy
            </a>
          </div>
        </div>

        {isFinePointer ? (
          <div ref={rulerRef} className="app-consent__ruler" aria-hidden="true">
            <canvas ref={rulerCanvasRef} className="app-consent__ruler-canvas" />
          </div>
        ) : null}
      </section>
    </div>
  );
}
