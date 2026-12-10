import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import type {
  CustomizationStepItem,
  CustomizationSwatch,
  Rect,
  StoryController,
  StorySceneStatus,
} from '../../types/story';
import { clamp, quintic, rangeProgress, softCap } from '../../engine/math';
import {
  BOUNDARY_DISTORTION_END,
  CUSTOMIZATION_LAYOUT,
  CUSTOMIZATION_STEPS_IN,
  agentsProgressToCustomStep,
  computeCustomizationLayoutRects,
  computeCustomizationState,
  getCustomizationSwatchTargetOffset,
  interpolatePanelAnchor,
} from '../../engine/timeline';
import { AppRuler } from '../ui';
import { createRevealController } from './HeroSection';

const STEPS: readonly CustomizationStepItem[] = [
  {
    index: 0,
    number: '01',
    title: 'Swap the media',
    text: 'Drop in your pictures or clips. The movement stays as it is.',
  },
  {
    index: 1,
    number: '02',
    title: 'Add type',
    text: 'Titles or a logo in any of 1,900+ fonts, animated in and out.',
  },
  {
    index: 2,
    number: '03',
    title: 'Change the background',
    text: 'A solid fill, a gradient or your own picture behind the cards.',
  },
  {
    index: 3,
    number: '04',
    title: 'Stack shots',
    text: 'Chain presets into one film, joined by ten kinds of transition.',
  },
];

const SWATCHES: readonly CustomizationSwatch[] = ['black', 'cream', 'purple', 'red'];

const TIMELINE_CLIPS = [
  {
    names: ['Deck', 'Marquee'] as const,
    length: '6.00s',
    pictures: [9, 1, 2, 3] as const,
    comes: [-0.4, -0.05] as const,
  },
  {
    names: ['Bloom'] as const,
    length: '5.20s',
    pictures: [8, 4, 6, 2] as const,
    comes: [3.3, 3.55] as const,
  },
  {
    names: ['Wall'] as const,
    length: '8.00s',
    pictures: [5, 7, 3, 1] as const,
    comes: [4.45, 4.75] as const,
  },
] as const;

const TYPE_IN: readonly [number, number] = [1.3, 1.75];
const TYPE_OUT: readonly [number, number] = [4, 4.3];
const STEPS_OUT: readonly [number, number] = [4, 4.5];
const MORE_IN: readonly [number, number] = [4.5, 5.9];
const MORE_OUT: readonly [number, number] = [6.2, 6.95];
const LABEL_SWITCH_STEP = (CUSTOMIZATION_LAYOUT.lays[0] + CUSTOMIZATION_LAYOUT.lays[1]) / 2;
const CLICK_EPS = 0.03;
const SPRING_OMEGA = 9;
const MASK_FADE_PX = 80;

function px(val: number): string {
  return `${val.toFixed(2)}px`;
}

function rectCss(r: Rect): string {
  return `left:${px(r.left)};top:${px(r.top)};width:${px(r.width)};height:${px(r.height)};`;
}

function offsetRect(el: HTMLElement): Rect {
  return {
    left: el.offsetLeft,
    top: el.offsetTop,
    width: el.offsetWidth,
    height: el.offsetHeight,
  };
}

export interface CustomizationSectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
}

export function CustomizationSection({ controller, sceneStatus }: CustomizationSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const laterRef = useRef<HTMLDivElement | null>(null);
  const pictureRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const typeRef = useRef<HTMLDivElement | null>(null);
  const darkRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const stepsRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);
  const headlineRef = useRef<HTMLHeadingElement | null>(null);
  const ringRef = useRef<HTMLSpanElement | null>(null);
  const clipLabel0Ref = useRef<HTMLSpanElement | null>(null);

  const [activeStep, setActiveStep] = useState(0);
  const [rulerState, setRulerState] = useState<{ position: number; active: boolean }>({
    position: 0,
    active: false,
  });

  useEffect(() => {
    const root = rootRef.current;
    const panelEl = panelRef.current;
    const laterEl = laterRef.current;
    const stepsEl = stepsRef.current;
    const viewEl = viewRef.current;
    const listEl = listRef.current;
    const headlineEl = headlineRef.current;
    if (!root || !panelEl || !laterEl || !stepsEl || !viewEl || !listEl || !headlineEl) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const styleCache = new WeakMap<HTMLElement, string>();
    const setCss = (el: HTMLElement | null, cssText: string) => {
      if (!el) return;
      if (styleCache.get(el) !== cssText) {
        styleCache.set(el, cssText);
        el.style.cssText = cssText;
      }
    };

    const panelBox: Rect = { left: 0, top: 0, width: 0, height: 0 };
    const laterBox: Rect = { left: 0, top: 0, width: 0, height: 0 };
    const viewport = { width: 0, height: 0 };

    const listMetrics = {
      tops: [] as number[],
      heights: [] as number[],
      listHeight: 0,
      viewHeight: 0,
      unit: 1,
    };

    let snappedStep = 0;
    let lastActiveStepState = 0;
    const spring = { place: 0, pace: 0 };
    let cachedListTransform = '';
    let cachedFadeKey = '';
    const cachedStepOpacities: string[] = [];
    let cachedStageBase = '';
    let lastClipLabelIdx = 0;
    let lastRulerPos = -1;
    let lastRulerActive = false;

    const initialHeights = controller.getFrame().heights;
    const initialState = computeCustomizationState(initialHeights, 0);
    snappedStep = initialState.activeStep;
    spring.place = snappedStep;

    const evalStepsVis = (comes: number, step: number) =>
      rangeProgress(comes, CUSTOMIZATION_STEPS_IN) * (1 - rangeProgress(step, STEPS_OUT));
    const evalTypeVis = (step: number) =>
      rangeProgress(step, TYPE_IN) * (1 - rangeProgress(step, TYPE_OUT));
    const evalMoreVis = (step: number) =>
      rangeProgress(step, MORE_IN) * (1 - rangeProgress(step, MORE_OUT));

    const stepsReveal = createRevealController(
      stepsEl,
      evalStepsVis(initialState.comes, initialState.step)
    );
    const typeReveal = typeRef.current
      ? createRevealController(typeRef.current, evalTypeVis(initialState.step))
      : null;
    const darkReveal = darkRef.current
      ? createRevealController(darkRef.current, evalTypeVis(initialState.step))
      : null;
    const headlineReveal = createRevealController(headlineEl, evalMoreVis(initialState.step), {
      scatter: true,
    });

    const interpolateTop = (pos: number): number => {
      if (!listMetrics.tops.length) return 0;
      const i = clamp(Math.floor(pos), 0, listMetrics.tops.length - 1);
      const next = Math.min(listMetrics.tops.length - 1, i + 1);
      return listMetrics.tops[i] + (listMetrics.tops[next] - listMetrics.tops[i]) * (pos - i);
    };

    const edgeOverlap = (edge: number): number => {
      for (let i = 0; i < listMetrics.tops.length; i++) {
        const top = listMetrics.tops[i];
        const bottom = top + listMetrics.heights[i];
        if (top < edge && edge < bottom) {
          return Math.min(edge - top, bottom - edge);
        }
      }
      return 0;
    };

    const paintSteps = () => {
      if (!listMetrics.tops.length) return;
      const { place } = spring;
      const maxScroll = listMetrics.listHeight - listMetrics.viewHeight;
      const lastTop = listMetrics.tops[listMetrics.tops.length - 1];
      const maxBeforeLimit = Math.max(0, ...listMetrics.tops.filter((t) => t < maxScroll));
      const halfSpacing = (lastTop - listMetrics.tops[0]) / Math.max(1, listMetrics.tops.length - 1) / 2;
      const margin = Math.max(0, Math.min(halfSpacing, maxScroll - maxBeforeLimit, lastTop - maxScroll));
      const scrollY = Math.max(0, softCap(interpolateTop(place), maxScroll, margin));

      const tx = scrollY > 0 ? `translateY(${(-scrollY).toFixed(2)}px)` : '';
      if (tx !== cachedListTransform) {
        cachedListTransform = tx;
        listEl.style.transform = tx;
      }

      const fadeMax = MASK_FADE_PX * listMetrics.unit;
      const fadeTop = Math.min(fadeMax, edgeOverlap(scrollY));
      const fadeBottom = Math.min(fadeMax, edgeOverlap(scrollY + listMetrics.viewHeight));
      const fadeKey = `${fadeTop.toFixed(1)} ${fadeBottom.toFixed(1)}`;
      if (fadeKey !== cachedFadeKey) {
        cachedFadeKey = fadeKey;
        viewEl.style.setProperty('--fade-top', `${fadeTop.toFixed(1)}px`);
        viewEl.style.setProperty('--fade-bottom', `${fadeBottom.toFixed(1)}px`);
      }

      const items = listEl.querySelectorAll<HTMLElement>('.customization__step');
      items.forEach((item, idx) => {
        const op = (1 - 0.3 * Math.min(1, Math.abs(idx - place))).toFixed(3);
        if (cachedStepOpacities[idx] !== op) {
          cachedStepOpacities[idx] = op;
          item.style.opacity = op;
        }
      });
    };

    const isOnScreen = (r: Rect): boolean =>
      r.left < viewport.width &&
      r.top < viewport.height &&
      r.left + r.width > 0 &&
      r.top + r.height > 0;

    const paintOverlay = (heights: number) => {
      if (!viewport.width) return;

      const state = computeCustomizationState(heights, snappedStep);
      snappedStep = state.activeStep;
      const { comes, step, swatchProgress } = state;

      if (snappedStep !== lastActiveStepState) {
        lastActiveStepState = snappedStep;
        setActiveStep(snappedStep);
      }

      const stepsVis = evalStepsVis(comes, step);
      const typeVis = evalTypeVis(step);
      const moreVis = evalMoreVis(step);

      stepsReveal.setTarget(stepsVis);
      typeReveal?.setTarget(typeVis);
      darkReveal?.setTarget(typeVis);
      headlineReveal.setTarget(moreVis);

      const rulerActive = stepsVis > 0.001;
      const rulerPos = clamp(step / STEPS.length, 0, 1);
      if (
        rulerActive !== lastRulerActive ||
        (rulerActive && Math.abs(rulerPos - lastRulerPos) > 0.004)
      ) {
        lastRulerActive = rulerActive;
        lastRulerPos = rulerPos;
        setRulerState({ position: rulerPos, active: rulerActive });
      }

      setCss(
        ringRef.current,
        `transform:translateX(calc(${swatchProgress.toFixed(4)} * (var(--swatch) + var(--swatch-gap))));`
      );

      const anchor = interpolatePanelAnchor(panelBox, laterBox, step);
      if (pictureRef.current) {
        setCss(pictureRef.current, `${rectCss(anchor)}--rounded:${px((anchor.width * 20) / 755)};`);
      }

      if (sceneStatus === 'failed') {
        const vis = comes > 0 && heights < BOUNDARY_DISTORTION_END ? 'visible' : '';
        if (root.style.visibility !== vis) root.style.visibility = vis;
        return;
      }

      const rootVis = comes > 0 && heights < BOUNDARY_DISTORTION_END ? 'visible' : '';
      if (root.style.visibility !== rootVis) {
        root.style.visibility = rootVis;
      }

      const projected = computeCustomizationLayoutRects(viewport, anchor, comes, step);
      const panelVis = comes > 0 ? 'visible' : 'hidden';
      setCss(panelEl, `visibility:${panelVis};`);

      const pastDistortion = heights >= BOUNDARY_DISTORTION_END;
      if (!pastDistortion || !cachedStageBase) {
        cachedStageBase = `${rectCss(projected.stage)}--size:${px(projected.stage.width * 0.13)};`;
      }
      setCss(
        canvasRef.current,
        `${cachedStageBase}${typeVis > 0 && !pastDistortion ? '' : 'visibility:hidden;'}`
      );

      const wipeCream = quintic(rangeProgress(step, CUSTOMIZATION_LAYOUT.backs[0]));
      const wipePurple = quintic(rangeProgress(step, CUSTOMIZATION_LAYOUT.backs[1]));
      const clipPath = `inset(${((1 - wipeCream) * 100).toFixed(3)}% 0 ${(wipePurple * 100).toFixed(3)}% 0)`;
      if (darkRef.current && darkRef.current.style.clipPath !== clipPath) {
        darkRef.current.style.clipPath = clipPath;
      }

      const showTimeline =
        isOnScreen(projected.track) &&
        step < agentsProgressToCustomStep(CUSTOMIZATION_LAYOUT.agents.moves);
      setCss(
        timelineRef.current,
        showTimeline
          ? `${rectCss(projected.panel)}visibility:${panelVis};--rounded:${px((projected.panel.width * 20) / 755)};`
          : 'display:none;'
      );

      if (pastDistortion && !showTimeline) return;

      const relTrack: Rect = {
        ...projected.track,
        left: projected.track.left - projected.panel.left,
        top: projected.track.top - projected.panel.top,
      };
      setCss(trackRef.current, `${rectCss(relTrack)}--track:${px(projected.track.height)};`);

      const clipWeights = TIMELINE_CLIPS.map((clip) => quintic(rangeProgress(step, clip.comes)));
      const weightSum = Math.max(1, clipWeights.reduce((acc, w) => acc + w, 0));
      const clipEls = trackRef.current?.querySelectorAll<HTMLElement>('.customization__clip') ?? [];
      let accum = 0;
      clipEls.forEach((clipEl, idx) => {
        const w = clipWeights[idx] ?? 0;
        const leftPct = (accum / weightSum) * 100;
        const widthPct = (w / weightSum) * 100;
        accum += w;
        setCss(
          clipEl,
          `left:${leftPct.toFixed(3)}%;width:${widthPct.toFixed(3)}%;visibility:${w > 0 ? 'visible' : 'hidden'};`
        );
      });

      const nextLabelIdx = step < LABEL_SWITCH_STEP ? 0 : 1;
      if (nextLabelIdx !== lastClipLabelIdx && clipLabel0Ref.current) {
        lastClipLabelIdx = nextLabelIdx;
        clipLabel0Ref.current.textContent = TIMELINE_CLIPS[0].names[nextLabelIdx];
      }
    };

    const measure = () => {
      const items = Array.from(listEl.querySelectorAll<HTMLElement>('.customization__step'));
      listMetrics.tops = items.map((el) => el.offsetTop);
      listMetrics.heights = items.map((el) => el.offsetHeight);
      listMetrics.listHeight = listEl.offsetHeight;
      listMetrics.viewHeight = viewEl.clientHeight;
      listMetrics.unit = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

      root.style.setProperty('--panel', `${panelEl.offsetWidth}px`);
      Object.assign(panelBox, offsetRect(panelEl));
      Object.assign(laterBox, offsetRect(laterEl));
      viewport.width = root.clientWidth;
      viewport.height = root.clientHeight;
      cachedStageBase = '';

      paintSteps();
      paintOverlay(controller.getFrame().heights);
    };

    const tickSpring = (_time: number, deltaMs: number) => {
      if (spring.place === snappedStep && spring.pace === 0) return;
      if (reducedMotion) {
        spring.place = snappedStep;
        spring.pace = 0;
      } else {
        const dt = Math.min(0.1, deltaMs / 1000);
        const diff = spring.place - snappedStep;
        const velTerm = spring.pace + SPRING_OMEGA * diff;
        const decay = Math.exp(-SPRING_OMEGA * dt);
        spring.place = snappedStep + (diff + velTerm * dt) * decay;
        spring.pace = (spring.pace - SPRING_OMEGA * velTerm * dt) * decay;
        if (Math.abs(spring.place - snappedStep) < 1e-4 && Math.abs(spring.pace) < 0.001) {
          spring.place = snappedStep;
          spring.pace = 0;
        }
      }
      paintSteps();
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    gsap.ticker.add(tickSpring);

    const unsubscribe = controller.subscribe((frame) => {
      paintOverlay(frame.heights);
    });

    return () => {
      unsubscribe();
      ro?.disconnect();
      gsap.ticker.remove(tickSpring);
      stepsReveal.destroy();
      typeReveal?.destroy();
      darkReveal?.destroy();
      headlineReveal.destroy();
    };
  }, [controller, sceneStatus]);

  return (
    <section id="how-it-works" ref={rootRef} className="customization" aria-labelledby="customization-title">
      <h2 id="customization-title" className="sr-only">
        Make it your own in the editor
      </h2>

      <div ref={panelRef} className="customization__panel" data-story="panel" aria-hidden="true" />
      <div ref={laterRef} className="customization__later" data-story="panel-later" aria-hidden="true" />

      {sceneStatus === 'failed' ? (
        <img
          ref={pictureRef}
          className="customization__picture"
          src="/customization/panel-still.webp"
          width={2016}
          height={1864}
          alt=""
          decoding="async"
        />
      ) : (
        <>
          <div ref={canvasRef} className="customization__canvas" aria-hidden="true">
            <div ref={typeRef} className="customization__words">
              <p className="customization__type" data-reveal="heading">
                New season
              </p>
            </div>
            <div ref={darkRef} className="customization__words">
              <p className="customization__type customization__type--dark" data-reveal="heading">
                New season
              </p>
            </div>
          </div>

          <div ref={timelineRef} className="customization__timeline" aria-hidden="true">
            <div ref={trackRef} className="customization__track">
              {TIMELINE_CLIPS.map((clip, clipIdx) => (
                <div key={clip.names[0]} className="customization__clip">
                  {clip.pictures.map((pic, pIdx) => (
                    <img
                      key={pIdx}
                      className="customization__frame"
                      src={`/pictures/${pic}.webp`}
                      alt=""
                      decoding="async"
                    />
                  ))}
                  <span
                    ref={clipIdx === 0 ? clipLabel0Ref : undefined}
                    className="customization__label"
                  >
                    {clip.names[0]}
                  </span>
                  <span className="customization__length">{clip.length}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <div ref={stepsRef} className="customization__steps">
        <AppRuler
          className="customization__ruler"
          position={rulerState.position}
          active={rulerState.active}
        />
        <div ref={viewRef} className="customization__view">
          <ol ref={listRef} className="customization__list">
            {STEPS.map((stepItem, idx) => (
              <li
                key={stepItem.number}
                className="customization__step"
                aria-current={idx === activeStep ? 'true' : undefined}
              >
                <button
                  type="button"
                  className="customization__pick"
                  onClick={() => controller.scrollToCustomizationStep(idx + CLICK_EPS)}
                >
                  <span className="customization__index" data-reveal="block">
                    <span className="customization__number">{stepItem.number}</span>
                  </span>
                  <span className="customization__copy">
                    <span className="customization__name" data-reveal="text">
                      {stepItem.title}
                    </span>
                    <span className="customization__text" data-reveal="text">
                      {stepItem.text}
                    </span>
                  </span>
                </button>

                {idx === 2 && (
                  <span className="customization__swatches" data-reveal="block">
                    <span className="customization__colours">
                      {SWATCHES.map((swatch, sIdx) => (
                        <button
                          key={swatch}
                          type="button"
                          className="customization__swatch"
                          aria-label={`${swatch[0].toUpperCase()}${swatch.slice(1)} background`}
                          style={{ backgroundImage: `url(/customization/${swatch}.webp)` }}
                          onClick={() =>
                            controller.scrollToCustomizationStep(
                              getCustomizationSwatchTargetOffset(sIdx)
                            )
                          }
                        />
                      ))}
                      <span ref={ringRef} className="customization__ring" />
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>

      <h2 ref={headlineRef} className="customization__more">
        <span className="customization__line" data-reveal="heading">
          <span
            className="customization__arrow"
            data-reveal-whole=""
            data-reveal-lead=""
            aria-hidden="true"
          >
            →
          </span>{' '}
          Start from{' '}
        </span>
        <span className="customization__line customization__line--in" data-reveal="heading">
          something
          <br />
          finished{' '}
        </span>
        <span className="customization__line customization__line--right" data-reveal="heading">
          then
          <br />
          make it{' '}
        </span>
        <span className="customization__line customization__line--end" data-reveal="heading">
          unmistakably
          <br />
          (yours)
        </span>
      </h2>
    </section>
  );
}
