import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { SplitText } from 'gsap/SplitText';
import type { StoryController, StorySceneStatus } from '../../types/story';
import {
  clamp,
  hermite,
  isSpringSettled,
  rangeProgress,
  springEase,
  stepCriticalSpring,
} from '../../engine/math';
import { HERO_WORDS_TIMING } from '../../engine/timeline';

gsap.registerPlugin(SplitText);

// --- Shared Production Scroll-Reveal Engine (`ub` in au-part2-components.js) ---

const REVEAL_CONFIG = {
  letters: {
    duration: 1.4,
    stagger: 0.025,
    from: { yPercent: 50, scaleY: 1.4 },
    ease: springEase(0.5),
    out: (e: number) => 1 - (1 - e) ** 2,
    fade: { u: [0.03, 0.3] as const, f: [0.2, 0.8] as const },
    showed: 0.88,
    lead: 0.8,
  },
  lines: {
    duration: 0.8,
    stagger: 0.04,
    from: { yPercent: 120 },
    ease: 'power3.out',
  },
  scatter: {
    fade: 0.5,
    follow: 0.85,
    leads: 1.2,
    room: 'power3.inOut',
    grow: {
      duration: 1,
      from: 0.75,
      arrow: 0,
      ease: springEase(0.5),
    },
  },
  blocks: {
    from: { yPercent: 110 },
  },
  overlap: 0.5,
  follow: 0.2,
  still: 0.4,
  intro: 1.2,
  fontMs: 1500,
  settleMs: 200,
  lands: 3,
  turn: 0.02,
  faint: 0.001,
  holds: 12,
  backMs: 150,
};

function segmentText(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

/** Measures optical kerning x-positions before SplitText wraps characters (`Ut`). */
export function measureOpticalPositions(el: HTMLElement, ignoreSelector?: string): number[] {
  const positions: number[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    if (!(ignoreSelector && textNode.parentElement?.closest(ignoreSelector))) {
      textNodes.push(textNode);
    }
    node = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const raw = textNode.textContent ?? '';
    const parent = textNode.parentElement;
    if (!parent) continue;

    const graphemes: Array<{ end: number; letter: string }> = [];
    let endIdx = 0;
    for (const seg of segmentText(raw)) {
      endIdx += seg.length;
      if (seg.trim()) {
        graphemes.push({ end: endIdx, letter: seg });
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

    for (const g of graphemes) {
      const a = document.createElement('span');
      a.style.cssText = 'display:block;width:max-content;margin:0;padding:0;border:0';
      a.textContent = raw.slice(0, g.end);
      const b = document.createElement('span');
      b.style.cssText = 'display:block;width:max-content;margin:0;padding:0;border:0';
      b.textContent = g.letter;
      probe.append(a, b);
    }

    textNode.before(marker);
    parent.append(probe);
    const originLeft = marker.getBoundingClientRect().left;
    const widths = Array.from(probe.children, (child) => child.getBoundingClientRect().width);
    marker.remove();
    probe.remove();

    graphemes.forEach((_, idx) => {
      positions.push(originLeft + widths[2 * idx] - widths[2 * idx + 1]);
    });
  }

  return positions;
}

/** Applies optical kerning deltas to character spans (`Ht`). */
export function applyOpticalPositions(chars: HTMLElement[], optical: number[]): void {
  if (chars.length !== optical.length || chars.length === 0) return;
  const actual = chars.map((el) => el.getBoundingClientRect().left);
  const sizes = chars.map((el) => parseFloat(getComputedStyle(el).fontSize) || 16);
  chars.forEach((el, idx) => {
    const next = chars[idx + 1];
    if (!next || next.parentElement !== el.parentElement) return;
    const delta = optical[idx + 1] - optical[idx] - (actual[idx + 1] - actual[idx]);
    if (Math.abs(delta) > 0.01) {
      el.style.marginRight = `${delta / sizes[idx]}em`;
    }
  });
}

function scatterHash(index: number): number {
  const s = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

interface TrackedChar {
  start: number;
  duration: number;
  ease: (t: number) => number;
  rise?: { yPercent: number; scaleY: number };
  grow?: number;
  fades?: number;
  set: {
    y: (val: number) => void;
    sx: (val: number) => void;
    sy: (val: number) => void;
    o: (val: number) => void;
  };
  was: string;
  u: number;
  f: number;
  turned: number;
  base: number;
}

export interface RevealControllerOptions {
  intro?: boolean;
  scatter?: boolean;
  lands?: number;
  lags?: number;
  placed?: (el: HTMLElement) => [number, number];
  onPlayed?: () => void;
}

export interface RevealControllerHandle {
  setTarget: (value: number) => void;
  triggerIntro: () => void;
  destroy: () => void;
}

/**
 * Exact React-safe imperative port of premotio's GSAP SplitText scroll-reveal engine (`ub`).
 * Runs completely outside React state so 60/120fps scroll updates incur zero re-renders.
 */
export function createRevealController(
  root: HTMLElement,
  initialTarget: number,
  options: RevealControllerOptions = {}
): RevealControllerHandle {
  const reducedMotion =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const splits: SplitText[] = [];
  let timeline: gsap.core.Timeline | null = null;
  let chars: TrackedChar[] = [];
  let resizeObserver: ResizeObserver | null = null;
  let lastWidth = 0;
  let settleTimer: number | undefined;
  let settleAt = 0;
  let destroyed = false;

  const introProxy = { at: options.intro ? 0 : 1 };
  let introTween: gsap.core.Tween | null = null;
  let introRequested = !options.intro;
  let introStarted = !options.intro;
  let built = false;

  let target = clamp(initialTarget, 0, 1);
  let spring = { x: 0, v: 0 };
  let hasTarget = false;
  let tickerActive = false;
  let reversing = false;
  let extreme = -1;
  let lastBackTime = -Infinity;

  const isInstant = () => reducedMotion || Boolean(options.scatter);

  const queryReveal = (kind: string): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>(`[data-reveal="${kind}"]`));

  const fadeBand = (val: number, [a, b]: readonly [number, number]) => hermite((val - a) / (b - a));

  const evalChar = (item: TrackedChar, u: number) => {
    if (reversing) {
      return item.turned > 0
        ? item.base * REVEAL_CONFIG.letters.out(Math.min(1, u / item.turned))
        : 0;
    }
    if (item.turned >= 1) return item.base;
    return item.base + (1 - item.base) * item.ease(Math.max(0, (u - item.turned) / (1 - item.turned)));
  };

  const render = () => {
    const lag = options.lags ? options.lags * Math.tanh(spring.x / options.lags) : spring.x;
    const progress = Math.min(introProxy.at, target - lag);

    if (timeline) {
      timeline.progress(Math.max(0, progress));
    }

    if (timeline && chars.length > 0) {
      const time = progress * timeline.duration();
      if (reversing ? progress < extreme : progress > extreme) {
        extreme = progress;
      }
      const flipped = (reversing ? progress - extreme : extreme - progress) > REVEAL_CONFIG.turn;
      if (flipped) {
        reversing = !reversing;
        extreme = progress;
      }

      for (const item of chars) {
        if (flipped) {
          item.turned = item.u;
          item.base = item.f;
        }
        const u = clamp((time - item.start) / Math.max(1e-6, item.duration), 0, 1);
        const f = evalChar(item, u);
        item.u = u;
        item.f = f;
        const opacity = item.rise
          ? fadeBand(u, REVEAL_CONFIG.letters.fade.u) * fadeBand(f, REVEAL_CONFIG.letters.fade.f)
          : hermite(u / (item.fades ?? 1));
        const key = `${f.toFixed(4)} ${opacity.toFixed(3)}`;
        if (key !== item.was) {
          item.was = key;
          item.set.o(Math.max(REVEAL_CONFIG.faint, opacity));
          if (item.rise) {
            item.set.y(item.rise.yPercent * (1 - f));
            item.set.sy(1 + (item.rise.scaleY - 1) * (1 - f));
          } else {
            const sc = 1 + ((item.grow ?? 1) - 1) * (1 - f);
            item.set.sx(sc);
            item.set.sy(sc);
          }
        }
      }
    }

    const vis = progress > 0 ? 'visible' : 'hidden';
    if (root.style.visibility !== vis) {
      root.style.visibility = vis;
    }
  };

  const tickSpring = (_time: number, deltaMs: number) => {
    const dt = Math.min(0.1, deltaMs / 1000);
    if (performance.now() - lastBackTime < REVEAL_CONFIG.backMs) {
      const decay = Math.exp(-REVEAL_CONFIG.holds * dt);
      spring = {
        x: Math.max(0, spring.x + (spring.v * (1 - decay)) / REVEAL_CONFIG.holds),
        v: spring.v * decay,
      };
    } else {
      spring = stepCriticalSpring(spring, 0, dt, options.lands ?? REVEAL_CONFIG.lands);
    }

    if (isSpringSettled(spring, 0)) {
      spring = { x: 0, v: 0 };
    }
    render();
    if (spring.x === 0 && spring.v === 0) {
      gsap.ticker.remove(tickSpring);
      tickerActive = false;
    }
  };

  const applyTarget = (nextRaw: number) => {
    const next = clamp(nextRaw, 0, 1);
    if (hasTarget && !isInstant() && next > target) {
      spring = { x: spring.x + next - target, v: spring.v };
    }
    if (next < target) {
      lastBackTime = performance.now();
    }
    hasTarget = true;
    target = next;
    if (spring.x > target) {
      spring = { x: target, v: 0 };
    }
    if (!tickerActive) {
      tickerActive = true;
      gsap.ticker.add(tickSpring);
    }
    render();
  };

  const revertSplits = () => {
    timeline?.kill();
    timeline = null;
    chars = [];
    for (const split of [...splits].reverse()) {
      split.revert();
    }
    splits.length = 0;
  };

  const build = () => {
    const headings = queryReveal('heading');
    const texts = queryReveal('text');
    const blocks = queryReveal('block');

    const tl = gsap.timeline({
      paused: true,
      defaults: { force3D: false },
    });
    const extendDuration = (atTime: number) => {
      tl.call(() => {}, undefined, atTime);
    };

    if (reducedMotion) {
      const all = [...headings, ...texts, ...blocks];
      if (all.length) {
        tl.fromTo(
          all,
          { autoAlpha: 0 },
          { autoAlpha: 1, duration: REVEAL_CONFIG.still, ease: 'none' }
        );
      }
      gsap.set(all, { visibility: 'inherit' });
      timeline = tl;
      return;
    }

    for (const heading of headings) {
      const optical = measureOpticalPositions(heading, '[data-reveal-whole]');
      const split = SplitText.create(heading, {
        type: 'lines, words, chars',
        linesClass: 'reveal-line',
        wordsClass: 'reveal-word',
        charsClass: 'reveal-char',
        ignore: '[data-reveal-whole]',
        aria: 'none',
      });
      splits.push(split);
      applyOpticalPositions(
        Array.from(heading.querySelectorAll<HTMLElement>('.reveal-char')),
        optical
      );
    }

    for (const textEl of texts) {
      const split = SplitText.create(textEl, {
        type: 'lines',
        mask: 'lines',
        linesClass: 'reveal-line',
        aria: 'none',
      });
      splits.push(split);
    }

    const headingChars = headings.flatMap((h) =>
      Array.from(h.querySelectorAll<HTMLElement>('.reveal-char, [data-reveal-whole]'))
    );
    const textLines = texts.map((t) => Array.from(t.querySelectorAll<HTMLElement>('.reveal-line')));
    const blockChildren = blocks.map((b) => Array.from(b.children) as HTMLElement[]);

    const registerChar = (
      el: HTMLElement,
      start: number,
      duration: number,
      cfg: { ease: (t: number) => number; rise?: { yPercent: number; scaleY: number }; grow?: number; fades?: number }
    ) => {
      gsap.set(el, {
        transformOrigin: cfg.rise ? '50% 0%' : '50% 50%',
        opacity: 0,
        ...(cfg.rise ?? { scale: cfg.grow }),
      });
      const qs = (prop: string) => gsap.quickSetter(el, prop) as (val: number) => void;
      chars.push({
        start,
        duration,
        ...cfg,
        set: {
          y: qs('yPercent'),
          sx: qs('scaleX'),
          sy: qs('scaleY'),
          o: qs('opacity'),
        },
        was: '',
        u: 0,
        f: 0,
        turned: 0,
        base: 0,
      });
    };

    const addGroupTweens = (
      groups: HTMLElement[][],
      fromVars: gsap.TweenVars,
      toVars: gsap.TweenVars,
      timing: { duration: number; stagger: number; ease: string },
      offset: number
    ): number => {
      let cursor = offset;
      let maxEnd = offset;
      for (const group of groups.filter((g) => g.length > 0)) {
        tl.fromTo(
          group,
          fromVars,
          { ...toVars, duration: timing.duration, stagger: timing.stagger, ease: timing.ease },
          cursor
        ).fromTo(
          group,
          { opacity: 0 },
          { opacity: 1, duration: timing.duration * 1.1, stagger: timing.stagger, ease: timing.ease },
          cursor
        );
        const span = (group.length - 1) * timing.stagger + timing.duration;
        maxEnd = Math.max(maxEnd, cursor + span);
        cursor += span * REVEAL_CONFIG.follow;
      }
      return maxEnd - offset;
    };

    let cursor = 0;

    if (options.scatter) {
      const { fade, follow, leads, room, grow } = REVEAL_CONFIG.scatter;
      let hashIndex = 0;
      for (const heading of headings) {
        const leadEl = heading.querySelector<HTMLElement>('[data-reveal-lead]');
        const items = Array.from(
          heading.querySelectorAll<HTMLElement>('.reveal-char, [data-reveal-whole]')
        ).filter((el) => el !== leadEl);

        for (const item of items) {
          const st = cursor + scatterHash(hashIndex++) * (1 - fade);
          registerChar(item, st, grow.duration, {
            ease: grow.ease,
            grow: grow.from,
            fades: fade / grow.duration,
          });
          extendDuration(st + fade);
        }

        if (leadEl && items.length > 0) {
          const dx = items[0].getBoundingClientRect().left - leadEl.getBoundingClientRect().left;
          tl.fromTo(items, { x: -dx }, { x: 0, duration: leads, ease: room }, cursor + 1);
          registerChar(leadEl, cursor + 1 + leads * 0.65, leads * 0.55, {
            ease: grow.ease,
            grow: grow.arrow,
            fades: 0.4,
          });
        }
        cursor += follow + (leadEl ? leads : 0);
      }
    } else if (headingChars.length > 0) {
      const { from, duration, stagger, ease, showed, lead } = REVEAL_CONFIG.letters;
      if (options.placed) {
        for (const ch of headingChars) {
          const [start, end] = options.placed(ch);
          registerChar(ch, start, Math.max(1e-4, end - start), { ease, rise: from });
        }
        extendDuration(1);
        cursor = 1;
      } else {
        headingChars.forEach((ch, idx) => {
          registerChar(ch, cursor + idx * stagger, duration, { ease, rise: from });
        });
        extendDuration(cursor + (headingChars.length - 1) * stagger + showed);
        cursor += ((headingChars.length - 1) * stagger + lead) * REVEAL_CONFIG.overlap;
      }
    }

    cursor +=
      addGroupTweens(textLines, REVEAL_CONFIG.lines.from, { yPercent: 0 }, REVEAL_CONFIG.lines, cursor) *
      REVEAL_CONFIG.overlap;
    addGroupTweens(blockChildren, REVEAL_CONFIG.blocks.from, { yPercent: 0 }, REVEAL_CONFIG.lines, cursor);

    gsap.set([...headings, ...texts, ...blocks], { visibility: 'inherit' });
    timeline = tl;
    reversing = false;
    extreme = -1;
  };

  const playIntroNow = () => {
    if (destroyed || !built || introStarted || !timeline) return;
    introStarted = true;
    const dur = Math.max(0.05, timeline.duration() / REVEAL_CONFIG.intro);
    introTween = gsap.to(introProxy, {
      at: 1,
      duration: dur,
      ease: 'none',
      onUpdate: render,
      onComplete: () => options.onPlayed?.(),
    });
  };

  const checkRebuild = () => {
    settleTimer = undefined;
    const remaining = settleAt - performance.now();
    if (remaining > 1) {
      settleTimer = window.setTimeout(checkRebuild, remaining);
      return;
    }
    if (destroyed || !timeline) return;
    if (root.offsetWidth !== lastWidth && root.offsetWidth > 0) {
      lastWidth = root.offsetWidth;
      revertSplits();
      try {
        build();
      } catch {
        gsap.set(root.querySelectorAll('[data-reveal]'), { visibility: 'inherit' });
      }
      render();
    }
  };

  const init = async () => {
    if (typeof document !== 'undefined' && document.fonts) {
      await Promise.race([
        document.fonts.ready,
        new Promise<void>((resolve) => setTimeout(resolve, REVEAL_CONFIG.fontMs)),
      ]);
    }
    if (destroyed) return;

    try {
      build();
    } catch {
      revertSplits();
      gsap.set(root.querySelectorAll('[data-reveal]'), { visibility: 'inherit' });
      introProxy.at = 1;
      built = true;
      render();
      options.onPlayed?.();
      return;
    }

    built = true;
    lastWidth = root.offsetWidth;

    if (options.intro) {
      if (introRequested) {
        playIntroNow();
      }
    } else {
      options.onPlayed?.();
    }

    applyTarget(target);

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        settleAt = performance.now() + REVEAL_CONFIG.settleMs;
        if (settleTimer === undefined) {
          settleTimer = window.setTimeout(checkRebuild, REVEAL_CONFIG.settleMs);
        }
      });
      resizeObserver.observe(root);
    }
  };

  void init();

  return {
    setTarget(value: number) {
      if (destroyed) return;
      if (!built) {
        target = clamp(value, 0, 1);
        return;
      }
      applyTarget(value);
    },
    triggerIntro() {
      introRequested = true;
      if (built) playIntroNow();
    },
    destroy() {
      destroyed = true;
      gsap.ticker.remove(tickSpring);
      introTween?.kill();
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
      resizeObserver?.disconnect();
      revertSplits();
    },
  };
}

// --- HeroSection Component ---

const HERO_WORDS = ['Designed ', 'already ', 'Now make ', 'it ', 'move'] as const;

export interface HeroSectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
  revealed?: boolean;
  onHeroPlayed?: () => void;
}

export function HeroSection({
  controller,
  revealed = true,
  onHeroPlayed,
}: HeroSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const revealRef = useRef<RevealControllerHandle | null>(null);
  const onHeroPlayedRef = useRef(onHeroPlayed);
  onHeroPlayedRef.current = onHeroPlayed;
  const onScreenRef = useRef(true);
  const visibleProgressRef = useRef(1);

  const syncMarquee = () => {
    const track = trackRef.current;
    if (!track) return;
    const state = onScreenRef.current && visibleProgressRef.current > 0 ? 'running' : 'paused';
    if (track.style.animationPlayState !== state) {
      track.style.animationPlayState = state;
    }
  };

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const initialFrame = controller.getFrame();
    const initialVis = 1 - rangeProgress(initialFrame.progress, HERO_WORDS_TIMING.hero);
    visibleProgressRef.current = initialVis;

    const handle = createRevealController(root, initialVis, {
      intro: true,
      onPlayed: () => onHeroPlayedRef.current?.(),
    });
    revealRef.current = handle;
    if (revealed) {
      handle.triggerIntro();
    }

    const unsubscribe = controller.subscribe((frame) => {
      const nextVis = 1 - rangeProgress(frame.progress, HERO_WORDS_TIMING.hero);
      visibleProgressRef.current = nextVis;
      handle.setTarget(nextVis);
      syncMarquee();
    });

    return () => {
      unsubscribe();
      handle.destroy();
      revealRef.current = null;
    };
  }, [controller]);

  useEffect(() => {
    if (revealed) {
      revealRef.current?.triggerIntro();
    }
  }, [revealed]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      onScreenRef.current = Boolean(last?.isIntersecting);
      syncMarquee();
    });
    observer.observe(track);
    syncMarquee();

    return () => observer.disconnect();
  }, []);

  return (
    <section ref={rootRef} className="hero">
      <div className="container hero__container" data-tall="">
        <h1 className="hero__title">
          <span className="hero__title-group-1" data-reveal="heading">
            <span className="hero__title-sub-1">{HERO_WORDS[0]}</span>
            <span className="hero__title-sub-2">{HERO_WORDS[1]}</span>
          </span>
          <span className="hero__title-group-2" data-reveal="heading">
            <span className="hero__title-sub-3">{HERO_WORDS[2]}</span>
            <span className="hero__title-sub-4">{HERO_WORDS[3]}</span>
            <span className="hero__title-sub-5">
              <span aria-hidden="true">(</span>
              <span className="hero__marquee" data-reveal-whole="">
                <span className="hero__marquee-size" data-word={HERO_WORDS[4]} aria-hidden="true" />
                <span ref={trackRef} className="hero__marquee-track">
                  <span className="hero__marquee-word">{HERO_WORDS[4]}</span>
                  <span
                    className="hero__marquee-word hero__marquee-copy"
                    data-word={HERO_WORDS[4]}
                    aria-hidden="true"
                  />
                </span>
              </span>
              <span aria-hidden="true">)</span>
            </span>
          </span>
        </h1>
        <div className="hero__texts">
          <p className="hero__text hero__text-1" data-reveal="text">
            Premotio turns finished design into polished motion — without sending you into a video
            editor
          </p>
          <p className="hero__text hero__text-2" data-reveal="text">
            Drop in your work. Pick a starting point. Take it as far as you want
          </p>
          <p className="hero__text hero__text-3" data-reveal="text">
            No account required
          </p>
        </div>
      </div>
    </section>
  );
}
