import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';

export interface AppButtonProps {
  kind?: 'primary' | 'secondary';
  size?: 's' | 'm' | 'l';
  href?: string;
  target?: string;
  rel?: string;
  arrow?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
  children: React.ReactNode;
}

const APP_ORIGIN = 'https://app.premotio.com';

const MOTION = {
  pull: { s: 8, m: 10, l: 12 } as const,
  hold: 0.18,
  fly: 0.14,
  spring: { duration: 0.75, ease: 'elastic.out(1, 0.32)' },
  slide: { duration: 0.32, ease: 'power3.out' },
};

function isAppExternalUrl(href?: string): boolean {
  if (!href) return false;
  return href === APP_ORIGIN || href.startsWith(`${APP_ORIGIN}/`) || href.startsWith(`${APP_ORIGIN}?`);
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AppButton({
  kind = 'primary',
  size = 'm',
  href,
  target,
  rel,
  arrow = true,
  onClick,
  className,
  children,
}: AppButtonProps) {
  const skinRef = useRef<HTMLSpanElement>(null);
  const contentRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const arrowStartRef = useRef<HTMLSpanElement>(null);
  const arrowEndRef = useRef<HTMLSpanElement>(null);

  const [isOver, setIsOver] = useState(false);
  const pointerOverRef = useRef(false);
  const focusVisibleRef = useRef(false);

  const pullRef = useRef({ start: 0, end: 0 });
  const phaseRef = useRef<'rest' | 'over'>('rest');
  const holdingRef = useRef<'start' | 'end' | null>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);

  const syncPullVars = useCallback(() => {
    const root = skinRef.current?.parentElement;
    if (!root) return;
    root.style.setProperty('--pull-start', pullRef.current.start.toFixed(2));
    root.style.setProperty('--pull-end', pullRef.current.end.toFixed(2));
  }, []);

  const shiftDistance = useCallback(() => {
    const endEl = arrowEndRef.current;
    const contentEl = contentRef.current;
    if (!endEl || !contentEl) return 0;
    const gap = parseFloat(getComputedStyle(contentEl).columnGap) || 0;
    return endEl.offsetWidth + gap;
  }, []);

  const snapBack = useCallback(
    (side: 'start' | 'end') => {
      gsap.to(pullRef.current, {
        [side]: 0,
        ...MOTION.spring,
        onUpdate: syncPullVars,
        overwrite: 'auto',
      });
    },
    [syncPullVars]
  );

  const snapImmediate = useCallback(
    (nextPhase: 'rest' | 'over') => {
      timelineRef.current?.kill();
      timelineRef.current = null;
      holdingRef.current = null;
      phaseRef.current = nextPhase;

      const labelEl = labelRef.current;
      const startEl = arrowStartRef.current;
      const endEl = arrowEndRef.current;
      gsap.killTweensOf([pullRef.current, labelEl, startEl, endEl].filter(Boolean));

      pullRef.current.start = 0;
      pullRef.current.end = 0;
      syncPullVars();

      if (labelEl) {
        gsap.set(labelEl, { x: nextPhase === 'over' ? shiftDistance() : 0 });
      }
      if (startEl) {
        gsap.set(startEl, { x: 0, opacity: nextPhase === 'over' ? 1 : 0 });
      }
      if (endEl) {
        gsap.set(endEl, { x: 0, opacity: nextPhase === 'over' ? 0 : 1 });
      }
    },
    [shiftDistance, syncPullVars]
  );

  const cancelHold = useCallback(() => {
    timelineRef.current?.kill();
    timelineRef.current = null;
    const side = holdingRef.current;
    holdingRef.current = null;
    if (!side) return;
    snapBack(side);
    const arrowEl = side === 'end' ? arrowEndRef.current : arrowStartRef.current;
    if (arrowEl) {
      gsap.to(arrowEl, {
        x: 0,
        opacity: 1,
        ...MOTION.slide,
        overwrite: 'auto',
      });
    }
  }, [snapBack]);

  const playTransition = useCallback(
    (nextPhase: 'rest' | 'over') => {
      const root = skinRef.current?.parentElement;
      const contentEl = contentRef.current;
      const labelEl = labelRef.current;
      const startEl = arrowStartRef.current;
      const endEl = arrowEndRef.current;
      if (!root || !contentEl || !labelEl || !startEl || !endEl) return;

      const isEntering = nextPhase === 'over';
      const side: 'start' | 'end' = isEntering ? 'end' : 'start';
      const dir = isEntering ? 1 : -1;
      const outArrow = isEntering ? endEl : startEl;
      const inArrow = isEntering ? startEl : endEl;

      const remScale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      const pullAmt = MOTION.pull[size];
      const arrowW = outArrow.offsetWidth;
      const shift = shiftDistance();
      const edgeDist = isEntering
        ? root.offsetWidth - contentEl.offsetLeft - contentEl.offsetWidth
        : contentEl.offsetLeft;
      const travel = edgeDist + pullAmt * remScale - arrowW / 2;

      holdingRef.current = side;
      timelineRef.current = gsap
        .timeline()
        .to(
          outArrow,
          {
            x: dir * travel,
            duration: MOTION.hold,
            ease: 'power2.in',
            overwrite: 'auto',
          },
          0
        )
        .to(
          pullRef.current,
          {
            [side]: pullAmt,
            duration: MOTION.hold,
            ease: 'power2.in',
            onUpdate: syncPullVars,
            overwrite: 'auto',
          },
          0
        )
        .call(
          () => {
            holdingRef.current = null;
            phaseRef.current = nextPhase;
            snapBack(side);
          },
          [],
          MOTION.hold
        )
        .to(
          outArrow,
          {
            x: dir * (travel + arrowW + shift),
            opacity: 0,
            duration: MOTION.fly,
            ease: 'power1.out',
          },
          MOTION.hold
        )
        .to(
          labelEl,
          {
            x: isEntering ? shift : 0,
            ...MOTION.slide,
            overwrite: 'auto',
          },
          MOTION.hold
        )
        .fromTo(
          inArrow,
          { x: -dir * shift, opacity: 0 },
          {
            x: 0,
            opacity: 1,
            ...MOTION.slide,
            immediateRender: false,
            overwrite: 'auto',
          },
          MOTION.hold
        );
    },
    [shiftDistance, size, snapBack, syncPullVars]
  );

  useEffect(() => {
    if (!skinRef.current || !arrow) return;
    const nextPhase: 'rest' | 'over' = isOver ? 'over' : 'rest';
    if (prefersReducedMotion()) {
      snapImmediate(nextPhase);
      return;
    }
    if (holdingRef.current) {
      if (nextPhase === phaseRef.current) {
        cancelHold();
      }
      return;
    }
    if (nextPhase !== phaseRef.current) {
      playTransition(nextPhase);
    }
  }, [arrow, cancelHold, isOver, playTransition, snapImmediate]);

  useEffect(() => {
    const pullObj = pullRef.current;
    return () => {
      timelineRef.current?.kill();
      gsap.killTweensOf(
        [pullObj, labelRef.current, arrowStartRef.current, arrowEndRef.current].filter(Boolean)
      );
    };
  }, []);

  const updateOver = useCallback(() => {
    setIsOver(pointerOverRef.current || focusVisibleRef.current);
  }, []);

  const handlePointerEnter = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') {
        pointerOverRef.current = true;
        updateOver();
      }
    },
    [updateOver]
  );

  const handlePointerLeave = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType !== 'touch') {
        pointerOverRef.current = false;
        updateOver();
      }
    },
    [updateOver]
  );

  const handleFocus = useCallback(
    (e: React.FocusEvent<HTMLElement>) => {
      focusVisibleRef.current = e.currentTarget.matches(':focus-visible');
      updateOver();
    },
    [updateOver]
  );

  const handleBlur = useCallback(() => {
    focusVisibleRef.current = false;
    updateOver();
  }, [updateOver]);

  const classes = [
    'app-button',
    `app-button--${kind}`,
    `app-button--${size}`,
    isOver ? 'is-shaded' : '',
    !arrow ? 'app-button--plain' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const inner = (
    <>
      <span ref={skinRef} className="app-button__skin" aria-hidden="true" />
      <span className="app-button__frame">
        <span ref={contentRef} className="app-button__content">
          <span ref={arrowStartRef} className="app-button__arrow-start" aria-hidden="true" />
          <span ref={labelRef} className="app-button__label">
            {children}
          </span>
          <span ref={arrowEndRef} className="app-button__arrow-end" aria-hidden="true" />
        </span>
      </span>
    </>
  );

  if (href) {
    const resolvedTarget = target ?? (isAppExternalUrl(href) ? '_blank' : undefined);
    const resolvedRel = rel ?? (resolvedTarget === '_blank' ? 'noopener noreferrer' : undefined);
    return (
      <a
        href={href}
        target={resolvedTarget}
        rel={resolvedRel}
        className={classes}
        onClick={onClick}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocus={handleFocus}
        onBlur={handleBlur}
      >
        {inner}
      </a>
    );
  }

  return (
    <button
      type="button"
      className={classes}
      onClick={onClick}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {inner}
    </button>
  );
}
