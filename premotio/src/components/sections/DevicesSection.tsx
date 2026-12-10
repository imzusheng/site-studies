import { useEffect, useRef } from 'react';
import type { StoryController, StorySceneStatus } from '../../types/story';
import { rangeProgress } from '../../engine/math';
import {
  DEVICES_CONFIG,
  EXPORT_CONFIG,
  computeDevicesProgress,
  computeExportProgress,
} from '../../engine/timeline';
import { createRevealController } from './HeroSection';

export interface DevicesSectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
}

export function DevicesSection({ controller }: DevicesSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const wordsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    const words = wordsRef.current;
    if (!root || !words) return;

    const evalProgress = (heights: number) => {
      const devP = computeDevicesProgress(heights);
      const expP = computeExportProgress(heights);
      return {
        devP,
        expP,
        revealTarget:
          rangeProgress(devP, DEVICES_CONFIG.words) *
          (1 - rangeProgress(expP, EXPORT_CONFIG.leave)),
      };
    };

    const syncVisibility = (devP: number, expP: number) => {
      const vis =
        devP >= DEVICES_CONFIG.warp.cut && expP < EXPORT_CONFIG.leave[1] ? 'visible' : 'hidden';
      if (root.style.visibility !== vis) {
        root.style.visibility = vis;
      }
    };

    const initial = evalProgress(controller.getFrame().heights);
    const reveal = createRevealController(words, initial.revealTarget);
    syncVisibility(initial.devP, initial.expP);

    const unsubscribe = controller.subscribe((frame) => {
      const next = evalProgress(frame.heights);
      reveal.setTarget(next.revealTarget);
      syncVisibility(next.devP, next.expP);
    });

    return () => {
      unsubscribe();
      reveal.destroy();
    };
  }, [controller]);

  return (
    <section ref={rootRef} className="devices" aria-labelledby="devices-title">
      <div className="devices__phone" data-story="devices-phone" aria-hidden="true" />
      <div ref={wordsRef} className="devices__words">
        <h2 id="devices-title" className="devices__title" data-reveal="heading">
          On every
          <br />
          <span aria-hidden="true">→</span> device
        </h2>
        <div className="devices__copy">
          <p className="devices__text" data-reveal="text">
            Start on desktop. Pick it up on tablet. Finish on your phone.
          </p>
          <p className="devices__text" data-reveal="text">
            Create a free account and your projects follow you, with 1 GB of media storage in the
            cloud.
          </p>
        </div>
      </div>
    </section>
  );
}
