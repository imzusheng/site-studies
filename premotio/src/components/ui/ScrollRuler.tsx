import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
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

export interface ScrollRulerProps {
  onScrubTo?: (ratio: number) => void;
}

function getEffectiveScrollMetrics(): { view: number; limit: number; at: number } {
  const view = window.innerHeight;
  const docLimit = Math.max(0, document.documentElement.scrollHeight - view);
  const handoffEl = document.querySelector<HTMLElement>('.handoff');
  const handoffHeight = handoffEl ? handoffEl.offsetHeight : 0;
  const limit = Math.max(0, docLimit - handoffHeight);
  return {
    view,
    limit,
    at: Math.max(0, window.scrollY),
  };
}

export function ScrollRuler({ onScrubTo }: ScrollRulerProps) {
  const [isFinePointer, setIsFinePointer] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onScrubToRef = useRef(onScrubTo);
  onScrubToRef.current = onScrubTo;

  const sizeRef = useRef({ width: 0, height: 0 });
  const tickYRef = useRef<number[]>([]);
  const remScaleRef = useRef(1);
  const colorsRef = useRef<[RgbTuple, RgbTuple] | null>(null);
  const lastDrawKeyRef = useRef('');

  const visibilityRef = useRef({ at: 0 });
  const targetVisRef = useRef(0);
  const visTweenRef = useRef<gsap.core.Tween | null>(null);
  const hoveringRef = useRef(false);
  const draggingRef = useRef(false);
  const hideUntilRef = useRef(0);
  const hideTimerRef = useRef<number | null>(null);
  const grabOffsetRef = useRef(0);

  // Track (pointer: fine) media query and toggle html.has-ruler
  useEffect(() => {
    const mq = window.matchMedia('(pointer: fine)');
    const sync = () => {
      setIsFinePointer(mq.matches);
      document.documentElement.classList.toggle('has-ruler', mq.matches);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => {
      mq.removeEventListener('change', sync);
      document.documentElement.classList.remove('has-ruler');
    };
  }, []);

  const setVisibilityTarget = useCallback((next: number) => {
    if (next === targetVisRef.current) return;
    targetVisRef.current = next;
    visTweenRef.current?.kill();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      visTweenRef.current = gsap.set(visibilityRef.current, { at: next });
    } else {
      visTweenRef.current = gsap.to(visibilityRef.current, {
        at: next,
        duration: RULER_CONFIG.grows,
        ease: next ? 'power3.out' : 'power3.in',
      });
    }
  }, []);

  const scheduleHideCheck = useCallback(() => {
    hideTimerRef.current = null;
    if (hoveringRef.current || draggingRef.current) return;
    const remaining = hideUntilRef.current - performance.now();
    if (remaining > 1) {
      hideTimerRef.current = window.setTimeout(scheduleHideCheck, remaining);
    } else {
      setVisibilityTarget(0);
    }
  }, [setVisibilityTarget]);

  const showRuler = useCallback(() => {
    setVisibilityTarget(1);
    hideUntilRef.current = performance.now() + RULER_CONFIG.stays * 1000;
    if (!hoveringRef.current && !draggingRef.current && hideTimerRef.current === null) {
      hideTimerRef.current = window.setTimeout(scheduleHideCheck, RULER_CONFIG.stays * 1000);
    }
  }, [scheduleHideCheck, setVisibilityTarget]);

  const readThumb = useCallback(() => {
    const height = sizeRef.current.height;
    const metrics = getEffectiveScrollMetrics();
    if (metrics.limit <= 0 || height <= 0) return null;
    const length = computeThumbLength(
      height,
      metrics.view,
      metrics.limit,
      RULER_CONFIG.least * remScaleRef.current
    );
    return {
      length,
      middle: computeThumbMiddle(Math.min(1, metrics.at / metrics.limit), height, length),
      limit: metrics.limit,
    };
  }, []);

  const scrubToClientY = useCallback(
    (clientY: number) => {
      const thumb = readThumb();
      const root = rootRef.current;
      if (!thumb || !root) return;
      const top = root.getBoundingClientRect().top;
      const ratio = computeScrubRatio(
        clientY - top,
        sizeRef.current.height,
        thumb.length,
        grabOffsetRef.current
      );
      if (onScrubToRef.current) {
        onScrubToRef.current(ratio);
      } else {
        window.scrollTo({ top: ratio * thumb.limit, behavior: 'auto' });
      }
    },
    [readThumb]
  );

  const stopDrag = useCallback(() => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    document.documentElement.classList.remove('ruler-grabbing');
    window.removeEventListener('pointermove', handleGlobalPointerMoveRef.current);
    window.removeEventListener('pointerup', stopDragRef.current);
    window.removeEventListener('pointercancel', stopDragRef.current);
    window.removeEventListener('blur', stopDragRef.current);
    showRuler();
  }, [showRuler]);

  const stopDragRef = useRef(stopDrag);
  stopDragRef.current = stopDrag;

  const handleGlobalPointerMoveRef = useRef((e: PointerEvent) => {
    if (e.buttons === 0) {
      stopDragRef.current();
      return;
    }
    scrubToClientY(e.clientY);
  });

  useEffect(() => {
    handleGlobalPointerMoveRef.current = (e: PointerEvent) => {
      if (e.buttons === 0) {
        stopDragRef.current();
        return;
      }
      scrubToClientY(e.clientY);
    };
  }, [scrubToClientY]);

  useEffect(() => {
    if (!isFinePointer) return;
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

    const rebuildTicks = () => {
      const w = root.clientWidth;
      const h = root.clientHeight;
      sizeRef.current = { width: w, height: h };
      const remScale = w ? parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 : 1;
      remScaleRef.current = remScale;
      const pitch = RULER_CONFIG.pitch * remScale;
      const { count, first } = computeTickLayout(h, pitch);
      const dpr = window.devicePixelRatio || 1;
      tickYRef.current = Array.from(
        { length: count },
        (_, idx) => Math.round((first + idx * pitch) * dpr) / dpr
      );
      lastDrawKeyRef.current = '';
    };

    const draw = () => {
      const { width, height } = sizeRef.current;
      if (!width || !height) return;
      const ys = tickYRef.current;
      const thumb = readThumb();
      const vis = visibilityRef.current.at;
      const key = `${thumb?.middle.toFixed(2)} ${thumb?.length.toFixed(2)} ${vis.toFixed(4)} ${ys.length} ${width}`;
      if (key === lastDrawKeyRef.current) return;
      lastDrawKeyRef.current = key;

      colorsRef.current ??= [readCssHexRgb('--tick'), readCssHexRgb('--fg-muted')];
      const ramp = RULER_CONFIG.ramp * remScaleRef.current;
      const ticks: RulerTick[] = ys.map((y) => {
        const swell = thumb ? computeSwell(y + 0.5 - thumb.middle, thumb.length, ramp) : 0;
        const tickPx = thumb
          ? vis * (RULER_CONFIG.rest + (RULER_CONFIG.full - RULER_CONFIG.rest) * swell)
          : 0;
        return {
          y,
          length: (width * tickPx) / RULER_CONFIG.full,
          swell,
        };
      });

      drawRulerCanvas(canvas, width, height, ticks, 'right', colorsRef.current);
    };

    rebuildTicks();
    const ro = new ResizeObserver(rebuildTicks);
    ro.observe(root);
    window.addEventListener('resize', rebuildTicks, { passive: true });
    window.addEventListener('scroll', showRuler, { passive: true });
    gsap.ticker.add(draw);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', rebuildTicks);
      window.removeEventListener('scroll', showRuler);
      gsap.ticker.remove(draw);
      visTweenRef.current?.kill();
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      stopDragRef.current();
    };
  }, [isFinePointer, readThumb, showRuler]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const thumb = readThumb();
      const root = rootRef.current;
      if (
        e.button !== 0 ||
        !thumb ||
        !root ||
        document.documentElement.classList.contains('is-loading') ||
        document.documentElement.classList.contains('is-opening')
      ) {
        return;
      }
      e.preventDefault();
      const localY = e.clientY - root.getBoundingClientRect().top;
      grabOffsetRef.current =
        Math.abs(localY - thumb.middle) <= thumb.length / 2 ? localY - thumb.middle : 0;
      draggingRef.current = true;
      document.documentElement.classList.add('ruler-grabbing');
      window.addEventListener('pointermove', handleGlobalPointerMoveRef.current);
      window.addEventListener('pointerup', stopDragRef.current);
      window.addEventListener('pointercancel', stopDragRef.current);
      window.addEventListener('blur', stopDragRef.current);
      showRuler();
      scrubToClientY(e.clientY);
    },
    [readThumb, scrubToClientY, showRuler]
  );

  const handlePointerEnter = useCallback(() => {
    hoveringRef.current = true;
    showRuler();
  }, [showRuler]);

  const handlePointerLeave = useCallback(() => {
    hoveringRef.current = false;
    showRuler();
  }, [showRuler]);

  if (!isFinePointer) return null;

  return (
    <div
      ref={rootRef}
      className="scroll-ruler"
      aria-hidden="true"
      onPointerDown={handlePointerDown}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <canvas ref={canvasRef} className="scroll-ruler__canvas" />
    </div>
  );
}
