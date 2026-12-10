import { useEffect, useRef } from 'react';
import { AppButton } from '../ui';

const APP_URL = 'https://app.premotio.com';
const MARQUEE_WORD = 'moves';

export function StartSection() {
  const trackRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const setPlayState = (running: boolean) => {
      const next = running ? 'running' : 'paused';
      if (el.style.animationPlayState !== next) {
        el.style.animationPlayState = next;
      }
    };

    setPlayState(false);

    const observer = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      setPlayState(Boolean(last?.isIntersecting));
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  return (
    <section id="contact" className="start" data-story="start" aria-labelledby="start-title">
      <div className="start__content">
        <div className="start__words">
          <h2 id="start-title" className="start__title">
            <span>
              Put your work in. See where{' '}
              <span className="start__bracket">
                <span>
                  it <span aria-hidden="true">(</span>
                </span>
                <span className="start__marquee">
                  <span className="start__marquee-size" data-word={MARQUEE_WORD} aria-hidden="true" />
                  <span ref={trackRef} className="start__marquee-track">
                    <span className="start__marquee-word">{MARQUEE_WORD}</span>
                    <span
                      className="start__marquee-word start__marquee-copy"
                      data-word={MARQUEE_WORD}
                      aria-hidden="true"
                    />
                  </span>
                </span>
                <span aria-hidden="true">)</span>
              </span>
            </span>
          </h2>
          <p className="start__text">No signup. No setup. Nothing to configure first.</p>
        </div>
        <div className="start__actions">
          <AppButton
            kind="primary"
            size="l"
            href={APP_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Start creating
          </AppButton>
          <AppButton
            kind="secondary"
            size="l"
            href={APP_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Explore presets
          </AppButton>
        </div>
      </div>
    </section>
  );
}
