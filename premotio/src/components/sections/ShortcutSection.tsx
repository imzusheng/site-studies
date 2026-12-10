import { useEffect, useRef } from 'react';
import type { StoryController, StorySceneStatus } from '../../types/story';
import { computeShortcutProgress } from '../../engine/timeline';
import { createRevealController } from './HeroSection';

const LETTER_WINDOW = 0.55;

export interface ShortcutSectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
}

export function ShortcutSection({ controller }: ShortcutSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const rideRef = useRef<HTMLDivElement | null>(null);
  const lineRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    const ride = rideRef.current;
    const line = lineRef.current;
    if (!root || !ride || !line) return;

    let viewportW = window.innerWidth;
    let lineW = line.offsetWidth;
    let lastTransform = '';

    const updateRide = (heights: number) => {
      const progress = computeShortcutProgress(heights);
      const tx = (1 - 2 * progress) * ((viewportW + lineW) / 2);
      const next = `translateX(${tx.toFixed(2)}px)`;
      if (next !== lastTransform) {
        lastTransform = next;
        ride.style.transform = next;
      }
      return progress;
    };

    const initialProgress = updateRide(controller.getFrame().heights);

    const reveal = createRevealController(root, initialProgress < 1 ? initialProgress : 0, {
      lands: 7,
      lags: 0.03,
      placed: (el) => {
        const lineRect = line.getBoundingClientRect();
        const total = Math.max(1, viewportW + (line.offsetWidth || lineW));
        const rect = el.getBoundingClientRect();
        const start = (rect.left + rect.width / 2 - lineRect.left) / total;
        return [start, Math.min(1, start + (LETTER_WINDOW * viewportW) / total)];
      },
    });

    const onResize = () => {
      viewportW = window.innerWidth;
      lineW = line.offsetWidth;
      updateRide(controller.getFrame().heights);
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(line);
    window.addEventListener('resize', onResize, { passive: true });

    const unsubscribe = controller.subscribe((frame) => {
      const progress = updateRide(frame.heights);
      reveal.setTarget(progress < 1 ? progress : 0);
    });

    return () => {
      unsubscribe();
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      reveal.destroy();
    };
  }, [controller]);

  return (
    <section ref={rootRef} className="shortcut" aria-labelledby="shortcut-title">
      <div ref={rideRef} className="shortcut__ride">
        <h2 id="shortcut-title" ref={lineRef} className="shortcut__title" data-reveal="heading">
          Take the shortcut. Kill the (template) look
        </h2>
      </div>
    </section>
  );
}
