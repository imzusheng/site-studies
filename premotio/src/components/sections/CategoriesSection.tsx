import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import type { StoryController, StorySceneStatus } from '../../types/story';
import { clamp, hermite, rangeProgress } from '../../engine/math';
import {
  CATEGORIES_ITEMS,
  CATEGORIES_WORDS_TIMING,
  SHORTCUT_WORDS_TIMING,
  computeShortcutProgress,
} from '../../engine/timeline';
import { AppRuler } from '../ui';
import {
  applyOpticalPositions,
  createRevealController,
  measureOpticalPositions,
} from './HeroSection';

const FALLBACK_LAYOUTS = {
  d: {
    field: [762, 684.5] as const,
    cards: [
      [295, 4.5, 110],
      [465, 36.5, 170],
      [672, 0, 90],
      [292, 212, 150],
      [607, 278, 120],
      [0, 443.5, 130],
      [247, 521.5, 100],
      [427, 471.5, 160],
      [662, 550, 90],
    ] as const,
  },
  t: {
    field: [362, 624] as const,
    cards: [
      [134, 5, 68],
      [212, 37, 105],
      [306, 0, 56],
      [133, 212, 93],
      [276, 278, 74],
      [0, 444, 81],
      [112, 522, 62],
      [194, 472, 99],
      [301, 550, 56],
    ] as const,
  },
  p: {
    field: [358, 259] as const,
    cards: [
      [134, 2, 56],
      [210, 16, 88],
      [314, 0, 44],
      [124, 90, 76],
      [302, 102, 56],
      [0, 152, 66],
      [94, 192, 50],
      [210, 150, 82],
      [310, 196, 44],
    ] as const,
  },
};

const FIELD_CSS_VARS = {
  '--d-height': FALLBACK_LAYOUTS.d.field[1],
  '--d-ratio': FALLBACK_LAYOUTS.d.field[0] / FALLBACK_LAYOUTS.d.field[1],
  '--t-height': FALLBACK_LAYOUTS.t.field[1],
  '--t-ratio': FALLBACK_LAYOUTS.t.field[0] / FALLBACK_LAYOUTS.t.field[1],
  '--p-height': FALLBACK_LAYOUTS.p.field[1],
  '--p-ratio': FALLBACK_LAYOUTS.p.field[0] / FALLBACK_LAYOUTS.p.field[1],
} as React.CSSProperties;

const FALLBACK_CARD_STYLES: React.CSSProperties[] = FALLBACK_LAYOUTS.d.cards.map((_, idx) => {
  const style: Record<string, string> = {};
  for (const bp of ['d', 't', 'p'] as const) {
    const [fw, fh] = FALLBACK_LAYOUTS[bp].field;
    const [cx, cy, cw] = FALLBACK_LAYOUTS[bp].cards[idx];
    style[`--${bp}-x`] = `${(cx / fw) * 100}%`;
    style[`--${bp}-y`] = `${(cy / fh) * 100}%`;
    style[`--${bp}-w`] = `${(cw / fw) * 100}%`;
  }
  return style as React.CSSProperties;
});

const SPRING_OMEGA = 9;
const LETTER_SPREAD = 0.2;
const MASK_FADE_PX = 80;

function opacityForDistance(d: number): number {
  return d <= 1 ? 1 - 0.4 * d : Math.max(0.1, 0.7 - 0.1 * d);
}

export interface CategoriesSectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
}

export function CategoriesSection({ controller, sceneStatus }: CategoriesSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowsRef = useRef<HTMLDivElement | null>(null);
  const arrowRef = useRef<HTMLSpanElement | null>(null);
  const stillRef = useRef<HTMLDivElement | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [rulerState, setRulerState] = useState<{ position: number; active: boolean }>({
    position: 0,
    active: false,
  });

  useEffect(() => {
    const root = rootRef.current;
    const list = listRef.current;
    const rows = rowsRef.current;
    const arrow = arrowRef.current;
    if (!root || !list || !rows || !arrow) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const metrics = {
      tops: [] as number[],
      heights: [] as number[],
      room: 0,
      block: 0,
      list: 0,
      listHeight: 0,
      shows: 0,
      height: 0,
      unit: 1,
      drum: false,
    };

    const initial = controller.getFrame();
    const spring = { place: initial.on, pace: 0 };
    let targetOn = initial.on;
    let lastActiveState = initial.on;
    let lastRulerPos = -1;
    let lastRulerActive = false;

    let cachedMask = '';
    const cachedOpacities: string[] = [];
    const cachedLetterTransforms: string[][] = [];
    let letterGroups: HTMLElement[][] = [];
    let kerned = false;

    const getLetters = (): HTMLElement[][] => {
      if (
        !letterGroups.length ||
        letterGroups.some((group) => group.some((el) => !el.isConnected))
      ) {
        letterGroups = Array.from(rows.querySelectorAll<HTMLElement>('.categories__item')).map(
          (item) => Array.from(item.querySelectorAll<HTMLElement>('.categories__letter'))
        );
        kerned = false;
      }

      if (!kerned && typeof document !== 'undefined' && document.fonts?.status === 'loaded') {
        kerned = true;
        for (const group of letterGroups) {
          const first = group[0];
          const sr = first?.closest('.categories__item')?.querySelector('.sr-only');
          if (!first || !sr || first.dataset.kerned || !first.parentElement) continue;
          const probe = document.createElement('span');
          probe.textContent = sr.textContent;
          probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
          first.parentElement.append(probe);
          const optical = measureOpticalPositions(probe);
          probe.remove();
          applyOpticalPositions(group, optical);
          for (const el of group) {
            el.dataset.kerned = '1';
          }
        }
      }
      return letterGroups;
    };

    const topAt = (pos: number): number => {
      if (!metrics.tops.length) return 0;
      const idx = clamp(Math.floor(pos), 0, metrics.tops.length - 1);
      const next = Math.min(metrics.tops.length - 1, idx + 1);
      return metrics.tops[idx] + (metrics.tops[next] - metrics.tops[idx]) * (pos - idx);
    };

    const centerAt = (pos: number): number => topAt(pos) + (metrics.heights[0] ?? 0) / 2;

    const updateMask = (scrollY: number, drumOffset: number) => {
      const fadeMax = MASK_FADE_PX * metrics.unit;
      const [maskTop, maskBottom] = metrics.drum
        ? [0, metrics.listHeight]
        : [scrollY - metrics.list, metrics.height - metrics.list + scrollY];

      const edgeOverlap = (edge: number): number => {
        for (let i = 0; i < metrics.tops.length; i++) {
          const top = metrics.block + drumOffset + metrics.tops[i];
          const bottom = top + metrics.heights[i];
          if (top < edge && edge < bottom) {
            return Math.min(edge - top, bottom - edge);
          }
        }
        return 0;
      };

      const fadeTop = Math.min(fadeMax, edgeOverlap(maskTop));
      const fadeBottom = Math.min(fadeMax, edgeOverlap(maskBottom));
      const key = `${maskTop.toFixed(1)} ${maskBottom.toFixed(1)} ${fadeTop.toFixed(1)} ${fadeBottom.toFixed(1)}`;
      if (key !== cachedMask) {
        cachedMask = key;
        list.style.setProperty('--mask-top', `${maskTop.toFixed(1)}px`);
        list.style.setProperty('--mask-bottom', `${maskBottom.toFixed(1)}px`);
        list.style.setProperty('--fade-top', `${fadeTop.toFixed(1)}px`);
        list.style.setProperty('--fade-bottom', `${fadeBottom.toFixed(1)}px`);
      }
    };

    const paintList = () => {
      if (!metrics.tops.length) return;
      const { place } = spring;
      const groups = getLetters();
      const items = rows.querySelectorAll<HTMLElement>('.categories__item');

      items.forEach((item, idx) => {
        const dist = Math.abs(idx - place);
        const opStr = opacityForDistance(dist).toFixed(3);
        if (cachedOpacities[idx] !== opStr) {
          cachedOpacities[idx] = opStr;
          item.style.opacity = opStr;
        }

        const proximity = Math.max(0, 1 - dist);
        const letters = groups[idx] ?? [];
        const denom = Math.max(1, letters.length - 1);
        const cacheRow = cachedLetterTransforms[idx] ?? (cachedLetterTransforms[idx] = []);
        for (let j = 0; j < letters.length; j++) {
          const shift =
            metrics.room * hermite(proximity * 1.2 - (LETTER_SPREAD * (letters.length - 1 - j)) / denom);
          const tx = shift ? `translateX(${shift.toFixed(2)}px)` : '';
          if (cacheRow[j] !== tx) {
            cacheRow[j] = tx;
            letters[j].style.transform = tx;
          }
        }
      });

      arrow.style.transform = `translateY(${topAt(place).toFixed(2)}px)`;

      if (metrics.drum) {
        const offset = metrics.listHeight / 2 - metrics.block - centerAt(place);
        rows.style.transform = `translateY(${offset.toFixed(2)}px)`;
        list.style.transform = '';
        updateMask(0, offset);
      } else {
        const nextRowBottom =
          metrics.list +
          metrics.block +
          topAt(Math.min(place + 1, metrics.tops.length - 1)) +
          (metrics.heights[0] ?? 0);
        const lastRowBottom =
          metrics.list +
          metrics.block +
          topAt(metrics.tops.length - 1) +
          (metrics.heights[0] ?? 0);
        const overflow = Math.max(0, Math.min(nextRowBottom - metrics.shows, lastRowBottom - metrics.shows));
        list.style.transform = overflow > 0 ? `translateY(${(-overflow).toFixed(2)}px)` : '';
        rows.style.transform = '';
        updateMask(overflow, 0);
      }
    };

    const measure = () => {
      const items = Array.from(rows.querySelectorAll<HTMLElement>('.categories__item'));
      metrics.tops = items.map((el) => el.offsetTop);
      metrics.heights = items.map((el) => el.offsetHeight);
      const cs = getComputedStyle(root);
      metrics.drum = cs.getPropertyValue('--drum').trim() === '1';
      metrics.room = arrow.offsetWidth;
      metrics.block = rows.offsetTop;

      let listTop = 0;
      let cursor: HTMLElement | null = list;
      while (cursor && cursor !== root) {
        listTop += cursor.offsetTop;
        cursor = cursor.offsetParent as HTMLElement | null;
      }
      metrics.list = listTop;
      metrics.listHeight = list.offsetHeight;
      metrics.shows = root.clientHeight - (parseFloat(cs.paddingBottom) || 0);
      metrics.height = root.clientHeight;
      metrics.unit = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
      paintList();
    };

    const evalVisibility = (over: number, heights: number) =>
      Math.min(
        rangeProgress(over, CATEGORIES_WORDS_TIMING.words),
        1 - rangeProgress(computeShortcutProgress(heights), SHORTCUT_WORDS_TIMING.categories)
      );

    const initialVis = evalVisibility(initial.over, initial.heights);
    const reveal = createRevealController(root, initialVis);

    const tickSpring = (_time: number, deltaMs: number) => {
      if (spring.place === targetOn && spring.pace === 0) return;
      if (reducedMotion) {
        spring.place = targetOn;
        spring.pace = 0;
      } else {
        const dt = Math.min(0.1, deltaMs / 1000);
        const diff = spring.place - targetOn;
        const velTerm = spring.pace + SPRING_OMEGA * diff;
        const decay = Math.exp(-SPRING_OMEGA * dt);
        spring.place = targetOn + (diff + velTerm * dt) * decay;
        spring.pace = (spring.pace - SPRING_OMEGA * velTerm * dt) * decay;
        if (Math.abs(spring.place - targetOn) < 1e-4 && Math.abs(spring.pace) < 0.001) {
          spring.place = targetOn;
          spring.pace = 0;
        }
      }
      paintList();
    };

    let alive = true;
    measure();
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(() => {
        if (alive) measure();
      });
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    gsap.ticker.add(tickSpring);

    const handleFrame = (frame: ReturnType<StoryController['getFrame']>) => {
      const vis = evalVisibility(frame.over, frame.heights);
      reveal.setTarget(vis);

      if (stillRef.current) {
        stillRef.current.style.opacity = vis.toFixed(3);
      }

      targetOn = frame.on;
      if (frame.on !== lastActiveState) {
        lastActiveState = frame.on;
        setActiveIndex(frame.on);
      }

      const active = vis > 0.001;
      const ratio = clamp((frame.pick - 0.5) / (CATEGORIES_ITEMS.length - 1), 0, 1);
      if (active !== lastRulerActive || (active && Math.abs(ratio - lastRulerPos) > 0.004)) {
        lastRulerActive = active;
        lastRulerPos = ratio;
        setRulerState({ position: ratio, active });
      }
    };

    handleFrame(initial);
    const unsubscribe = controller.subscribe(handleFrame);

    return () => {
      alive = false;
      unsubscribe();
      ro?.disconnect();
      gsap.ticker.remove(tickSpring);
      reveal.destroy();
    };
  }, [controller]);

  return (
    <section ref={rootRef} className="categories" aria-labelledby="categories-title">
      <h2 id="categories-title" className="sr-only">
        Preset categories
      </h2>
      <div className="container categories__body">
        <div className="categories__cards" style={FIELD_CSS_VARS} aria-hidden="true">
          <div className="categories__field" data-story="categories" />
          {sceneStatus === 'failed' && (
            <div ref={stillRef} className="categories__still">
              {FALLBACK_CARD_STYLES.map((cardStyle, idx) => (
                <img
                  key={idx}
                  className="categories__card"
                  style={cardStyle}
                  src={`/pictures/${idx + 1}.webp`}
                  width={720}
                  height={1053}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              ))}
            </div>
          )}
        </div>

        <div ref={listRef} className="categories__list">
          <AppRuler
            className="categories__ruler"
            position={rulerState.position}
            active={rulerState.active}
          />
          <div ref={rowsRef} className="categories__rows">
            <span ref={arrowRef} className="categories__arrow" data-reveal="block" aria-hidden="true">
              <span>→</span>
            </span>
            <ul className="categories__items">
              {CATEGORIES_ITEMS.map((item, idx) => (
                <li
                  key={item.id}
                  className="categories__item"
                  aria-current={idx === activeIndex ? 'true' : undefined}
                >
                  <button
                    type="button"
                    className="categories__pick"
                    onClick={() => controller.scrollToCategory(idx)}
                  >
                    <span className="sr-only">{item.label}</span>
                    <span className="categories__name" data-reveal="text" aria-hidden="true">
                      {Array.from(item.label).map((ch, cIdx) => (
                        <span key={cIdx} className="categories__letter">
                          {ch}
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
