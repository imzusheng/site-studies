import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';

export interface AppLinkProps {
  motion?: 'roll' | 'line' | 'arrow';
  href?: string;
  target?: string;
  rel?: string;
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
  children: string;
}

const APP_ORIGIN = 'https://app.premotio.com';

const ROLL_CFG = {
  stagger: 0.025,
  come: { duration: 0.7, ease: 'back.out(1.7)' },
  go: { duration: 0.45, ease: 'power3.out' },
  away: 135,
  stretch: 1.3,
  fontTimeoutMs: 1500,
};

const LINE_CFG = {
  go: { duration: 0.35, ease: 'power2.in' },
  come: { duration: 0.45, ease: 'power3.out' },
};

const ARROW_CFG = {
  duration: 0.32,
  ease: 'power3.out',
};

function isAppExternalUrl(href?: string): boolean {
  if (!href) return false;
  return href === APP_ORIGIN || href.startsWith(`${APP_ORIGIN}/`) || href.startsWith(`${APP_ORIGIN}?`);
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter();
    return Array.from(segmenter.segment(text), (s) => s.segment).filter((s) => s.trim().length > 0);
  }
  return Array.from(text).filter((s) => s.trim().length > 0);
}

/**
 * Measures exact optical kerning left-offsets for every non-whitespace grapheme inside `el`,
 * matching premotio.com's `Cl` helper in dvl-shell.js L680-709.
 */
function measureOpticalKerning(root: HTMLElement): number[] {
  const positions: number[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const segmenter =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : null;
  const textNodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    textNodes.push(node as Text);
  }

  for (const textNode of textNodes) {
    const raw = textNode.textContent ?? '';
    const parent = textNode.parentElement;
    if (!parent) continue;

    const entries: Array<{ end: number; letter: string }> = [];
    let offset = 0;
    const segments = segmenter
      ? Array.from(segmenter.segment(raw), (s) => s.segment)
      : Array.from(raw);
    for (const seg of segments) {
      offset += seg.length;
      if (seg.trim()) {
        entries.push({ end: offset, letter: seg });
      }
    }
    if (!entries.length) continue;

    const isPre = /^(pre|pre-wrap|break-spaces)$/.test(getComputedStyle(parent).whiteSpace);
    const marker = document.createElement('span');
    const ruler = document.createElement('span');
    Object.assign(ruler.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
      whiteSpace: isPre ? 'pre' : 'nowrap',
    });

    const probes = entries.flatMap(({ end, letter }) => [raw.slice(0, end), letter]);
    for (const piece of probes) {
      const span = document.createElement('span');
      span.style.cssText = 'display:block;width:max-content;margin:0;padding:0;border:0';
      span.textContent = piece;
      ruler.append(span);
    }

    textNode.before(marker);
    parent.append(ruler);

    const baseLeft = marker.getBoundingClientRect().left;
    const widths = Array.from(ruler.children, (child) => child.getBoundingClientRect().width);
    marker.remove();
    ruler.remove();

    entries.forEach((_, idx) => {
      positions.push(baseLeft + widths[2 * idx] - widths[2 * idx + 1]);
    });
  }

  return positions;
}

export function AppLink({
  motion = 'roll',
  href,
  target,
  rel,
  onClick,
  className,
  children,
}: AppLinkProps) {
  const wordsRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const slotRef = useRef<HTMLSpanElement>(null);
  const arrowRef = useRef<HTMLSpanElement>(null);

  const [isOver, setIsOver] = useState(false);
  const [isSet, setIsSet] = useState(false);

  const isOverRef = useRef(false);
  const pointerOverRef = useRef(false);
  const focusVisibleRef = useRef(false);

  const linesRef = useRef<{ now: HTMLElement[]; next: HTMLElement[] }>({ now: [], next: [] });
  const lineTlRef = useRef<gsap.core.Timeline | null>(null);

  const graphemes = useMemo(() => splitGraphemes(children), [children]);

  const applyRoll = useCallback((over: boolean, immediate = false) => {
    const { now, next } = linesRef.current;
    if (!now.length) return;

    const up = { yPercent: -ROLL_CFG.away, scaleY: ROLL_CFG.stretch };
    const down = { yPercent: ROLL_CFG.away, scaleY: ROLL_CFG.stretch };
    const rest = { yPercent: 0, scaleY: 1 };
    const [leaving, entering] = over ? [now, next] : [next, now];

    if (immediate || prefersReducedMotion()) {
      gsap.set(leaving, over ? up : down);
      gsap.set(entering, rest);
      return;
    }

    gsap.to(leaving, {
      ...(over ? up : down),
      ...ROLL_CFG.go,
      stagger: ROLL_CFG.stagger,
      overwrite: 'auto',
    });
    gsap.to(entering, {
      ...rest,
      ...ROLL_CFG.come,
      stagger: ROLL_CFG.stagger,
      overwrite: 'auto',
    });
  }, []);

  const applyArrow = useCallback((over: boolean) => {
    const labelEl = labelRef.current;
    const slotEl = slotRef.current;
    const arrowEl = arrowRef.current;
    if (!labelEl || !slotEl || !arrowEl) return;

    const shift = (slotEl.offsetWidth + (parseFloat(getComputedStyle(slotEl).marginRight) || 0)) / 2;
    const labelVars = { x: over ? shift : 0 };
    const arrowVars = { x: over ? 0 : -arrowEl.offsetWidth, opacity: over ? 1 : 0 };

    if (prefersReducedMotion()) {
      gsap.set(labelEl, labelVars);
      gsap.set(arrowEl, arrowVars);
      return;
    }

    gsap.to(labelEl, { ...labelVars, ...ARROW_CFG, overwrite: 'auto' });
    gsap.to(arrowEl, { ...arrowVars, ...ARROW_CFG, overwrite: 'auto' });
  }, []);

  const triggerLine = useCallback(() => {
    const labelEl = labelRef.current;
    if (!labelEl || lineTlRef.current || prefersReducedMotion()) return;
    lineTlRef.current = gsap
      .timeline({
        onComplete: () => {
          lineTlRef.current = null;
        },
      })
      .to(labelEl, { '--from': 1, ...LINE_CFG.go })
      .set(labelEl, { '--from': 0, '--to': 0 })
      .to(labelEl, { '--to': 1, ...LINE_CFG.come });
  }, []);

  useEffect(() => {
    if (motion !== 'roll') return;
    let cancelled = false;
    let ro: ResizeObserver | null = null;
    let timerId: number | null = null;

    const measureAndSetup = (wordsEl: HTMLElement, textEl: HTMLElement) => {
      const kerning = measureOpticalKerning(textEl);
      const lineEls = Array.from(wordsEl.querySelectorAll<HTMLElement>('.app-link__line'));
      const [now, next] = lineEls.map((line) => Array.from(line.children) as HTMLElement[]);
      if (!now || !next || now.length !== kerning.length) return;

      const baseLeft = textEl.getBoundingClientRect().left;
      const fontSize = parseFloat(getComputedStyle(textEl).fontSize) || 16;

      for (const group of [now, next]) {
        group.forEach((charEl, idx) => {
          charEl.style.left = `${(kerning[idx] - baseLeft) / fontSize}em`;
        });
      }

      linesRef.current = { now, next };
      gsap.set(now, { transformOrigin: '50% 100%', force3D: false });
      gsap.set(next, { transformOrigin: '50% 0%', force3D: false });
      applyRoll(isOverRef.current, true);
      setIsSet(true);
    };

    const run = async () => {
      if (document.fonts) {
        await Promise.race([
          document.fonts.ready,
          new Promise<void>((resolve) => {
            timerId = window.setTimeout(resolve, ROLL_CFG.fontTimeoutMs);
          }),
        ]);
      }
      await new Promise<void>((resolve) => {
        timerId = window.setTimeout(resolve, 0);
      });
      if (cancelled) return;

      const wordsEl = wordsRef.current;
      const textEl = wordsEl?.querySelector<HTMLElement>('.app-link__text');
      if (!wordsEl || !textEl) return;

      if (textEl.getClientRects().length > 0) {
        measureAndSetup(wordsEl, textEl);
        return;
      }

      ro = new ResizeObserver(() => {
        if (textEl.getClientRects().length > 0) {
          ro?.disconnect();
          ro = null;
          measureAndSetup(wordsEl, textEl);
        }
      });
      ro.observe(wordsEl);
    };

    setIsSet(false);
    void run();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      ro?.disconnect();
    };
  }, [applyRoll, children, motion]);

  useEffect(() => {
    isOverRef.current = isOver;
    if (motion === 'arrow') {
      applyArrow(isOver);
    } else if (motion === 'line') {
      if (isOver) triggerLine();
    } else {
      applyRoll(isOver);
    }
  }, [applyArrow, applyRoll, isOver, motion, triggerLine]);

  useEffect(() => {
    return () => {
      lineTlRef.current?.kill();
      const { now, next } = linesRef.current;
      gsap.killTweensOf([...now, ...next, labelRef.current, arrowRef.current].filter(Boolean));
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

  const classes = ['app-link', `app-link--${motion}`, className ?? ''].filter(Boolean).join(' ');

  const content =
    motion === 'roll' ? (
      <span ref={wordsRef} className={`app-link__words${isSet ? ' is-set' : ''}`}>
        <span className="app-link__text">{children}</span>
        <span className="app-link__lines" aria-hidden="true">
          <span className="app-link__line">
            {graphemes.map((char, idx) => (
              <span key={idx} className="app-link__char" data-char={char} />
            ))}
          </span>
          <span className="app-link__line">
            {graphemes.map((char, idx) => (
              <span key={idx} className="app-link__char" data-char={char} />
            ))}
          </span>
        </span>
      </span>
    ) : motion === 'line' ? (
      <span ref={labelRef} className="app-link__label app-link__label--line">
        {children}
      </span>
    ) : (
      <span ref={labelRef} className="app-link__label">
        <span ref={slotRef} className="app-link__slot" aria-hidden="true">
          <span ref={arrowRef} className="app-link__arrow">
            →
          </span>
        </span>
        {children}
      </span>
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
        {content}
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
      {content}
    </button>
  );
}
