import { useEffect, useRef } from 'react';
import type {
  AgentTurnConfig,
  AgentsAnchorRects,
  StoryController,
  StorySceneStatus,
} from '../../types/story';
import { clamp, quintic, rangeProgress } from '../../engine/math';
import {
  CUSTOMIZATION_LAYOUT,
  DEVICES_CONFIG,
  agentsProgressToCustomStep,
  computeAgentsState,
  computeCustomizationLayoutRects,
} from '../../engine/timeline';
import { createRevealController } from './HeroSection';

const BADGES = [
  { name: 'Claude', icon: '/svg/claude-24.svg' },
  { name: 'ChatGPT', icon: '/svg/chatgpt-24.svg' },
  { name: 'Cursor', icon: '/svg/cursor-24.svg' },
] as const;

const TURNS: readonly AgentTurnConfig[] = [
  {
    prompt: 'Start with Ring 07 and my nine posters.',
    thumb: '/customization/ring-07-thumb.webp',
    tool: 'premotio / add_shot',
    detail: 'Ring 07, 9 pictures',
    reply: 'Added a shot: Ring 07, 20 s',
    toast: 'added a shot',
    outline: [0.216, 0.918, 0.54, 0.07],
    at: [0.3, 0.955],
  },
  {
    prompt: 'Add two more shots.',
    thumb: '/pictures/3.webp',
    tool: 'premotio / add_shot ×2',
    detail: 'Ring 03, Ring 04',
    reply: 'Added two shots – 41.9 s in all',
    toast: 'added 2 shots',
    outline: [0.45, 0.918, 0.3062, 0.07],
    at: [0.74, 0.96],
  },
  {
    prompt: 'Whip between the shots.',
    thumb: '/pictures/7.webp',
    tool: 'premotio / update_shot',
    detail: 'Whip transition, 0.6 s',
    reply: 'Both joins are a Whip now',
    toast: '2 transitions',
    outline: [0.772, 0.48, 0.0745, 0.099],
    at: [0.82, 0.55],
  },
  {
    prompt: 'Put my soundtrack under it.',
    thumb: '/pictures/5.webp',
    tool: 'premotio / set_sound',
    detail: 'soundtrack.mp3, 0:00–0:24',
    reply: 'Added soundtrack.mp3',
    toast: 'added a sound',
    outline: [0.216, 0.942, 0.2995, 0.045],
    at: [0.42, 0.965],
  },
];

const WORDS_IN: readonly [number, number] = [0.15, 0.24];
const WORDS_OUT: readonly [number, number] = [0.38, 0.45];
const CHAT_IN: readonly [number, number] = [0.17, 0.24];
const BADGE_TIMING = { from: 0.16, each: 0.02, takes: 0.05 } as const;
const TOAST_FADE = 0.02;

function px(val: number): string {
  return `${val.toFixed(2)}px`;
}

export interface AgentsSectionProps {
  controller: StoryController;
  sceneStatus: StorySceneStatus;
}

export function AgentsSection({ controller }: AgentsSectionProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const wordsRef = useRef<HTMLDivElement | null>(null);
  const talkRef = useRef<HTMLDivElement | null>(null);
  const chatRef = useRef<HTMLDivElement | null>(null);
  const captionsRef = useRef<HTMLDivElement | null>(null);
  const turnsRef = useRef<HTMLDivElement | null>(null);
  const toastsRef = useRef<HTMLDivElement | null>(null);
  const outlinesRef = useRef<HTMLDivElement | null>(null);
  const handRef = useRef<HTMLDivElement | null>(null);
  const caretRef = useRef<HTMLSpanElement | null>(null);
  const typedWrapRef = useRef<HTMLSpanElement | null>(null);
  const typedSpanRef = useRef<HTMLSpanElement | null>(null);
  const placeholderRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    const frameEl = frameRef.current;
    const wordsEl = wordsRef.current;
    const talkEl = talkRef.current;
    const chatEl = chatRef.current;
    const captionsEl = captionsRef.current;
    const turnsEl = turnsRef.current;
    const toastsEl = toastsRef.current;
    const outlinesEl = outlinesRef.current;
    const handEl = handRef.current;
    const caretEl = caretRef.current;
    if (
      !root ||
      !frameEl ||
      !wordsEl ||
      !talkEl ||
      !chatEl ||
      !captionsEl ||
      !turnsEl ||
      !toastsEl ||
      !outlinesEl ||
      !handEl ||
      !caretEl
    ) {
      return;
    }

    const compactQuery = window.matchMedia(
      '(width <= 768px), (width <= 1024px) and (height < 948px)'
    );
    let isCompact = compactQuery.matches;

    const styleCache = new WeakMap<HTMLElement, string>();
    const setCss = (el: HTMLElement | null, cssText: string) => {
      if (!el) return;
      if (styleCache.get(el) !== cssText) {
        styleCache.set(el, cssText);
        el.style.cssText = cssText;
      }
    };

    const anchors: AgentsAnchorRects = {
      panel: { left: 0, top: 0, width: 0, height: 0 },
      frame: { left: 0, top: 0, width: 0, height: 0 },
      shot: { left: 0, top: 0, width: 0, height: 0 },
      picture: { left: 0, top: 0, width: 0, height: 0 },
    };
    const stageSize = { width: 0, height: 0 };
    let handWidth = handEl.offsetWidth;
    let caretIntersecting = true;
    let lastTyped = '';

    const captionEls = Array.from(captionsEl.querySelectorAll<HTMLElement>('.agents__caption'));
    const turnEls = Array.from(turnsEl.querySelectorAll<HTMLElement>('.agents__turn'));
    const toastEls = Array.from(toastsEl.querySelectorAll<HTMLElement>('.agents__toast'));
    const outlineEls = Array.from(outlinesEl.querySelectorAll<HTMLElement>('.agents__outline'));

    const initial = computeAgentsState(controller.getFrame().heights);
    const reveal = createRevealController(
      wordsEl,
      rangeProgress(initial.progress, WORDS_IN) * (1 - rangeProgress(initial.progress, WORDS_OUT))
    );

    const updateCaretState = (progress: number, devicesClear: number) => {
      const active =
        caretIntersecting &&
        progress > 0 &&
        devicesClear < 1 &&
        rangeProgress(progress, CHAT_IN) > 0;
      const nextState = active ? 'running' : 'paused';
      if (caretEl.style.animationPlayState !== nextState) {
        caretEl.style.animationPlayState = nextState;
      }
    };

    const paintCanvasOverlays = (progress: number) => {
      const turnTimings = CUSTOMIZATION_LAYOUT.agents.turns;
      if (!stageSize.width || progress < CUSTOMIZATION_LAYOUT.agents.opens[0]) {
        setCss(handEl, 'visibility:hidden;');
        for (const el of toastEls) setCss(el, 'opacity:0;');
        for (const el of outlineEls) setCss(el, 'opacity:0;');
        return;
      }

      const projected = computeCustomizationLayoutRects(
        stageSize,
        anchors.panel,
        1,
        agentsProgressToCustomStep(progress),
        anchors
      );
      const { shot, stage } = projected;

      const alphas = turnTimings.map((timing, idx) => {
        const nextStart = turnTimings[idx + 1]?.sends[0] ?? 2;
        const fadeIn = quintic(
          rangeProgress(progress, [timing.changes[0], timing.changes[0] + TOAST_FADE])
        );
        const fadeOut =
          1 - quintic(rangeProgress(progress, [nextStart - TOAST_FADE, nextStart]));
        return fadeIn * fadeOut;
      });

      toastEls.forEach((toastEl, idx) => {
        const a = alphas[idx] ?? 0;
        setCss(
          toastEl,
          `left:${px(stage.left + stage.width / 2)};top:${px(stage.top + stage.height * 0.95)};opacity:${a.toFixed(3)};--pop:${(0.8 + 0.2 * a).toFixed(4)};`
        );
      });

      outlineEls.forEach((outlineEl, idx) => {
        const [ox, oy, ow, oh] = TURNS[idx].outline;
        const a = alphas[idx] ?? 0;
        setCss(
          outlineEl,
          `left:${px(shot.left + ox * shot.width)};top:${px(shot.top + oy * shot.height)};width:${px(ow * shot.width)};height:${px(oh * shot.height)};opacity:${a.toFixed(3)};`
        );
      });

      let [cx, cy] = TURNS[0].at;
      turnTimings.forEach((timing, idx) => {
        const moveT = idx > 0 ? quintic(rangeProgress(progress, timing.changes)) : 1;
        cx += (TURNS[idx].at[0] - cx) * moveT;
        cy += (TURNS[idx].at[1] - cy) * moveT;
      });

      const handOpacity = quintic(
        rangeProgress(progress, [
          turnTimings[0].changes[0],
          turnTimings[0].changes[0] + TOAST_FADE,
        ])
      );
      const handLeft = shot.left + cx * shot.width;
      const handTop = shot.top + cy * shot.height;
      const flip = clamp((handLeft + handWidth - stageSize.width + 8) / 30, 0, 1);

      setCss(
        handEl,
        `left:${px(handLeft)};top:${px(handTop)};opacity:${handOpacity.toFixed(3)};--flip:${flip.toFixed(3)};`
      );
    };

    const paint = (heights: number) => {
      const state = computeAgentsState(heights);
      const { progress, devicesClear, visible, open, late, chatCome, wordsFadeOut } = state;

      reveal.setTarget(rangeProgress(progress, WORDS_IN) * (1 - rangeProgress(progress, WORDS_OUT)));
      updateCaretState(progress, devicesClear);

      setCss(
        root,
        `visibility:${visible ? 'visible' : 'hidden'};--open:${open.toFixed(4)};--late:${late.toFixed(4)};${
          devicesClear > 0 && visible ? `opacity:${(1 - devicesClear).toFixed(4)};` : ''
        }`
      );
      setCss(
        talkEl,
        devicesClear > 0 && visible ? `transform:scale(${(1 + 0.04 * devicesClear).toFixed(4)});` : ''
      );
      setCss(chatEl, `opacity:${chatCome.toFixed(3)};--come:${chatCome.toFixed(4)};`);

      captionEls.forEach((badgeEl, idx) => {
        const start = BADGE_TIMING.from + idx * BADGE_TIMING.each;
        const popIn = quintic(rangeProgress(progress, [start, start + BADGE_TIMING.takes]));
        const opacity = popIn * (1 - (idx === 0 ? late : wordsFadeOut));
        setCss(badgeEl, `opacity:${opacity.toFixed(3)};--pop:${(0.6 + 0.4 * popIn).toFixed(4)};`);
      });

      const turnTimings = CUSTOMIZATION_LAYOUT.agents.turns;
      const saidWeights = turnTimings.map((t) => quintic(rangeProgress(progress, t.sends)));
      const totalSaid = saidWeights.reduce((acc, val) => acc + val, 0);
      const maxVisible = isCompact ? 1 : 2;
      const gone = Math.max(0, totalSaid - maxVisible);

      setCss(turnsEl, `--gone:${gone.toFixed(4)};`);

      turnEls.forEach((turnEl, idx) => {
        const slot = idx - gone;
        const older = clamp(totalSaid - (idx + 1), 0, 1);
        const opacity = clamp(1 + slot * 2, 0, 1) * (1 - 0.55 * older);
        const reply = quintic(rangeProgress(progress, turnTimings[idx].replies));
        setCss(
          turnEl,
          `opacity:${opacity.toFixed(3)};--slot:${slot.toFixed(4)};--older:${older.toFixed(4)};--said:${saidWeights[idx].toFixed(4)};--reply:${reply.toFixed(4)};`
        );
      });

      // Live character-by-character typing directly into refs (zero React re-renders)
      let typed = '';
      let activeTypingIdx = -1;
      for (let i = 0; i < turnTimings.length; i++) {
        if (progress >= turnTimings[i].types[0]) activeTypingIdx = i;
      }
      if (activeTypingIdx >= 0 && progress < turnTimings[activeTypingIdx].sends[0]) {
        const prompt = TURNS[activeTypingIdx].prompt;
        const charCount = Math.round(
          rangeProgress(progress, turnTimings[activeTypingIdx].types) * prompt.length
        );
        typed = prompt.slice(0, charCount);
      }

      if (typed !== lastTyped) {
        lastTyped = typed;
        if (typedSpanRef.current) typedSpanRef.current.textContent = typed;
        if (typedWrapRef.current) typedWrapRef.current.style.display = typed ? '' : 'none';
        if (placeholderRef.current) placeholderRef.current.style.display = typed ? 'none' : '';
      }

      paintCanvasOverlays(progress);
    };

    const measure = () => {
      const frameRect = frameEl.getBoundingClientRect();
      stageSize.width = frameRect.width;
      stageSize.height = root.clientHeight;
      handWidth = handEl.offsetWidth;

      const names: Array<keyof AgentsAnchorRects> = ['panel', 'frame', 'shot', 'picture'];
      for (const name of names) {
        const rect = frameEl
          .querySelector<HTMLElement>(`[data-story="agents-${name}"]`)
          ?.getBoundingClientRect();
        if (rect) {
          anchors[name] = {
            left: rect.left - frameRect.left,
            top: rect.top - frameRect.top,
            width: rect.width,
            height: rect.height,
          };
        }
      }
      paint(controller.getFrame().heights);
    };

    const onMediaChange = (ev: MediaQueryListEvent) => {
      isCompact = ev.matches;
      paint(controller.getFrame().heights);
    };
    compactQuery.addEventListener('change', onMediaChange);

    const caretObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            caretIntersecting = Boolean(entries[entries.length - 1]?.isIntersecting);
            const st = computeAgentsState(controller.getFrame().heights);
            updateCaretState(st.progress, st.devicesClear);
          })
        : null;
    caretObserver?.observe(caretEl);

    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(root);
    ro?.observe(handEl);

    const unsubscribe = controller.subscribe((frame) => {
      paint(frame.heights);
    });

    // Keep DEVICES_CONFIG referenced for exact clear timing parity
    void DEVICES_CONFIG.clear;

    return () => {
      unsubscribe();
      ro?.disconnect();
      caretObserver?.disconnect();
      compactQuery.removeEventListener('change', onMediaChange);
      reveal.destroy();
    };
  }, [controller]);

  return (
    <section id="mcp" ref={rootRef} className="agents" aria-labelledby="agents-title">
      <div ref={frameRef} className="agents__frame" data-tall="">
        <div className="agents__panel" data-story="agents-panel" aria-hidden="true" />
        <div className="agents__grown" data-story="agents-frame" aria-hidden="true" />
        <div className="agents__shot" data-story="agents-shot" aria-hidden="true" />
        <div className="agents__picture" data-story="agents-picture" aria-hidden="true" />

        <div ref={talkRef} className="agents__talk">
          <div ref={wordsRef} className="agents__words">
            <h2 id="agents-title" className="agents__title" data-reveal="heading">
              Connect your AI agent through
              <br />
              <span className="agents__title-arrow" aria-hidden="true">
                →{' '}
              </span>
              MCP
            </h2>
            <p className="agents__text agents__text--first" data-reveal="text">
              It can build the sequence inside the editor while you stay in charge of the direction
            </p>
            <p className="agents__text agents__text--second" data-reveal="text">
              Give it the assets, the brief and the constraints.
            </p>
          </div>

          <div ref={captionsRef} className="agents__captions" aria-hidden="true">
            {BADGES.map((badge, idx) => (
              <span key={badge.name} className={`agents__caption agents__caption--${idx}`}>
                <img className="agents__icon" src={badge.icon} alt="" />
                {badge.name}
              </span>
            ))}
          </div>

          <div ref={chatRef} className="agents__chat" aria-hidden="true">
            <div className="agents__head">
              <img
                className="logo-mark"
                src="/svg/mark.svg"
                width={22}
                height={22}
                style={{ width: '1.375rem', height: '1.375rem' }}
                alt=""
              />
              <span className="agents__label">premotio</span>
              <span className="agents__label agents__label--times">×</span>
              <img className="agents__agent" src="/svg/claude-16.svg" alt="" />
              <span className="agents__label">Claude</span>
              <span className="agents__label agents__label--state">Connected</span>
            </div>

            <div ref={turnsRef} className="agents__body">
              <div className="agents__history">
                <span className="agents__line" />
                <span className="agents__line agents__line--short" />
              </div>

              {TURNS.map((turn) => (
                <div key={turn.prompt} className="agents__turn">
                  <span className="agents__message">{turn.prompt}</span>
                  <div className="agents__tool">
                    <img className="agents__thumb" src={turn.thumb} alt="" />
                    <span className="agents__call">{turn.tool}</span>
                    <span className="agents__detail">{turn.detail}</span>
                  </div>
                  <span className="agents__answer">{turn.reply}</span>
                </div>
              ))}
            </div>

            <div className="agents__input">
              <span ref={typedWrapRef} className="agents__typed" style={{ display: 'none' }}>
                <span ref={typedSpanRef} />
              </span>
              <span ref={caretRef} className="agents__caret" />
              <span ref={placeholderRef} className="agents__placeholder">
                Describe a change…
              </span>
              <span className="agents__send">
                <img className="agents__arrow" src="/svg/send-arrow.svg" alt="" />
              </span>
            </div>
          </div>
        </div>

        <div ref={toastsRef} aria-hidden="true">
          {TURNS.map((turn) => (
            <span key={turn.toast} className="agents__toast">
              <span>Claude changed “Untitled loop”: {turn.toast}</span>
              <span className="agents__undo">Undo</span>
            </span>
          ))}
        </div>

        <div ref={outlinesRef} aria-hidden="true">
          {TURNS.map((turn) => (
            <span key={turn.toast} className="agents__outline" />
          ))}
        </div>

        <div ref={handRef} className="agents__hand" aria-hidden="true">
          <img className="agents__pointer" src="/svg/cursor-pointer.svg" alt="" />
          <span className="agents__tag">
            <img className="agents__mark" src="/svg/claude-14.svg" alt="" />
            Claude
          </span>
        </div>
      </div>
    </section>
  );
}
