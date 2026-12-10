import { useEffect, useRef, useState } from 'react';
import type { StoryController, StorySceneStatus } from '../../types/story';
import { rangeProgress } from '../../engine/math';
import { EXPORT_CONFIG, computeExportState } from '../../engine/timeline';
import { AppSwitch } from '../ui';
import { createRevealController } from './HeroSection';

const ASPECT_OPTIONS = ['3:4', '4:5', '9:16', '1:1', '4:3', '16:9'].map((label) => ({
  value: label,
  label,
}));

const RESOLUTION_OPTIONS = ['720p', '1080p', '2K', '4K'].map((label) => ({
  value: label,
  label,
}));

const FPS_OPTIONS = ['24', '25', '30', '60'].map((label) => ({
  value: label,
  label,
}));

const BANDS = ['top', 'bottom', 'left', 'right'] as const;

export interface ExportSectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
}

export function ExportSection({ controller }: ExportSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const wordsRef = useRef<HTMLDivElement | null>(null);
  const shapesRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const lowerRef = useRef<HTMLDivElement | null>(null);

  const [aspectIndex, setAspectIndex] = useState(2);

  useEffect(() => {
    const root = rootRef.current;
    const words = wordsRef.current;
    const shapes = shapesRef.current;
    const controls = controlsRef.current;
    const title = titleRef.current;
    const lower = lowerRef.current;
    if (!root || !words || !shapes || !controls || !title || !lower) return;

    const styleCache = new WeakMap<HTMLElement, string>();
    const setCss = (el: HTMLElement | null, cssText: string) => {
      if (!el) return;
      if (styleCache.get(el) !== cssText) {
        styleCache.set(el, cssText);
        el.style.cssText = cssText;
      }
    };

    const rows = Array.from(controls.querySelectorAll<HTMLElement>('.export__row'));
    let shapesHeight = shapes.offsetHeight;
    let lastAspectIdx = -1;

    const initialFrame = controller.getFrame();
    const initialExp = computeExportState(initialFrame.heights, initialFrame.jelly);
    const reveal = createRevealController(
      words,
      rangeProgress(initialExp.progress, EXPORT_CONFIG.words) *
        (1 - rangeProgress(initialExp.progress, EXPORT_CONFIG.unwords))
    );

    const paint = (frame: ReturnType<StoryController['getFrame']>) => {
      const exp = computeExportState(frame.heights, frame.jelly);

      const vis = exp.visible ? 'visible' : 'hidden';
      if (root.style.visibility !== vis) {
        root.style.visibility = vis;
      }

      reveal.setTarget(
        rangeProgress(exp.progress, EXPORT_CONFIG.words) *
          (1 - rangeProgress(exp.progress, EXPORT_CONFIG.unwords))
      );

      const holeW = exp.holeWidthRatio * shapesHeight;
      const holeH = exp.holeHeightRatio * shapesHeight;
      setCss(
        shapes,
        `opacity:${exp.wordsOpacity.toFixed(3)};transform:scale(${exp.frameScale.toFixed(4)});--hole-width:${holeW.toFixed(2)}px;--hole-height:${holeH.toFixed(2)}px;`
      );

      rows.forEach((rowEl, idx) => {
        const op = exp.rowOpacities[idx] ?? 0;
        const ty = exp.rowTranslateY[idx] ?? 0;
        setCss(rowEl, `opacity:${op.toFixed(3)};transform:translateY(${ty.toFixed(2)}%);`);
      });

      if (exp.visible && Math.abs(exp.aspectSwitchIndex - lastAspectIdx) > 0.002) {
        lastAspectIdx = exp.aspectSwitchIndex;
        setAspectIndex(exp.aspectSwitchIndex);
      }
    };

    const measure = () => {
      shapesHeight = shapes.offsetHeight;
      const wordsTop = words.offsetTop;
      root.style.setProperty('--title-end', `${wordsTop + title.offsetTop + title.offsetHeight}px`);
      root.style.setProperty('--lower-start', `${wordsTop + lower.offsetTop}px`);
      root.style.setProperty('--lower-end', `${wordsTop + lower.offsetTop + lower.offsetHeight}px`);
      paint(controller.getFrame());
    };

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    ro?.observe(shapes);
    ro?.observe(title);
    ro?.observe(lower);

    const unsubscribe = controller.subscribe(paint);

    return () => {
      unsubscribe();
      ro?.disconnect();
      reveal.destroy();
    };
  }, [controller]);

  return (
    <section id="export" ref={rootRef} className="export" aria-labelledby="export-title">
      <div className="export__frame" data-tall="">
        <div className="export__formats" data-story="export-room" aria-hidden="true">
          <div ref={shapesRef} className="export__shapes">
            {BANDS.map((band) => (
              <div key={band} className={`export__band export__band--${band}`}>
                <span className="export__shape export__shape--square" />
                <span className="export__shape export__shape--wide" />
              </div>
            ))}
          </div>
        </div>

        <div ref={wordsRef} className="export__words">
          <h2 id="export-title" ref={titleRef} className="export__title" data-reveal="heading">
            Make it once.
            <br />
            <span aria-hidden="true">→</span> Send it out
          </h2>

          <div ref={lowerRef} className="export__lower">
            <div ref={controlsRef} className="export__controls" aria-hidden="true">
              <div className="export__row">
                <AppSwitch options={ASPECT_OPTIONS} continuousIndex={aspectIndex} />
              </div>
              <div className="export__row">
                <AppSwitch options={RESOLUTION_OPTIONS} continuousIndex={3} />
                <AppSwitch options={FPS_OPTIONS} continuousIndex={3} />
                <span className="export__kinds">MP4 or WebM</span>
              </div>
            </div>

            <div className="export__copy">
              <p className="export__text" data-reveal="text">
                Built for the places design gets seen — feeds, portfolios, case studies, launches.
              </p>
              <p className="export__text" data-reveal="text">
                Export in social-ready formats, up to 4K at 60 FPS on Pro.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
