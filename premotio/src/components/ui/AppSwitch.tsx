import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';

export interface AppSwitchOption {
  value: string;
  label: string;
  badge?: string;
}

export interface AppSwitchProps {
  options: Array<AppSwitchOption>;
  value?: string;
  continuousIndex?: number;
  size?: 'm' | 'l';
  interactive?: boolean;
  ariaLabel?: string;
  onChange?: (value: string, index: number) => void;
  className?: string;
}

interface OptionBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const PILL_MOTION = {
  lead: { duration: 0.34, ease: 'power3.inOut' },
  trail: { duration: 0.4, ease: 'power3.inOut', delay: 0.1 },
};

function resolveKeyIndex(current: number, key: string, count: number): number | null {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AppSwitch({
  options,
  value,
  continuousIndex,
  size = 'm',
  interactive = false,
  ariaLabel,
  onChange,
  className,
}: AppSwitchProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);

  const boxesRef = useRef<OptionBox[]>([]);
  const sizeRef = useRef({ width: 0, height: 0 });
  const styleCacheRef = useRef(new WeakMap<HTMLElement, string>());

  const activeIndex = Math.max(
    0,
    value !== undefined ? options.findIndex((o) => o.value === value) : 0
  );

  const initialIdx = continuousIndex !== undefined ? continuousIndex : activeIndex;
  const edgesRef = useRef({ left: initialIdx, right: initialIdx });
  const prevIdxRef = useRef(activeIndex);
  const tweensRef = useRef<gsap.core.Tween[]>([]);

  const isInteractive = interactive || Boolean(ariaLabel && onChange);

  const setCssIfChanged = useCallback((el: HTMLElement | null, cssText: string) => {
    if (!el) return;
    if (styleCacheRef.current.get(el) !== cssText) {
      styleCacheRef.current.set(el, cssText);
      el.style.cssText = cssText;
    }
  }, []);

  const sampleEdge = useCallback((pos: number, prop: 'left' | 'right') => {
    const boxes = boxesRef.current;
    if (!boxes.length) return 0;
    const clamped = Math.max(0, Math.min(boxes.length - 1, pos));
    const i = Math.max(0, Math.min(boxes.length - 1, Math.floor(clamped)));
    const a = boxes[i];
    const b = boxes[Math.min(boxes.length - 1, i + 1)];
    if (!a || !b) return 0;
    return a[prop] + (b[prop] - a[prop]) * (clamped - i);
  }, []);

  const paintPill = useCallback(() => {
    const first = boxesRef.current[0];
    if (!first) return;
    const leftPx = sampleEdge(edgesRef.current.left, 'left');
    const rightPx = sampleEdge(edgesRef.current.right, 'right');
    const { width, height } = sizeRef.current;

    setCssIfChanged(
      pillRef.current,
      `left:${leftPx.toFixed(2)}px;width:${Math.max(0, rightPx - leftPx).toFixed(2)}px;`
    );
    setCssIfChanged(
      lightRef.current,
      `clip-path:inset(${first.top}px ${Math.max(0, width - rightPx).toFixed(2)}px ${Math.max(0, height - first.bottom)}px ${leftPx.toFixed(2)}px round 999px);`
    );
  }, [sampleEdge, setCssIfChanged]);

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    sizeRef.current.width = root.offsetWidth;
    sizeRef.current.height = root.offsetHeight;
    const children = Array.from(root.querySelectorAll<HTMLElement>('.app-switch__dark > *'));
    boxesRef.current = children.map((el) => ({
      left: el.offsetLeft,
      right: el.offsetLeft + el.offsetWidth,
      top: el.offsetTop,
      bottom: el.offsetTop + el.offsetHeight,
    }));
    paintPill();
  }, [paintPill]);

  useLayoutEffect(() => {
    measure();
    const root = rootRef.current;
    if (!root) return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [measure, options]);

  // Continuous scroll-driven positioning
  useLayoutEffect(() => {
    if (continuousIndex === undefined) return;
    for (const tw of tweensRef.current) tw.kill();
    tweensRef.current = [];
    edgesRef.current.left = continuousIndex;
    edgesRef.current.right = continuousIndex;
    paintPill();
  }, [continuousIndex, paintPill]);

  // Discrete value changes with leading/trailing rubber pill tween
  useEffect(() => {
    if (continuousIndex !== undefined) return;
    const prev = prevIdxRef.current;
    if (prev === activeIndex) {
      edgesRef.current.left = activeIndex;
      edgesRef.current.right = activeIndex;
      paintPill();
      return;
    }
    const movingRight = activeIndex > prev;
    prevIdxRef.current = activeIndex;

    for (const tw of tweensRef.current) tw.kill();
    tweensRef.current = [];

    if (prefersReducedMotion()) {
      edgesRef.current.left = activeIndex;
      edgesRef.current.right = activeIndex;
      paintPill();
      return;
    }

    const [leadProp, trailProp] = movingRight ? (['right', 'left'] as const) : (['left', 'right'] as const);
    tweensRef.current = [
      gsap.to(edgesRef.current, {
        [leadProp]: activeIndex,
        ...PILL_MOTION.lead,
        onUpdate: paintPill,
      }),
      gsap.to(edgesRef.current, {
        [trailProp]: activeIndex,
        ...PILL_MOTION.trail,
        onUpdate: paintPill,
      }),
    ];
  }, [activeIndex, continuousIndex, paintPill]);

  useEffect(() => {
    return () => {
      for (const tw of tweensRef.current) tw.kill();
    };
  }, []);

  const handleSelect = useCallback(
    (index: number) => {
      if (!isInteractive) return;
      const opt = options[index];
      if (opt) onChange?.(opt.value, index);
    },
    [isInteractive, onChange, options]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!isInteractive) return;
      const next = resolveKeyIndex(activeIndex, e.key, options.length);
      if (next === null) return;
      e.preventDefault();
      handleSelect(next);
      const btns = rootRef.current?.querySelectorAll<HTMLElement>('.app-switch__dark > *');
      btns?.[next]?.focus();
    },
    [activeIndex, handleSelect, isInteractive, options.length]
  );

  const rootClasses = ['app-switch', size === 'l' ? 'app-switch--l' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={rootRef}
      className={rootClasses}
      role={isInteractive ? 'radiogroup' : undefined}
      aria-label={isInteractive ? ariaLabel : undefined}
      aria-hidden={isInteractive ? undefined : true}
    >
      <span ref={pillRef} className="app-switch__pill" aria-hidden="true" />
      <div className="app-switch__dark">
        {options.map((opt, idx) =>
          isInteractive ? (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={idx === activeIndex}
              tabIndex={idx === activeIndex ? 0 : -1}
              className="app-switch__option"
              onClick={() => handleSelect(idx)}
              onKeyDown={handleKeyDown}
            >
              <span className="app-switch__label">{opt.label}</span>
              {opt.badge ? <span className="app-switch__badge">{opt.badge}</span> : null}
            </button>
          ) : (
            <span key={opt.value} className="app-switch__option">
              <span className="app-switch__label">{opt.label}</span>
              {opt.badge ? <span className="app-switch__badge">{opt.badge}</span> : null}
            </span>
          )
        )}
      </div>
      <div ref={lightRef} className="app-switch__light" aria-hidden="true">
        {options.map((opt) => (
          <span key={opt.value} className="app-switch__option">
            <span className="app-switch__label">{opt.label}</span>
            {opt.badge ? <span className="app-switch__badge">{opt.badge}</span> : null}
          </span>
        ))}
      </div>
    </div>
  );
}
