import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import gsap from 'gsap';
import type { StorySceneStatus } from './types/story';
import {
  createStoryController,
  LIBRARY_MARK_SVH,
  PINNED_SVH_TOTAL,
} from './engine';
import { StoryScene } from './engine/webgl';
import {
  AppConsent,
  AppHandoff,
  AppLoader,
  AppNav,
  ScrollRuler,
} from './components/ui';
import {
  AgentsSection,
  AppFooter,
  CategoriesSection,
  CustomizationSection,
  DevicesSection,
  DistortionSection,
  ExportSection,
  HeroSection,
  LibrarySection,
  PricingSection,
  ShortcutSection,
  StartSection,
} from './components/sections';

export function App() {
  const [controller] = useState(() => createStoryController({ loaderStarted: false }));

  const [sceneStatus, setSceneStatus] = useState<StorySceneStatus>('waiting');
  const [readyProgress, setReadyProgress] = useState(0);
  const [heroRevealed, setHeroRevealed] = useState(false);
  const [navRevealed, setNavRevealed] = useState(false);
  const [loaderDone, setLoaderDone] = useState(false);
  const [consentOpenTrigger, setConsentOpenTrigger] = useState(0);

  const storyRef = useRef<HTMLDivElement | null>(null);
  const markRef = useRef<HTMLSpanElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const lockStateRef = useRef({ loader: true, handoff: false });

  const syncScrollLock = useCallback(() => {
    const smooth = controller.getSmoothScroll();
    if (lockStateRef.current.loader || lockStateRef.current.handoff) {
      smooth.lock();
    } else {
      smooth.unlock();
    }
  }, [controller]);

  // Attach master StoryController + persistent WebGL2 StoryScene
  useEffect(() => {
    const story = storyRef.current;
    const stage = stageRef.current;
    const room = roomRef.current;
    const canvas = canvasRef.current;
    if (!story || !stage || !room || !canvas) return;

    controller.attach({
      story,
      stage,
      room,
      mark: markRef.current,
      canvas,
    });
    syncScrollLock();

    const scene = new StoryScene({
      canvas,
      onProgress: (ratio) => {
        controller.setReadyProgress(ratio);
        setReadyProgress(ratio);
      },
      onStatusChange: (status) => {
        controller.setSceneStatus(status);
        setSceneStatus(status);
      },
      onJellyUpdate: (jelly) => {
        controller.setJelly(jelly);
      },
    });

    const handleSceneResize = () => {
      scene.resize();
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(handleSceneResize);
      resizeObserver.observe(canvas);
    }
    window.addEventListener('resize', handleSceneResize, { passive: true });

    const onFrameTick = (time: number, deltaMs: number) => {
      if (document.visibilityState !== 'visible') return;
      const dt = Math.min(0.1, deltaMs / 1000);
      scene.update(
        controller.getFrame(),
        controller.isLoaderStarted() ? dt : 0,
        controller.getPointer(),
        window.scrollY,
        time
      );
    };

    // Added after controller.attach() so anchors & spring step run strictly before WebGL render
    gsap.ticker.add(onFrameTick);

    let fontsDisposed = false;
    document.fonts?.ready.then(() => {
      if (!fontsDisposed) {
        controller.refresh();
        scene.resize();
      }
    });

    return () => {
      fontsDisposed = true;
      gsap.ticker.remove(onFrameTick);
      window.removeEventListener('resize', handleSceneResize);
      resizeObserver?.disconnect();
      scene.dispose();
      controller.detach();
    };
  }, [controller, syncScrollLock]);

  const handleRevealHero = useCallback(() => {
    controller.setLoaderStarted(true);
    setHeroRevealed(true);
  }, [controller]);

  const handleRevealNav = useCallback(() => {
    setNavRevealed(true);
  }, []);

  const handleLoaderComplete = useCallback(() => {
    setLoaderDone(true);
    lockStateRef.current.loader = false;
    syncScrollLock();

    // Honor any initial deep-link hash saved by index.html bootstrap script
    const savedHash = document.documentElement.dataset.place;
    if (savedHash) {
      delete document.documentElement.dataset.place;
      requestAnimationFrame(() => {
        controller.refresh();
        controller.scrollToHash(savedHash);
      });
    }
  }, [controller, syncScrollLock]);

  const handleNavigate = useCallback(
    (target: string) => {
      const trimmed = target.trim();
      if (!trimmed || trimmed === '/' || trimmed === '#' || trimmed === '#top') {
        controller.scrollToHash('#top');
        return;
      }
      if (trimmed.startsWith('#') || trimmed.startsWith('/#')) {
        controller.scrollToHash(trimmed);
        return;
      }
      if (/^https?:\/\//i.test(trimmed)) {
        window.open(trimmed, '_blank', 'noopener,noreferrer');
      }
    },
    [controller]
  );

  const handleRulerScrub = useCallback(
    (ratio: number) => {
      const view = window.innerHeight;
      const docLimit = Math.max(0, document.documentElement.scrollHeight - view);
      const handoffEl = document.querySelector<HTMLElement>('.handoff');
      const handoffHeight = handoffEl ? handoffEl.offsetHeight : 0;
      const limit = Math.max(0, docLimit - handoffHeight);
      const clampedRatio = Math.max(0, Math.min(1, ratio));
      controller.getSmoothScroll().scrollToImmediate(clampedRatio * limit);
    },
    [controller]
  );

  const handleHandoffLockScroll = useCallback(
    (locked: boolean) => {
      lockStateRef.current.handoff = locked;
      syncScrollLock();
    },
    [syncScrollLock]
  );

  const handleOpenCookieSettings = useCallback(() => {
    setConsentOpenTrigger((n) => n + 1);
  }, []);

  const storyStyle = useMemo(
    () =>
      ({
        '--pinned': PINNED_SVH_TOTAL,
        '--library': LIBRARY_MARK_SVH,
      }) as CSSProperties,
    []
  );

  return (
    <>
      {!loaderDone && (
        <AppLoader
          readyProgress={readyProgress}
          onRevealHero={handleRevealHero}
          onRevealNav={handleRevealNav}
          onComplete={handleLoaderComplete}
        />
      )}

      <AppNav revealed={navRevealed} onNavigate={handleNavigate} />

      <main className="home">
        <div ref={storyRef} className="story" style={storyStyle}>
          <span id="library" ref={markRef} className="story__mark" />

          <div ref={stageRef} className="story__stage">
            <canvas
              ref={canvasRef}
              className="story-scene"
              aria-hidden="true"
              hidden={sceneStatus === 'failed'}
            />
            <HeroSection
              controller={controller}
              sceneStatus={sceneStatus}
              revealed={heroRevealed}
            />
            <LibrarySection controller={controller} sceneStatus={sceneStatus} />
            <CategoriesSection controller={controller} sceneStatus={sceneStatus} />
            <ShortcutSection controller={controller} sceneStatus={sceneStatus} />
            <CustomizationSection controller={controller} sceneStatus={sceneStatus} />
            <DistortionSection controller={controller} sceneStatus={sceneStatus} />
            <AgentsSection controller={controller} sceneStatus={sceneStatus} />
            <DevicesSection controller={controller} sceneStatus={sceneStatus} />
            <ExportSection controller={controller} sceneStatus={sceneStatus} />
          </div>

          <div ref={roomRef} className="story__room" />

          <PricingSection onNavigate={handleNavigate} />
          <StartSection />
        </div>

        <AppFooter
          onNavigate={handleNavigate}
          onOpenCookieSettings={handleOpenCookieSettings}
        />
        <AppHandoff onLockScroll={handleHandoffLockScroll} />
      </main>

      <ScrollRuler onScrubTo={handleRulerScrub} />
      <AppConsent openTrigger={consentOpenTrigger} />
    </>
  );
}

export default App;
