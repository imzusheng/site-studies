import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { AppButton } from './AppButton';
import { AppLink } from './AppLink';

export interface AppNavProps {
  revealed?: boolean;
  onNavigate?: (hash: string) => void;
}

const APP_URL = 'https://app.premotio.com';
const SIGN_IN_URL = `${APP_URL}/?signin`;

const NAV_LINKS = [
  { label: 'Library', hash: '#library', href: '/#library' },
  { label: 'How it works', hash: '#how-it-works', href: '/#how-it-works' },
  { label: 'MCP', hash: '#mcp', href: '/#mcp' },
  { label: 'Pricing', hash: '#pricing', href: '/#pricing' },
  { label: 'Contact', hash: '#contact', href: '/#contact' },
] as const;

const SCROLL_TOP_ZONE = 20;
const SCROLL_TURN_HYSTERESIS = 8;

const REVEAL_MOTION = {
  wordmark: { at: 0, duration: 0.7, ease: 'back.out(1.7)' },
  letters: {
    at: 0.08,
    link: 0.05,
    duration: 0.7,
    stagger: 0.015,
    ease: 'back.out(1.7)',
    from: { yPercent: 135, scaleY: 1.3 },
  },
  buttons: { at: 0.3, each: 0.06, duration: 0.7, ease: 'power3.out' },
};

const MENU_MOTION = {
  stretch: { duration: 0.42, ease: 'power3.out' },
  drop: { at: 0.16, duration: 0.8, ease: 'elastic.out(1, 0.6)' },
  round: { duration: 0.5, ease: 'power2.out' },
  pinch: {
    px: 6,
    to: { duration: 0.16, ease: 'power2.out' },
    back: { duration: 0.7, ease: 'elastic.out(1, 0.45)' },
  },
  give: {
    amount: 0.06,
    to: { duration: 0.16, ease: 'power2.in' },
    back: { duration: 0.6, ease: 'elastic.out(1, 0.4)' },
  },
  scrim: { duration: 0.35, ease: 'power2.out' },
  letters: {
    at: 0.14,
    link: 0.05,
    duration: 0.7,
    stagger: 0.015,
    ease: 'back.out(1.7)',
    from: { yPercent: 135, scaleY: 1.3 },
  },
  rule: { at: 0.3, duration: 0.6, ease: 'power3.out' },
  button: { at: 0.34, duration: 0.7, ease: 'power3.out' },
  out: { duration: 0.3, ease: 'power2.out', stagger: 0.008, link: 0.03 },
  lift: { at: 0.02, duration: 0.36, ease: 'back.in(1.4)' },
  shrink: { at: 0.06, duration: 0.38, ease: 'power2.inOut' },
  absorb: 0.38,
  unscrim: { at: 0.15, duration: 0.3, ease: 'power2.in' },
  wait: 0.3,
};

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function stepDirectionState(
  state: { shown: boolean; turn: number },
  y: number,
  threshold: number
): { shown: boolean; turn: number } {
  if (state.shown ? y <= state.turn : y >= state.turn) {
    return { shown: state.shown, turn: y };
  }
  if (Math.abs(y - state.turn) <= threshold) {
    return state;
  }
  return { shown: !state.shown, turn: y };
}

function isVisibleEl(el: HTMLElement): boolean {
  return el.getBoundingClientRect().width > 0;
}

function setClipSlide(el: HTMLElement, pct: number): void {
  el.style.transform = pct ? `translateY(${pct.toFixed(2)}%)` : '';
  el.style.clipPath = pct ? `inset(-6px -6px ${pct.toFixed(2)}% -6px)` : '';
}

function getHandoffStartY(): number {
  const zone = document.querySelector<HTMLElement>('.handoff');
  if (!zone || !zone.offsetHeight) return Infinity;
  return zone.getBoundingClientRect().top + window.scrollY - window.innerHeight;
}

export function AppNav({ revealed = true, onNavigate }: AppNavProps) {
  const rootRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [isHeaderActive, setIsHeaderActive] = useState(true);
  const [isComing, setIsComing] = useState(false);

  const prevRevealedRef = useRef(revealed);
  const revealTlRef = useRef<gsap.core.Timeline | null>(null);

  const menuTlRef = useRef<gsap.core.Timeline | null>(null);
  const menuBounceTlRef = useRef<gsap.core.Timeline | null>(null);
  const menuWaitCancelRef = useRef<(() => void) | null>(null);
  const menuStateRef = useRef({ top: 0, bottom: 0, round: 0, pinch: 0, give: 0 });

  // Scroll direction + pointer proximity auto-hide/show (`Yl`)
  useEffect(() => {
    let dirState = { shown: true, turn: window.scrollY };
    let maxScroll = Infinity;
    let pointerType = '';
    let pointerY = Infinity;

    const readLimit = () => {
      maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    };

    const recompute = () => {
      const y = window.scrollY;
      const handoffFrom = getHandoffStartY();
      if (y > handoffFrom) {
        setIsHeaderActive(false);
        return;
      }
      const rect = rootRef.current?.getBoundingClientRect();
      const nearTopMouse =
        pointerType === 'mouse' && rect ? pointerY < rect.bottom + rect.height : false;
      const active =
        y < SCROLL_TOP_ZONE || dirState.shown || nearTopMouse || prefersReducedMotion();
      setIsHeaderActive(active);
    };

    const onScroll = () => {
      const clampedY = Math.min(Math.max(window.scrollY, 0), maxScroll);
      dirState = stepDirectionState(dirState, clampedY, SCROLL_TURN_HYSTERESIS);
      recompute();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pointerType = 'mouse';
      pointerY = e.clientY;
      recompute();
    };

    readLimit();
    recompute();

    const ro = new ResizeObserver(readLimit);
    ro.observe(document.body);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', readLimit, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    return () => {
      ro.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', readLimit);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, []);

  // Reveal entrance animation when `revealed` transitions false -> true
  useEffect(() => {
    const wasRevealed = prevRevealedRef.current;
    prevRevealedRef.current = revealed;
    if (!revealed || wasRevealed) return;
    const root = rootRef.current;
    if (!root || prefersReducedMotion()) return;

    setIsComing(true);

    const links = Array.from(
      root.querySelectorAll<HTMLElement>('.app-nav__link, .app-nav__sign-in')
    )
      .filter(isVisibleEl)
      .map((el) =>
        el.querySelector('.app-link__words.is-set')
          ? Array.from(el.querySelectorAll<HTMLElement>('.app-link__line:first-child .app-link__char'))
          : [el]
      );

    const wordmark = Array.from(
      root.querySelectorAll<HTMLElement>('.app-nav__logo .logo-wordmark')
    ).find(isVisibleEl);

    const buttons = Array.from(
      root.querySelectorAll<HTMLElement>('.app-nav__right .app-button, .app-nav__menu-button')
    ).filter(isVisibleEl);

    const slides = [...(wordmark ? [wordmark] : []), ...buttons];
    const progress = slides.map((el) => ({ p: el === wordmark ? 135 : 110 }));

    const applySlides = () => {
      slides.forEach((el, idx) => setClipSlide(el, progress[idx].p));
    };

    revealTlRef.current?.kill();
    const tl = gsap.timeline({
      onUpdate: applySlides,
      onComplete: () => {
        for (const el of slides) setClipSlide(el, 0);
        gsap.set(links.flat(), { transformOrigin: '50% 100%' });
        setIsComing(false);
      },
    });
    revealTlRef.current = tl;

    const { from, at, link, ...letterOpts } = REVEAL_MOTION.letters;
    links.forEach((chars, idx) => {
      tl.fromTo(
        chars,
        { ...from, transformOrigin: '50% 0%' },
        { yPercent: 0, scaleY: 1, ...letterOpts },
        at + idx * link
      );
    });

    slides.forEach((el, idx) => {
      const cfg = el === wordmark ? REVEAL_MOTION.wordmark : REVEAL_MOTION.buttons;
      const startAt =
        el === wordmark
          ? REVEAL_MOTION.wordmark.at
          : REVEAL_MOTION.buttons.at + buttons.indexOf(el) * REVEAL_MOTION.buttons.each;
      tl.to(progress[idx], { p: 0, duration: cfg.duration, ease: cfg.ease }, startAt);
    });

    applySlides();
  }, [revealed]);

  useEffect(() => {
    return () => {
      revealTlRef.current?.kill();
      menuWaitCancelRef.current?.();
      menuTlRef.current?.kill();
      menuBounceTlRef.current?.kill();
    };
  }, []);

  // Close mobile menu when resizing above 1024px & handle Escape key
  useEffect(() => {
    const mq = window.matchMedia('(width > 1024px)');
    const onMq = () => {
      if (mq.matches) setMenuOpen(false);
    };
    mq.addEventListener('change', onMq);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !menuOpen) return;
      const insideMenu = Boolean(document.activeElement?.closest('.app-menu'));
      setMenuOpen(false);
      if (insideMenu) {
        requestAnimationFrame(() => menuButtonRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      mq.removeEventListener('change', onMq);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  // Set sibling elements inert while mobile menu is open
  useEffect(() => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (!root || !parent) return;

    const siblings = Array.from(parent.children).filter((child) => child !== root) as HTMLElement[];
    for (const sib of siblings) {
      sib.inert = menuOpen;
    }

    return () => {
      for (const sib of siblings) {
        sib.inert = false;
      }
    };
  }, [menuOpen]);

  // Mount / animate mobile drawer (`AppMenu` in dvl-shell.js L1044-1192)
  useEffect(() => {
    if (menuOpen) {
      setMenuMounted(true);
    }
  }, [menuOpen]);

  useEffect(() => {
    if (!menuMounted) return;
    const wrap = menuWrapRef.current;
    if (!wrap) return;

    const readParts = () => {
      const linkEls = Array.from(wrap.querySelectorAll<HTMLElement>('.app-menu__link'));
      return {
        panel: wrap.querySelector<HTMLElement>('.app-menu__panel'),
        scrim: wrap.querySelector<HTMLElement>('.app-menu__scrim'),
        bar: wrap.closest('.app-nav')?.querySelector<HTMLElement>('.app-nav__bar') ?? null,
        links: linkEls,
        words: linkEls.map((el) =>
          el.querySelector('.app-link__words.is-set')
            ? Array.from(el.querySelectorAll<HTMLElement>('.app-link__line:first-child .app-link__char'))
            : [el]
        ),
        rule: wrap.querySelector<HTMLElement>('.app-menu__rule'),
        buttonChildren: Array.from(
          wrap.querySelector<HTMLElement>('.app-menu__sign-in')?.children ?? []
        ) as HTMLElement[],
        sign: wrap.querySelector<HTMLElement>('.app-menu__sign-in'),
      };
    };

    const state = menuStateRef.current;

    const makeBarGive = (bar: HTMLElement | null) => () => {
      if (!bar) return;
      bar.style.transformOrigin = state.give ? '50% 0%' : '';
      bar.style.scale = state.give ? `1 ${(1 + MENU_MOTION.give.amount * state.give).toFixed(4)}` : '';
    };

    const makePanelPaint = (panel: HTMLElement | null, bar: HTMLElement | null) => {
      const barHeight = bar?.offsetHeight ?? 0;
      const targetRadius = panel ? parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 0 : 0;
      const offsetTop = panel?.offsetTop ?? 0;
      const offsetHeight = panel?.offsetHeight ?? 0;
      const paintBar = makeBarGive(bar);

      return () => {
        paintBar();
        if (!panel) return;
        if (state.top === 1 && state.bottom === 1 && state.round === 1 && !state.pinch) {
          gsap.set(panel, { clearProps: 'transform,clipPath' });
          return;
        }
        const topPx = offsetTop * state.top;
        const bottomPx = Math.min(
          Math.max(barHeight + (offsetTop + offsetHeight - barHeight) * state.bottom, topPx),
          topPx + offsetHeight
        );
        const radiusPx = barHeight / 2 + (targetRadius - barHeight / 2) * state.round;
        const pinchPx = MENU_MOTION.pinch.px * state.pinch;
        panel.style.transform = `translateY(${(topPx - offsetTop).toFixed(2)}px)`;
        panel.style.clipPath = `inset(0px ${pinchPx.toFixed(2)}px ${(topPx + offsetHeight - bottomPx).toFixed(2)}px ${pinchPx.toFixed(2)}px round ${radiusPx.toFixed(2)}px)`;
      };
    };

    menuWaitCancelRef.current?.();
    menuWaitCancelRef.current = null;
    menuTlRef.current?.kill();

    if (menuOpen) {
      menuBounceTlRef.current?.kill();
      if (prefersReducedMotion()) return;

      const initialParts = readParts();
      const paintPanel = makePanelPaint(initialParts.panel, initialParts.bar);
      Object.assign(state, { top: 0, bottom: 0, round: 0, pinch: 0, give: 0 });
      paintPanel();

      if (initialParts.scrim) gsap.set(initialParts.scrim, { opacity: 0 });
      gsap.set(initialParts.links, { autoAlpha: 0 });

      const startTime = gsap.ticker.time;
      const startOpenTimeline = () => {
        const parts = readParts();
        const { from, at, link, ...letterOpts } = MENU_MOTION.letters;
        const { drop, pinch, give } = MENU_MOTION;
        const { at: ruleAt, ...ruleOpts } = MENU_MOTION.rule;
        const { at: btnAt, ...btnOpts } = MENU_MOTION.button;

        gsap.set(parts.links, { autoAlpha: 1 });
        if (parts.sign) gsap.set(parts.sign, { clipPath: 'inset(-6px)' });

        const tl = gsap.timeline({
          onUpdate: paintPanel,
          onComplete: () => {
            paintPanel();
            if (parts.sign) gsap.set(parts.sign, { clearProps: 'clipPath' });
            gsap.set(parts.words.flat(), { transformOrigin: '50% 100%' });
          },
        });
        menuTlRef.current = tl;

        if (parts.scrim) {
          tl.fromTo(parts.scrim, { opacity: 0 }, { opacity: 1, ...MENU_MOTION.scrim }, 0);
        }
        tl.to(state, { bottom: 1, ...MENU_MOTION.stretch }, 0)
          .to(state, { round: 1, ...MENU_MOTION.round }, 0)
          .to(state, { pinch: 1, ...pinch.to }, 0)
          .to(state, { give: 1, ...give.to }, 0)
          .to(state, { top: 1, duration: drop.duration, ease: drop.ease }, drop.at)
          .to(state, { pinch: 0, ...pinch.back }, drop.at)
          .to(state, { give: 0, ...give.back }, drop.at);

        parts.words.forEach((chars, idx) => {
          tl.fromTo(
            chars,
            { ...from, transformOrigin: '50% 0%' },
            { yPercent: 0, scaleY: 1, ...letterOpts },
            at + idx * link
          );
        });

        if (parts.rule) {
          tl.fromTo(parts.rule, { scaleX: 0, transformOrigin: '0% 50%' }, { scaleX: 1, ...ruleOpts }, ruleAt);
        }
        if (parts.buttonChildren.length) {
          tl.fromTo(parts.buttonChildren, { yPercent: 110 }, { yPercent: 0, ...btnOpts }, btnAt);
        }
      };

      const waitForReady = () => {
        const allLinks = wrap.querySelectorAll('.app-menu__link');
        const setLinks = wrap.querySelectorAll('.app-menu__link .app-link__words.is-set');
        if (setLinks.length < allLinks.length && gsap.ticker.time - startTime < MENU_MOTION.wait) {
          return;
        }
        cancelWait();
        startOpenTimeline();
      };
      const cancelWait = () => {
        gsap.ticker.remove(waitForReady);
        menuWaitCancelRef.current = null;
      };
      menuWaitCancelRef.current = cancelWait;
      gsap.ticker.add(waitForReady);
      return;
    }

    // Closing animation
    if (prefersReducedMotion()) {
      setMenuMounted(false);
      return;
    }

    const parts = readParts();
    const paintPanel = makePanelPaint(parts.panel, parts.bar);
    if (parts.scrim) gsap.set(parts.scrim, { pointerEvents: 'none' });
    if (parts.sign) gsap.set(parts.sign, { clipPath: 'inset(-6px)' });

    const { duration, ease, stagger, link } = MENU_MOTION.out;
    const { lift, shrink, pinch, give, unscrim } = MENU_MOTION;

    const tl = gsap.timeline({
      onUpdate: paintPanel,
      onComplete: () => {
        paintPanel();
        setMenuMounted(false);
      },
    });
    menuTlRef.current = tl;

    parts.words.forEach((chars, idx) => {
      tl.to(
        chars,
        {
          ...MENU_MOTION.letters.from,
          transformOrigin: '50% 0%',
          duration,
          ease,
          stagger,
        },
        idx * link
      );
    });

    if (parts.rule) {
      tl.to(parts.rule, { scaleX: 0, transformOrigin: '100% 50%', duration, ease }, 0);
    }
    if (parts.buttonChildren.length) {
      tl.to(parts.buttonChildren, { yPercent: 110, duration, ease }, 0);
    }

    tl.to(state, { top: 0, duration: lift.duration, ease: lift.ease }, lift.at)
      .to(state, { bottom: 0, duration: shrink.duration, ease: shrink.ease }, shrink.at)
      .to(state, { round: 0, duration: shrink.duration, ease: 'power2.in' }, shrink.at)
      .to(state, { pinch: 1, ...pinch.to }, shrink.at)
      .to(state, { pinch: 0, duration: 0.2, ease: 'power2.in' }, shrink.at + pinch.to.duration)
      .call(
        () => {
          menuBounceTlRef.current = gsap
            .timeline({ onUpdate: makeBarGive(parts.bar) })
            .to(state, { give: 1, duration: 0.08, ease: 'power2.out' })
            .to(state, { give: 0, ...give.back });
        },
        [],
        MENU_MOTION.absorb
      );

    if (parts.scrim) {
      tl.to(parts.scrim, { opacity: 0, duration: unscrim.duration, ease: unscrim.ease }, unscrim.at);
    }
  }, [menuMounted, menuOpen]);

  const handleLogoClick = useCallback(
    (e: React.MouseEvent) => {
      setMenuOpen(false);
      if (onNavigate) {
        e.preventDefault();
        onNavigate('#top');
      }
    },
    [onNavigate]
  );

  const handleSectionLinkClick = useCallback(
    (hash: string, closeDrawer: boolean) => (e: React.MouseEvent) => {
      if (closeDrawer) setMenuOpen(false);
      if (onNavigate) {
        e.preventDefault();
        onNavigate(hash);
      }
    },
    [onNavigate]
  );

  const headerClasses = [
    'app-nav',
    isHeaderActive || menuOpen ? 'app-nav--active' : '',
    isComing ? 'app-nav--coming' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <header ref={rootRef} className={headerClasses}>
      <div className="app-nav__bar">
        <a
          href="/"
          className="app-nav__logo"
          aria-label="premotio, home"
          onClick={handleLogoClick}
        >
          <span className="logo-lockup app-nav__lockup">
            <img
              className="logo-mark"
              src="/svg/mark.svg"
              width={22}
              height={22}
              style={{ width: '1.375rem', height: '1.375rem' }}
              alt=""
            />
            <img
              className="logo-wordmark"
              src="/svg/wordmark.svg"
              width={71}
              height={17}
              alt="premotio"
            />
          </span>
          <img
            className="logo-mark app-nav__mark"
            src="/svg/mark.svg"
            width={36}
            height={36}
            style={{ width: '2.25rem', height: '2.25rem' }}
            alt=""
          />
        </a>

        <nav className="app-nav__links" aria-label="Sections">
          {NAV_LINKS.map((item) => (
            <AppLink
              key={item.hash}
              href={item.href}
              motion="roll"
              className="app-nav__link"
              onClick={handleSectionLinkClick(item.hash, false)}
            >
              {item.label}
            </AppLink>
          ))}
        </nav>

        <div className="app-nav__right">
          <AppLink
            href={SIGN_IN_URL}
            target="_blank"
            rel="noopener noreferrer"
            motion="roll"
            className="app-nav__sign-in"
          >
            Sign in
          </AppLink>

          <AppButton
            kind="primary"
            size="m"
            href={APP_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open premotio
          </AppButton>

          <button
            ref={menuButtonRef}
            type="button"
            className={`app-menu-button app-nav__menu-button${menuOpen ? ' is-open' : ''}`}
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? 'app-menu' : undefined}
            aria-label={menuOpen ? 'Close the menu' : 'Menu'}
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <span className="app-menu-button__bar" aria-hidden="true" />
            <span className="app-menu-button__bar" aria-hidden="true" />
          </button>
        </div>
      </div>

      {menuMounted ? (
        <div ref={menuWrapRef} className="app-menu">
          <div
            className="app-menu__scrim"
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
          />
          <nav id="app-menu" className="app-menu__panel" aria-label="Sections" data-lenis-prevent="">
            <ul className="app-menu__links">
              {NAV_LINKS.map((item) => (
                <li key={item.hash}>
                  <AppLink
                    href={item.href}
                    motion="roll"
                    className="app-menu__link"
                    onClick={handleSectionLinkClick(item.hash, true)}
                  >
                    {item.label}
                  </AppLink>
                </li>
              ))}
            </ul>
            <hr className="app-menu__rule" />
            <AppButton
              kind="secondary"
              size="l"
              href={SIGN_IN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="app-menu__sign-in"
            >
              Sign in
            </AppButton>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
