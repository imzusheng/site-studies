import { useEffect, useRef } from 'react';
import type { StoryController, StorySceneStatus } from '../../types/story';
import { rangeProgress } from '../../engine/math';
import {
  CATEGORIES_WORDS_TIMING,
  HERO_TIMING,
  HERO_WORDS_TIMING,
  STORY_DURATIONS,
} from '../../engine/timeline';
import { AppButton } from '../ui';
import { createRevealController } from './HeroSection';

const APP_URL = 'https://app.premotio.com';

function power2InOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

export interface LibrarySectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
}

export function LibrarySection({ controller, sceneStatus }: LibrarySectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const wallRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const evalProgress = (progress: number, pick: number) => {
      const overUnclamped = 1 + (pick * STORY_DURATIONS.each) / STORY_DURATIONS.over;
      return Math.min(
        rangeProgress(progress, HERO_WORDS_TIMING.library),
        1 - rangeProgress(overUnclamped, CATEGORIES_WORDS_TIMING.library)
      );
    };

    const syncWallOpacity = (progress: number, pick: number) => {
      const wall = wallRef.current;
      if (!wall) return;
      const overUnclamped = 1 + (pick * STORY_DURATIONS.each) / STORY_DURATIONS.over;
      const fadeIn = power2InOut(rangeProgress(progress, HERO_TIMING.mask));
      const fadeOut = 1 - power2InOut(rangeProgress(overUnclamped, CATEGORIES_WORDS_TIMING.library));
      const opacity = (fadeIn * fadeOut).toFixed(3);
      if (wall.style.opacity !== opacity) {
        wall.style.opacity = opacity;
      }
    };

    const initial = controller.getFrame();
    const reveal = createRevealController(root, evalProgress(initial.progress, initial.pick));
    syncWallOpacity(initial.progress, initial.pick);

    const unsubscribe = controller.subscribe((frame) => {
      reveal.setTarget(evalProgress(frame.progress, frame.pick));
      syncWallOpacity(frame.progress, frame.pick);
    });

    return () => {
      unsubscribe();
      reveal.destroy();
    };
  }, [controller]);

  return (
    <section ref={rootRef} className="library">
      <div className="library__frame" data-tall="">
        <div ref={wallRef} className="library__wall" data-story="wall">
          {sceneStatus === 'failed' && (
            <img
              className="library__wall-image"
              src="/library/wall.webp"
              width={816}
              height={760}
              alt=""
              loading="lazy"
              decoding="async"
            />
          )}
        </div>
        <div className="container grid library__container">
          <div className="library__text">
            <div className="library__heading">
              <h2 className="library__title" data-reveal="heading">
                Start with
                <br />
                the good part
              </h2>
              <div className="library__copy">
                <p className="library__copy-1" data-reveal="text">
                  Hundreds of handcrafted motion presets, built for designers.
                </p>
                <p className="library__copy-2" data-reveal="text">
                  Pick the movement. Drop in your work. Skip the blank timeline
                </p>
              </div>
            </div>
            <div className="library__action" data-reveal="block">
              <AppButton
                kind="primary"
                size="m"
                href={APP_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Explore presets
              </AppButton>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
