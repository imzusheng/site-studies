import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import type { BillingPeriod, PricingPlan } from '../../types/story';
import { springEase } from '../../engine/math';
import { AppButton, AppSwitch } from '../ui';

const APP_URL = 'https://app.premotio.com';

const BILLING_OPTIONS = [
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly', badge: '−33%' },
];

export const PRICING_PLANS: readonly PricingPlan[] = [
  {
    name: 'Guest',
    title: 'Just try it',
    price: [0, 0],
    note: ['No signup', 'No signup'],
    features: [
      'No account',
      'Your own media',
      'Works in your browser',
      'Projects stay local',
      'Exports up to 720p MP4, 10 a month',
    ],
    action: 'Open premotio',
  },
  {
    name: 'Free',
    title: 'Save your work',
    price: [0, 0],
    note: ['With a free account', 'With a free account'],
    features: [
      'Cloud projects',
      'Access across devices',
      '1 GB media storage',
      'Exports up to 720p MP4, 10 a month',
    ],
    action: 'Create free account',
    opens: 'signin',
  },
  {
    name: 'Pro',
    title: 'Remove the limits',
    price: [15, 10],
    note: ['Billed monthly', '$120 billed yearly'],
    features: [
      '50 GB media storage',
      'Unlimited exports',
      'Up to 4K, MP4 and WebM',
      'AI apps (MCP)',
    ],
    action: 'Go Pro',
    opens: 'upgrade',
    pro: true,
  },
];

const ODOMETER_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const;

function digitCount(val: number): number {
  return String(Math.round(Math.abs(val))).length;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function segmentGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

/** Measures optical kerning positions for each non-whitespace grapheme in an element (`Ut`/`Cl`). */
function measureOpticalLefts(container: HTMLElement): number[] {
  const positions: number[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    textNodes.push(node as Text);
    node = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const content = textNode.textContent ?? '';
    const parent = textNode.parentElement;
    if (!parent) continue;

    const graphemes: Array<{ end: number; letter: string }> = [];
    let offset = 0;
    for (const seg of segmentGraphemes(content)) {
      offset += seg.length;
      if (seg.trim()) {
        graphemes.push({ end: offset, letter: seg });
      }
    }
    if (!graphemes.length) continue;

    const isPre = /^(pre|pre-wrap|break-spaces)$/.test(getComputedStyle(parent).whiteSpace);
    const marker = document.createElement('span');
    const probe = document.createElement('span');
    Object.assign(probe.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
      whiteSpace: isPre ? 'pre' : 'nowrap',
    });

    for (const { end, letter } of graphemes) {
      const prefixSpan = document.createElement('span');
      prefixSpan.style.cssText = 'display:block;width:max-content;margin:0;padding:0;border:0';
      prefixSpan.textContent = content.slice(0, end);
      const charSpan = document.createElement('span');
      charSpan.style.cssText = 'display:block;width:max-content;margin:0;padding:0;border:0';
      charSpan.textContent = letter;
      probe.append(prefixSpan, charSpan);
    }

    textNode.before(marker);
    parent.append(probe);
    const baseLeft = marker.getBoundingClientRect().left;
    const widths = Array.from(probe.children, (child) => child.getBoundingClientRect().width);
    marker.remove();
    probe.remove();

    graphemes.forEach((_, idx) => {
      positions.push(baseLeft + widths[2 * idx] - widths[2 * idx + 1]);
    });
  }
  return positions;
}

/** Applies optical kerning deltas (`Ht`/`wl`) to split character spans. */
function applyOpticalKerning(chars: HTMLElement[], opticalLefts: number[]): void {
  if (chars.length !== opticalLefts.length || chars.length === 0) return;
  const actualLefts = chars.map((el) => el.getBoundingClientRect().left);
  const fontSizes = chars.map((el) => parseFloat(getComputedStyle(el).fontSize) || 16);
  chars.forEach((el, idx) => {
    const next = chars[idx + 1];
    if (!next || next.parentElement !== el.parentElement) return;
    const delta = opticalLefts[idx + 1] - opticalLefts[idx] - (actualLefts[idx + 1] - actualLefts[idx]);
    if (Math.abs(delta) > 0.01) {
      el.style.marginRight = `${delta / fontSizes[idx]}em`;
    }
  });
}

export interface PriceRollProps {
  value: number;
  prefix?: string;
  className?: string;
}

export function PriceRoll({ value, prefix = '$', className = '' }: PriceRollProps) {
  const [shown, setShown] = useState(value);
  const [bounds, setBounds] = useState<[number, number]>([value, value]);
  const currentRef = useRef(value);
  const tweenRef = useRef<gsap.core.Tween | null>(null);

  useEffect(() => {
    if (currentRef.current === value) return;
    tweenRef.current?.kill();

    const lo = Math.min(currentRef.current, value);
    const hi = Math.max(currentRef.current, value);
    setBounds([lo, hi]);

    if (prefersReducedMotion()) {
      currentRef.current = value;
      setShown(value);
      return;
    }

    const proxy = { v: currentRef.current };
    tweenRef.current = gsap.to(proxy, {
      v: value,
      duration: 1.1,
      ease: springEase(0.5),
      onUpdate: () => {
        currentRef.current = proxy.v;
        setShown(proxy.v);
      },
      onComplete: () => {
        currentRef.current = value;
        setShown(value);
      },
    });

    return () => {
      tweenRef.current?.kill();
    };
  }, [value]);

  const figures = useMemo(() => {
    const raw = Math.max(0, shown);
    const bounded = Math.min(bounds[1], Math.max(bounds[0], raw));
    const count = Math.max(digitCount(bounded), digitCount(value));

    return Array.from({ length: count }, (_, idx) => {
      const place = count - 1 - idx;
      const source = place === 0 ? raw : bounded;
      const scaled = source / 10 ** place;
      const carry = place === 0 ? scaled % 1 : Math.max(0, ((source / 10 ** (place - 1)) % 10) - 9);
      return {
        at: (Math.floor(scaled) % 10) + carry,
        seen: place === 0 || source >= 10 ** place - 1,
      };
    });
  }, [shown, bounds, value]);

  return (
    <span className={`price-roll${className ? ` ${className}` : ''}`}>
      <span className="sr-only">
        {prefix}
        {value}
      </span>
      <span className="price-roll__prefix" aria-hidden="true">
        {prefix}
      </span>
      {figures.map((fig, idx) => (
        <span
          key={idx}
          className={`price-roll__figure${fig.seen ? '' : ' is-gone'}`}
          aria-hidden="true"
        >
          <span
            className="price-roll__strip"
            style={{ transform: `translateY(${(-fig.at).toFixed(4)}em)` }}
          >
            {ODOMETER_DIGITS.map((digit, dIdx) => (
              <span key={dIdx} className="price-roll__digit">
                {digit}
              </span>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}

interface TextRollRow {
  id: number;
  text: string;
  state: 'rest' | 'coming' | 'up' | 'down';
  from: 'below' | 'above';
}

const TEXT_ROLL_CONFIG = {
  stagger: 0.025,
  come: { duration: 0.7, ease: 'back.out(1.7)' },
  go: { duration: 0.45, ease: 'power3.out' },
  away: 135,
  stretch: 1.3,
  fontTimeoutMs: 1500,
} as const;

export interface TextRollProps {
  text: string;
  className?: string;
}

export function TextRoll({ text, className = '' }: TextRollProps) {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const nextIdRef = useRef(1);
  const [rows, setRows] = useState<TextRollRow[]>(() => [
    { id: 0, text, state: 'rest', from: 'below' },
  ]);
  const rowsRef = useRef<TextRollRow[]>(rows);
  rowsRef.current = rows;

  const getChars = (rowId: number): HTMLElement[] =>
    Array.from(boxRef.current?.querySelectorAll<HTMLElement>(`[data-row="${rowId}"] .text-roll__char`) ?? []);

  const kernRow = (row: TextRollRow) => {
    const rowEl = boxRef.current?.querySelector<HTMLElement>(`[data-row="${row.id}"]`);
    if (!rowEl) return;
    const probe = document.createElement('span');
    probe.textContent = row.text;
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
    rowEl.append(probe);
    const lefts = measureOpticalLefts(probe);
    probe.remove();
    applyOpticalKerning(getChars(row.id), lefts);
  };

  useEffect(() => {
    let cancelled = false;
    const readyPromise =
      typeof document !== 'undefined' && document.fonts
        ? Promise.race([
            document.fonts.ready,
            new Promise<void>((resolve) => setTimeout(resolve, TEXT_ROLL_CONFIG.fontTimeoutMs)),
          ])
        : Promise.resolve();

    readyPromise.then(() => {
      if (cancelled) return;
      for (const row of rowsRef.current) {
        kernRow(row);
      }
    });

    return () => {
      cancelled = true;
      const allChars = boxRef.current?.querySelectorAll('.text-roll__char');
      if (allChars && allChars.length) gsap.killTweensOf(allChars);
    };
  }, []);

  const prevTextRef = useRef(text);

  useEffect(() => {
    if (prevTextRef.current === text) return;
    prevTextRef.current = text;

    const animateRow = (
      row: TextRollRow,
      chars: HTMLElement[],
      vars: gsap.TweenVars,
      stagger: number
    ) => {
      const cfg = row.state === 'coming' ? TEXT_ROLL_CONFIG.come : TEXT_ROLL_CONFIG.go;
      gsap.to(chars, {
        ...vars,
        duration: cfg.duration,
        ease: cfg.ease,
        stagger,
        overwrite: true,
        onComplete: () => {
          if (row.state === 'coming') {
            row.state = 'rest';
          } else {
            setRows((prev) => prev.filter((item) => item.id !== row.id));
          }
        },
      });
    };

    if (prefersReducedMotion()) {
      const fresh: TextRollRow = {
        id: nextIdRef.current++,
        text,
        state: 'rest',
        from: 'below',
      };
      setRows([fresh]);
      requestAnimationFrame(() => kernRow(fresh));
      return;
    }

    const existing = rowsRef.current.find((item) => item.text === text);

    for (const row of rowsRef.current) {
      if (row === existing || (row.state !== 'rest' && row.state !== 'coming')) continue;
      const wasRest = row.state === 'rest';
      row.state = wasRest || row.from === 'above' ? 'up' : 'down';
      const goingUp = row.state === 'up';
      const chars = getChars(row.id);
      gsap.set(chars, { transformOrigin: goingUp ? '50% 100%' : '50% 0%' });
      animateRow(
        row,
        chars,
        {
          yPercent: goingUp ? -TEXT_ROLL_CONFIG.away : TEXT_ROLL_CONFIG.away,
          scaleY: TEXT_ROLL_CONFIG.stretch,
        },
        wasRest ? TEXT_ROLL_CONFIG.stagger : 0
      );
    }

    if (existing) {
      existing.from = existing.state === 'up' ? 'above' : 'below';
      existing.state = 'coming';
      animateRow(existing, getChars(existing.id), { yPercent: 0, scaleY: 1 }, 0);
      return;
    }

    const incoming: TextRollRow = {
      id: nextIdRef.current++,
      text,
      state: 'coming',
      from: 'below',
    };
    setRows((prev) => [...prev, incoming]);

    requestAnimationFrame(() => {
      kernRow(incoming);
      const chars = getChars(incoming.id);
      gsap.set(chars, {
        yPercent: TEXT_ROLL_CONFIG.away,
        scaleY: TEXT_ROLL_CONFIG.stretch,
        transformOrigin: '50% 0%',
      });
      animateRow(incoming, chars, { yPercent: 0, scaleY: 1 }, TEXT_ROLL_CONFIG.stagger);
    });
  }, [text]);

  return (
    <span ref={boxRef} className={`text-roll${className ? ` ${className}` : ''}`}>
      <span className="sr-only">{text}</span>
      {rows.map((row) => (
        <span key={row.id} className="text-roll__line" data-row={row.id} aria-hidden="true">
          {segmentGraphemes(row.text).map((ch, idx) =>
            ch.trim() ? (
              <span key={idx} className="text-roll__char">
                {ch}
              </span>
            ) : (
              <React.Fragment key={idx}>{ch}</React.Fragment>
            )
          )}
        </span>
      ))}
    </span>
  );
}

export interface PricingSectionProps {
  onNavigate?: (href: string) => void;
}

export function PricingSection({ onNavigate }: PricingSectionProps) {
  const [billing, setBilling] = useState<BillingPeriod>('month');
  const periodIdx = billing === 'year' ? 1 : 0;

  const getPlanHref = (plan: PricingPlan): string => {
    if (plan.opens === 'signin') return `${APP_URL}/?signin`;
    if (plan.opens === 'upgrade') return `${APP_URL}/?upgrade=${billing}`;
    return APP_URL;
  };

  return (
    <section id="pricing" className="pricing" aria-labelledby="pricing-title">
      <div className="pricing__header">
        <div className="pricing__heading">
          <h2 id="pricing-title" className="pricing__title">
            Try the whole editor before we ask for your email
          </h2>
          <p className="pricing__lead">
            No card required. Make something first. Decide what you need later.
          </p>
        </div>
        <AppSwitch
          options={BILLING_OPTIONS}
          value={billing}
          interactive
          ariaLabel="Billing period"
          onChange={(val) => setBilling(val as BillingPeriod)}
        />
      </div>

      <ul className="pricing__plans">
        {PRICING_PLANS.map((plan) => (
          <li key={plan.name} className={`pricing__plan${plan.pro ? ' is-pro' : ''}`}>
            <div className="pricing__body">
              <div className="pricing__top">
                <span className="pricing__name">{plan.name}</span>
                <h3 className="pricing__claim">{plan.title}</h3>
              </div>
              <div className="pricing__price">
                <div className="pricing__amount">
                  <PriceRoll className="pricing__figure" value={plan.price[periodIdx]} />
                  {plan.pro && <span className="pricing__per">/ month</span>}
                </div>
                <TextRoll className="pricing__note" text={plan.note[periodIdx]} />
              </div>
              <ul className="pricing__features">
                {plan.features.map((feat) => (
                  <li key={feat} className="pricing__feature">
                    {feat}
                  </li>
                ))}
              </ul>
            </div>
            <AppButton
              className="pricing__action"
              kind={plan.pro ? 'primary' : 'secondary'}
              size="l"
              href={getPlanHref(plan)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {plan.action}
            </AppButton>
          </li>
        ))}
      </ul>

      <p className="pricing__fine">
        Prices in USD. Taxes may apply at checkout. Payments are handled by Creem, our Merchant of
        Record.{' '}
        <a
          href="/legal/refunds"
          className="pricing__refund"
          onClick={(e) => {
            if (onNavigate) {
              e.preventDefault();
              onNavigate('/legal/refunds');
            }
          }}
        >
          Full refund within 14 days of a first payment
        </a>
        .
      </p>
    </section>
  );
}
