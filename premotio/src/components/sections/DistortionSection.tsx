import { useEffect, useRef, useState } from 'react';
import type { StoryController, StorySceneStatus } from '../../types/story';
import { hermite, rangeProgress } from '../../engine/math';
import {
  DISTORTION_CONFIG,
  DISTORTION_MODES_ORDER,
  computeDistortionState,
} from '../../engine/timeline';
import { AppSwitch } from '../ui';
import { createRevealController } from './HeroSection';

const MODE_LABELS: Record<string, string> = {
  off: 'Off',
  flare: 'Flare',
  prism: 'Prism',
  bend: 'Bend',
};

const DISTORTION_OPTIONS = DISTORTION_MODES_ORDER.map((mode) => ({
  value: mode,
  label: MODE_LABELS[mode] ?? mode,
}));

const WORDS_IN: readonly [number, number] = [0.12, 0.32];
const CONTROLS_IN: readonly [number, number] = [0.2, 0.32];
const MAX_AMOUNT = DISTORTION_CONFIG.maxAmount;

export interface DistortionSectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
}

export function DistortionSection({ controller, sceneStatus }: DistortionSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const wordsRef = useRef<HTMLDivElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const meterRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const valueRef = useRef<HTMLSpanElement | null>(null);

  const [switchIndex, setSwitchIndex] = useState(0);

  useEffect(() => {
    const root = rootRef.current;
    const words = wordsRef.current;
    if (!root || !words) return;

    const styleCache = new WeakMap<HTMLElement, string>();
    const setCss = (el: HTMLElement | null, cssText: string) => {
      if (!el) return;
      if (styleCache.get(el) !== cssText) {
        styleCache.set(el, cssText);
        el.style.cssText = cssText;
      }
    };

    let lastAmountText = '';
    let lastSwitchVal = -1;

    const initialState = computeDistortionState(controller.getFrame().heights);
    const reveal = createRevealController(
      words,
      rangeProgress(initialState.progress, WORDS_IN) * (1 - initialState.lightens)
    );

    const paint = (heights: number) => {
      const dist = computeDistortionState(heights);
      const visible = dist.progress > 0 && dist.lightens < 1;

      setCss(root, `visibility:${visible ? 'visible' : 'hidden'};`);
      reveal.setTarget(rangeProgress(dist.progress, WORDS_IN) * (1 - dist.lightens));

      if (scrimRef.current) {
        const scrimOp = rangeProgress(dist.progress, DISTORTION_CONFIG.dark) * (1 - dist.lightens);
        setCss(scrimRef.current, `opacity:${scrimOp.toFixed(3)};`);
      }

      const tIn = hermite(rangeProgress(dist.progress, CONTROLS_IN));
      const tOut = hermite(dist.lightens);
      setCss(
        controlsRef.current,
        `opacity:${(tIn * (1 - tOut)).toFixed(3)};transform:translateY(${((1 - tIn) * 60 - tOut * 40).toFixed(2)}%);`
      );

      const full = Math.min(1, dist.amount / MAX_AMOUNT);
      setCss(fillRef.current, `--full:${full.toFixed(4)};`);

      const rounded = Math.round(dist.amount);
      const text = `${rounded}%`;
      if (text !== lastAmountText) {
        lastAmountText = text;
        if (valueRef.current) valueRef.current.textContent = text;
        if (meterRef.current) meterRef.current.setAttribute('aria-valuenow', String(rounded));
      }

      if (visible && Math.abs(dist.mode - lastSwitchVal) > 0.002) {
        lastSwitchVal = dist.mode;
        setSwitchIndex(dist.mode);
      }
    };

    paint(controller.getFrame().heights);
    const unsubscribe = controller.subscribe((frame) => paint(frame.heights));

    return () => {
      unsubscribe();
      reveal.destroy();
    };
  }, [controller]);

  return (
    <section ref={rootRef} className="distortion" aria-labelledby="distortion-title">
      {sceneStatus === 'failed' && (
        <div ref={scrimRef} className="distortion__scrim" aria-hidden="true" />
      )}
      <div ref={wordsRef} className="distortion__words">
        <h2 id="distortion-title" className="distortion__title" data-reveal="heading">
          Distort
          <br />
          anything
        </h2>
        <div ref={controlsRef} className="distortion__controls">
          <AppSwitch options={DISTORTION_OPTIONS} continuousIndex={switchIndex} size="l" />
          <div
            ref={meterRef}
            className="distortion__amount"
            role="meter"
            aria-valuenow={0}
            aria-valuemin={0}
            aria-valuemax={MAX_AMOUNT}
            aria-label="Amount"
          >
            <span ref={fillRef} className="distortion__fill" aria-hidden="true" />
            <span className="distortion__label">Amount</span>
            <span ref={valueRef} className="distortion__value">
              0%
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
