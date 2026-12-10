/**
 * Typography & block reveal engine for premotio.com.
 *
 * Faithful port of production `ub` (au-part2-components.js L774-1034) and
 * optical kerning preservation `Cl`/`wl` (dvl-shell.js L680-717), powered by
 * GSAP 3.13+ SplitText & ScrollTrigger with critically damped reversible lag.
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import type { Vec2 } from '../types/story';
import { clamp, hermite, isSpringSettled, springEase, stepCriticalSpring, type SpringState } from './math';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger, SplitText);
}

export type RevealMode = 'heading' | 'text' | 'block' | 'scatter';

export const REVEAL_CONFIG = {
  letters: {
    duration: 1.4,
    stagger: 0.025,
    from: {
      yPercent: 50,
      scaleY: 1.4,
    },
    ease: springEase(0.5),
    out: (t: number) => 1 - (1 - t) ** 2,
    fade: {
      u: [0.03, 0.3] as Vec2,
      f: [0.2, 0.8] as Vec2,
    },
    showed: 0.88,
    lead: 0.8,
  },
  lines: {
    duration: 0.8,
    stagger: 0.04,
    from: {
      yPercent: 120,
    },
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
    from: {
      yPercent: 110,
    },
  },
  overlap: 0.5,
  follow: 0.2,
  still: 0.4,
  intro: 1.2,
  font: 1.5,
  settle: 0.2,
  lands: 3,
  turn: 0.02,
  faint: 0.001,
  holds: 12,
  back: 0.15,
} as const;

export interface RevealOptions {
  /** If true or callback returns true, intro plays automatically at `duration / 1.2`. */
  intro?: boolean | (() => boolean);
  /** Deterministic pseudo-random per-character scatter reveal (Customization "Make it yours"). */
  scatter?: boolean;
  /** Custom `[start, end]` normalized timeline window per character (Shortcut ticker). */
  placed?: (el: HTMLElement) => [number, number];
  /** Critically damped spring omega for scroll lag decay (default: 3). */
  lands?: number;
  /** Optional soft tanh lag cap (Shortcut uses 0.03). */
  lags?: number;
  /** Invoked when intro finishes (or immediately on ready if non-intro). */
  played?: () => void;
}

export interface RevealHandle {
  /** Push a new progress `[0..1]` (or omit to re-read `getProgress()`). */
  update: (progress?: number) => void;
  /** Manually trigger intro playback when `intro` was deferred. */
  playIntro: () => void;
  /** Force SplitText re-measurement after layout width change. */
  refresh: () => void;
  /** Cleanly revert SplitText, kill tweens, disconnect observers, and restore a11y nodes. */
  destroy: () => void;
}

interface CharTrackItem {
  start: number;
  duration: number;
  ease: (t: number) => number;
  rise?: { yPercent: number; scaleY: number };
  grow?: number;
  fades?: number;
  set: {
    y: (v: number) => void;
    sx: (v: number) => void;
    sy: (v: number) => void;
    o: (v: number) => void;
  };
  was: string;
  u: number;
  f: number;
  turned: number;
  base: number;
}

interface AccessibleMirrorRecord {
  original: HTMLElement;
  mirror: HTMLElement;
  movedId: string | null;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'undefined') {
      resolve();
      return;
    }
    requestAnimationFrame(() => resolve());
  });
}

/** Deterministic pseudo-random hash in [0, 1) matching `lb` in production. */
export function scatterHash(index: number): number {
  const t = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  return t - Math.floor(t);
}

/**
 * Measures each visible grapheme's exact left coordinate BEFORE SplitText splits
 * text nodes into individual spans, so optical kerning pairs can be preserved.
 * Exact port of `Cl` from `dvl-shell.js` L680-708.
 */
export function measureGraphemeOffsets(root: HTMLElement, ignoreSelector?: string): number[] {
  const offsets: number[] = [];
  if (typeof document === 'undefined') return offsets;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const SegmenterCtor = (Intl as unknown as { Segmenter?: new () => { segment(input: string): Iterable<{ segment: string }> } })
    .Segmenter;
  const segmenter = SegmenterCtor ? new SegmenterCtor() : null;

  const textNodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const textNode = node as Text;
    if (ignoreSelector && textNode.parentElement?.closest(ignoreSelector)) continue;
    textNodes.push(textNode);
  }

  for (const textNode of textNodes) {
    const text = textNode.textContent ?? '';
    const parent = textNode.parentElement;
    if (!parent || !text) continue;

    const graphemes: Array<{ end: number; letter: string }> = [];
    let cursor = 0;
    const segments = segmenter
      ? Array.from(segmenter.segment(text), (s) => s.segment)
      : Array.from(text);

    for (const seg of segments) {
      cursor += seg.length;
      if (seg.trim()) {
        graphemes.push({ end: cursor, letter: seg });
      }
    }
    if (!graphemes.length) continue;

    const preserveWs = /^(pre|pre-wrap|break-spaces)$/.test(getComputedStyle(parent).whiteSpace);
    const anchor = document.createElement('span');
    const probe = document.createElement('span');
    Object.assign(probe.style, {
      position: 'absolute',
      top: '0',
      left: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
      whiteSpace: preserveWs ? 'pre' : 'nowrap',
    });

    const fragments = graphemes.flatMap(({ end, letter }) => [text.slice(0, end), letter]);
    for (const frag of fragments) {
      const span = document.createElement('span');
      span.style.cssText = 'display:block;width:max-content;margin:0;padding:0;border:0';
      span.textContent = frag;
      probe.appendChild(span);
    }

    textNode.before(anchor);
    parent.appendChild(probe);

    const anchorLeft = anchor.getBoundingClientRect().left;
    const widths = Array.from(probe.children, (el) => el.getBoundingClientRect().width);

    anchor.remove();
    probe.remove();

    for (let i = 0; i < graphemes.length; i++) {
      offsets.push(anchorLeft + widths[2 * i] - widths[2 * i + 1]);
    }
  }

  return offsets;
}

/**
 * Restores optical kerning onto SplitText `.reveal-char` spans by adjusting
 * `marginRight` in `em` units where character positions drifted from native layout.
 * Exact port of `wl` from `dvl-shell.js` L709-717.
 */
export function applyKerningCorrection(chars: HTMLElement[], targetOffsets: number[]): void {
  if (chars.length !== targetOffsets.length || chars.length === 0) return;

  const actualLefts = chars.map((el) => el.getBoundingClientRect().left);
  const fontSizes = chars.map((el) => parseFloat(getComputedStyle(el).fontSize) || 16);

  for (let i = 0; i < chars.length - 1; i++) {
    const cur = chars[i];
    const next = chars[i + 1];
    if (!next || next.parentElement !== cur.parentElement) continue;
    const delta = targetOffsets[i + 1] - targetOffsets[i] - (actualLefts[i + 1] - actualLefts[i]);
    if (Math.abs(delta) > 0.01) {
      cur.style.marginRight = `${delta / fontSizes[i]}em`;
    }
  }
}

function extractAccessibleText(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
  clone.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
  clone.querySelectorAll('[data-reveal]').forEach((rev) => rev.append(' '));
  return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function createAccessibleMirrors(root: HTMLElement): AccessibleMirrorRecord[] {
  const targets = new Set<HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-reveal="heading"], [data-reveal="text"]')) {
    const heading = el.parentElement?.closest<HTMLElement>('h1, h2, h3, h4, h5, h6');
    targets.add(heading && root.contains(heading) ? heading : el);
  }

  const records: AccessibleMirrorRecord[] = [];
  for (const el of targets) {
    if (el.closest('[aria-hidden="true"]')) continue;
    const headingMatch = /^H([1-6])$/.exec(el.tagName);
    const level = headingMatch?.[1];
    const mirror = document.createElement(level ? 'span' : el.tagName);
    if (level) {
      mirror.setAttribute('role', 'heading');
      mirror.setAttribute('aria-level', level);
    }
    mirror.className = 'sr-only';
    mirror.textContent = extractAccessibleText(el);

    let movedId: string | null = null;
    if (el.id) {
      movedId = el.id;
      mirror.id = el.id;
      el.removeAttribute('id');
    }
    el.setAttribute('aria-hidden', 'true');
    el.after(mirror);
    records.push({ original: el, mirror, movedId });
  }
  return records;
}

function restoreAccessibleMirrors(records: AccessibleMirrorRecord[]): void {
  for (const rec of records) {
    rec.mirror.remove();
    rec.original.removeAttribute('aria-hidden');
    if (rec.movedId && !rec.original.id) {
      rec.original.id = rec.movedId;
    }
  }
}

function fadeRange(value: number, [start, end]: Vec2): number {
  return hermite((value - start) / (end - start));
}

/**
 * Imperative reveal controller matching production `ub` (au-part2-components.js L818-1034).
 *
 * Splits `[data-reveal="heading"]`, `[data-reveal="text"]`, and `[data-reveal="block"]`
 * descendants inside `rootEl`, preserves optical kerning, mirrors accessible text for
 * screen readers, and scrubs progress smoothly with critically damped reversible lag.
 */
export function createRevealController(
  rootEl: HTMLElement,
  getProgress: () => number,
  options: RevealOptions = {}
): RevealHandle {
  let destroyed = false;
  let splits: SplitText[] = [];
  let timeline: gsap.core.Timeline | null = null;
  let charItems: CharTrackItem[] = [];
  let mirrors: AccessibleMirrorRecord[] = [];
  let resizeObserver: ResizeObserver | null = null;
  let lastWidth = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let settleDeadline = 0;

  const introGate = { at: options.intro ? 0 : 1 };
  let introTween: gsap.core.Tween | null = null;
  let introTriggered = !options.intro;
  let built = false;

  // Reversible damped spring lag state
  let targetProgress = 0;
  let lagSpring: SpringState = { x: 0, v: 0 };
  let hasInitializedProgress = false;
  let tickerActive = false;
  let reversing = false;
  let peakProgress = -1;
  let lastReverseTime = -Infinity;

  const isReduced = () => prefersReducedMotion();
  const isInstant = () => isReduced() || Boolean(options.scatter);

  const queryReveal = (root: HTMLElement, mode: string): HTMLElement[] => {
    const found = Array.from(root.querySelectorAll<HTMLElement>(`[data-reveal="${mode}"]`));
    if (root.getAttribute('data-reveal') === mode) {
      found.unshift(root);
    }
    return found;
  };

  const evalCharEnvelope = (item: CharTrackItem, u: number): number => {
    if (reversing) {
      return item.turned > 0
        ? item.base * REVEAL_CONFIG.letters.out(Math.min(1, u / item.turned))
        : 0;
    }
    if (item.turned >= 1) return item.base;
    return item.base + (1 - item.base) * item.ease(Math.max(0, (u - item.turned) / (1 - item.turned)));
  };

  const render = () => {
    if (destroyed) return;

    const lagged = options.lags
      ? options.lags * Math.tanh(lagSpring.x / options.lags)
      : lagSpring.x;
    const effective = Math.min(introGate.at, targetProgress - lagged);
    const clampedEffective = Math.max(0, effective);

    timeline?.progress(clampedEffective);

    if (timeline && charItems.length > 0) {
      const time = clampedEffective * timeline.duration();

      if (reversing ? clampedEffective < peakProgress : clampedEffective > peakProgress) {
        peakProgress = clampedEffective;
      }

      const crossedTurn = (reversing ? clampedEffective - peakProgress : peakProgress - clampedEffective) > REVEAL_CONFIG.turn;
      if (crossedTurn) {
        reversing = !reversing;
        peakProgress = clampedEffective;
      }

      const { fade } = REVEAL_CONFIG.letters;
      for (const item of charItems) {
        if (crossedTurn) {
          item.turned = item.u;
          item.base = item.f;
        }
        const u = Math.min(1, Math.max(0, (time - item.start) / Math.max(1e-6, item.duration)));
        const f = evalCharEnvelope(item, u);
        item.u = u;
        item.f = f;

        const alpha = item.rise
          ? fadeRange(u, fade.u) * fadeRange(f, fade.f)
          : hermite(u / (item.fades ?? 1));

        const signature = `${f.toFixed(4)} ${alpha.toFixed(3)}`;
        if (signature !== item.was) {
          item.was = signature;
          item.set.o(Math.max(REVEAL_CONFIG.faint, alpha));
          if (item.rise) {
            item.set.y(item.rise.yPercent * (1 - f));
            item.set.sy(1 + (item.rise.scaleY - 1) * (1 - f));
          } else {
            const s = 1 + ((item.grow ?? 1) - 1) * (1 - f);
            item.set.sx(s);
            item.set.sy(s);
          }
        }
      }
    }

    rootEl.style.visibility = effective > 0 ? 'visible' : 'hidden';
  };

  const onTick = (_time: number, deltaMs: number) => {
    if (destroyed) {
      gsap.ticker.remove(onTick);
      tickerActive = false;
      return;
    }

    const dt = Math.min(0.1, deltaMs / 1000);
    if (performance.now() - lastReverseTime < REVEAL_CONFIG.back * 1000) {
      const decay = Math.exp(-REVEAL_CONFIG.holds * dt);
      lagSpring = {
        x: Math.max(0, lagSpring.x + (lagSpring.v * (1 - decay)) / REVEAL_CONFIG.holds),
        v: lagSpring.v * decay,
      };
    } else {
      lagSpring = stepCriticalSpring(lagSpring, 0, dt, options.lands ?? REVEAL_CONFIG.lands);
    }

    if (isSpringSettled(lagSpring, 0)) {
      lagSpring = { x: 0, v: 0 };
    }

    render();

    if (lagSpring.x === 0 && lagSpring.v === 0) {
      gsap.ticker.remove(onTick);
      tickerActive = false;
    }
  };

  const startIntroTween = () => {
    if (destroyed || !timeline || introTriggered) return;
    introTriggered = true;
    const dur = Math.max(0.01, timeline.duration() / REVEAL_CONFIG.intro);
    introTween?.kill();
    introTween = gsap.to(introGate, {
      at: 1,
      duration: dur,
      ease: 'none',
      onUpdate: render,
      onComplete: () => {
        options.played?.();
      },
    });
  };

  const pushProgress = (explicit?: number) => {
    if (destroyed) return;

    // Check deferred intro predicate on every update if provided as a function
    if (built && !introTriggered && typeof options.intro === 'function' && options.intro()) {
      startIntroTween();
    }

    const raw = explicit !== undefined ? explicit : getProgress();
    const next = clamp(raw, 0, 1);

    if (hasInitializedProgress && !isInstant() && next > targetProgress) {
      lagSpring = {
        x: lagSpring.x + (next - targetProgress),
        v: lagSpring.v,
      };
    }
    if (next < targetProgress) {
      lastReverseTime = performance.now();
    }
    hasInitializedProgress = true;
    targetProgress = next;

    if (lagSpring.x > targetProgress) {
      lagSpring = { x: targetProgress, v: 0 };
    }

    if (!tickerActive) {
      tickerActive = true;
      gsap.ticker.add(onTick);
    }

    // Immediate render so first frame is never stale
    render();
  };

  const clearSplit = () => {
    timeline?.kill();
    timeline = null;
    charItems = [];
    for (const split of splits.reverse()) {
      split.revert();
    }
    splits = [];
  };

  const build = async (yieldFn?: () => Promise<void>) => {
    const headings = queryReveal(rootEl, 'heading');
    const texts = queryReveal(rootEl, 'text');
    const blocks = queryReveal(rootEl, 'block');

    const tl = gsap.timeline({
      paused: true,
      defaults: { force3D: false },
    });

    const markTime = (at: number) => {
      tl.call(() => {}, undefined, at);
    };

    if (isReduced()) {
      const targets = [...headings, ...texts, ...blocks];
      if (targets.length > 0) {
        tl.fromTo(
          targets,
          { autoAlpha: 0 },
          { autoAlpha: 1, duration: REVEAL_CONFIG.still, ease: 'none' }
        );
      }
      timeline = tl;
      return;
    }

    const aborted = async () => {
      if (yieldFn) await yieldFn();
      return destroyed;
    };

    for (const heading of headings) {
      if (await aborted()) return;
      const kerning = measureGraphemeOffsets(heading, '[data-reveal-whole]');
      const split = SplitText.create(heading, {
        type: 'lines, words, chars',
        linesClass: 'reveal-line',
        wordsClass: 'reveal-word',
        charsClass: 'reveal-char',
        ignore: '[data-reveal-whole]',
        aria: 'none',
      });
      splits.push(split);
      applyKerningCorrection(
        Array.from(heading.querySelectorAll<HTMLElement>('.reveal-char')),
        kerning
      );
    }

    for (const text of texts) {
      if (await aborted()) return;
      const split = SplitText.create(text, {
        type: 'lines',
        mask: 'lines',
        linesClass: 'reveal-line',
        aria: 'none',
      });
      splits.push(split);
    }

    const chars = headings.flatMap((h) =>
      Array.from(h.querySelectorAll<HTMLElement>('.reveal-char, [data-reveal-whole]'))
    );
    const lineGroups = texts.map((t) => Array.from(t.querySelectorAll<HTMLElement>('.reveal-line')));
    const blockGroups = blocks.map((b) => Array.from(b.children) as HTMLElement[]);

    const registerChar = (
      el: HTMLElement,
      start: number,
      duration: number,
      cfg: { ease: (t: number) => number; rise?: { yPercent: number; scaleY: number }; grow?: number; fades?: number }
    ) => {
      gsap.set(el, {
        transformOrigin: cfg.rise ? '50% 0%' : '50% 50%',
        opacity: 0,
        ...(cfg.rise ?? { scale: cfg.grow ?? 1 }),
      });
      const qs = (prop: string) => gsap.quickSetter(el, prop) as (v: number) => void;
      charItems.push({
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

    const addGroupStagger = (
      groups: HTMLElement[][],
      fromVars: gsap.TweenVars,
      toVars: gsap.TweenVars,
      timing: { duration: number; stagger: number; ease: string },
      at: number
    ): number => {
      let cursor = at;
      let maxEnd = at;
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
      return maxEnd - at;
    };

    let cursor = 0;

    if (await aborted()) return;

    if (options.scatter) {
      const { fade, follow, leads, room, grow } = REVEAL_CONFIG.scatter;
      let idx = 0;
      for (const heading of headings) {
        const leadEl = heading.querySelector<HTMLElement>('[data-reveal-lead]');
        const headingChars = Array.from(
          heading.querySelectorAll<HTMLElement>('.reveal-char, [data-reveal-whole]')
        ).filter((el) => el !== leadEl);

        for (const ch of headingChars) {
          const start = cursor + scatterHash(idx++) * (1 - fade);
          registerChar(ch, start, grow.duration, {
            ease: grow.ease,
            grow: grow.from,
            fades: fade / grow.duration,
          });
          markTime(start + fade);
        }

        if (leadEl && headingChars.length > 0) {
          const dx =
            headingChars[0].getBoundingClientRect().left - leadEl.getBoundingClientRect().left;
          tl.fromTo(headingChars, { x: -dx }, { x: 0, duration: leads, ease: room }, cursor + 1);
          registerChar(leadEl, cursor + 1 + leads * 0.65, leads * 0.55, {
            ease: grow.ease,
            grow: grow.arrow,
            fades: 0.4,
          });
        }
        cursor += follow + (leadEl ? leads : 0);
      }
    } else if (chars.length > 0) {
      const { from, duration, stagger, ease, showed, lead } = REVEAL_CONFIG.letters;
      if (options.placed) {
        for (const ch of chars) {
          const [start, end] = options.placed(ch);
          registerChar(ch, start, Math.max(1e-4, end - start), { ease, rise: from });
        }
        markTime(1);
        cursor = 1;
      } else {
        for (let i = 0; i < chars.length; i++) {
          registerChar(chars[i], cursor + i * stagger, duration, { ease, rise: from });
        }
        markTime(cursor + (chars.length - 1) * stagger + showed);
        cursor += ((chars.length - 1) * stagger + lead) * REVEAL_CONFIG.overlap;
      }
    }

    if (await aborted()) return;

    cursor +=
      addGroupStagger(lineGroups, REVEAL_CONFIG.lines.from, { yPercent: 0 }, REVEAL_CONFIG.lines, cursor) *
      REVEAL_CONFIG.overlap;

    addGroupStagger(
      blockGroups,
      REVEAL_CONFIG.blocks.from,
      { yPercent: 0 },
      REVEAL_CONFIG.lines,
      cursor
    );

    const allTargets = [...headings, ...texts, ...blocks];
    if (allTargets.length > 0) {
      gsap.set(allTargets, { visibility: 'inherit' });
    }

    timeline = tl;
    reversing = false;
    peakProgress = -1;
  };

  const rebuildIfResized = () => {
    if (destroyed || !timeline) return;
    if (rootEl.offsetWidth !== lastWidth) {
      lastWidth = rootEl.offsetWidth;
      clearSplit();
      void build().then(() => {
        if (!destroyed) render();
      });
    }
  };

  const pollSettle = () => {
    settleTimer = undefined;
    const remaining = settleDeadline - performance.now();
    if (remaining > 1) {
      settleTimer = setTimeout(pollSettle, remaining);
    } else {
      rebuildIfResized();
    }
  };

  // Async initialization matching production `ub`
  void (async () => {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise<void>((resolve) => setTimeout(resolve, REVEAL_CONFIG.font * 1000)),
      ]);
    }
    await nextFrame();
    if (destroyed) return;

    mirrors = createAccessibleMirrors(rootEl);

    try {
      await build(nextFrame);
      if (destroyed) return;
    } catch (err) {
      console.warn('Reveal SplitText failed, falling back to visible text', err);
      clearSplit();
      gsap.set(rootEl.querySelectorAll('[data-reveal]'), { visibility: 'inherit' });
      introGate.at = 1;
      built = true;
      render();
      options.played?.();
      return;
    }

    built = true;
    lastWidth = rootEl.offsetWidth;

    if (options.intro) {
      const readyNow = options.intro === true || options.intro();
      if (readyNow) {
        startIntroTween();
      }
    } else {
      options.played?.();
    }

    pushProgress();

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        settleDeadline = performance.now() + REVEAL_CONFIG.settle * 1000;
        if (settleTimer === undefined) {
          settleTimer = setTimeout(pollSettle, REVEAL_CONFIG.settle * 1000);
        }
      });
      resizeObserver.observe(rootEl);
    }
  })();

  return {
    update: pushProgress,
    playIntro: () => {
      if (built) {
        startIntroTween();
      } else {
        // Ensure once build completes, intro starts immediately
        options.intro = true;
      }
    },
    refresh: () => {
      lastWidth = -1;
      rebuildIfResized();
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      gsap.ticker.remove(onTick);
      tickerActive = false;
      introTween?.kill();
      introTween = null;
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer);
        settleTimer = undefined;
      }
      resizeObserver?.disconnect();
      resizeObserver = null;
      clearSplit();
      restoreAccessibleMirrors(mirrors);
      mirrors = [];
    },
  };
}

/**
 * Wires standalone `[data-reveal]` elements inside `root` (skipping anything inside
 * `.story__stage`, which is driven directly by the master scroll timeline) to
 * ScrollTrigger-driven reveals. Returns a cleanup function.
 */
export function setupScrollReveals(root: HTMLElement): () => void {
  const handles: RevealHandle[] = [];
  const triggers: ScrollTrigger[] = [];

  const candidates = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]')).filter(
    (el) => !el.closest('.story__stage')
  );

  // Group by nearest section or container so headings/texts reveal together cleanly
  const groups = new Set<HTMLElement>();
  for (const el of candidates) {
    const host = el.closest<HTMLElement>('section, footer, [data-reveal-group]') ?? el;
    groups.add(host);
  }

  for (const group of groups) {
    let progress = 0;
    const handle = createRevealController(group, () => progress);
    handles.push(handle);

    const st = ScrollTrigger.create({
      trigger: group,
      start: 'top 85%',
      end: 'top 35%',
      onEnter: () => {
        progress = 1;
        handle.update(1);
      },
      onUpdate: (self) => {
        if (self.progress > progress) {
          progress = self.progress;
          handle.update(progress);
        }
      },
    });
    triggers.push(st);
  }

  return () => {
    for (const st of triggers) st.kill();
    for (const h of handles) h.destroy();
  };
}

/**
 * Imperatively reveals a single element using premotio's spring typography engine.
 */
export function revealElement(
  el: HTMLElement,
  mode: RevealMode = 'heading'
): RevealHandle {
  const isScatter = mode === 'scatter';
  const attrMode = isScatter ? 'heading' : mode;
  if (!el.hasAttribute('data-reveal') && !el.querySelector('[data-reveal]')) {
    el.setAttribute('data-reveal', attrMode);
  }
  return createRevealController(el, () => 1, {
    intro: true,
    scatter: isScatter,
  });
}

/**
 * Pauses CSS keyframe marquee animation when offscreen or inactive (exact port of `db`).
 */
export function createMarqueePauseObserver(
  el: HTMLElement,
  isActive: () => boolean = () => true
): { update: () => void; destroy: () => void } {
  let intersecting = false;

  const sync = () => {
    const nextState = intersecting && isActive() ? 'running' : 'paused';
    if (el.style.animationPlayState !== nextState) {
      el.style.animationPlayState = nextState;
    }
  };

  let observer: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver((entries) => {
      intersecting = Boolean(entries[entries.length - 1]?.isIntersecting);
      sync();
    });
    observer.observe(el);
  } else {
    intersecting = true;
  }

  sync();

  return {
    update: sync,
    destroy: () => {
      observer?.disconnect();
      observer = null;
    },
  };
}
