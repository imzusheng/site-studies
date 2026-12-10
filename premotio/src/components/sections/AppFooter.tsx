import React from 'react';
import { AppLink, LogoCarousel } from '../ui';

const PRODUCT_LINKS = [
  { label: 'Library', href: '/#library', hash: '#library' },
  { label: 'How it works', href: '/#how-it-works', hash: '#how-it-works' },
  { label: 'MCP', href: '/#mcp', hash: '#mcp' },
  { label: 'Pricing', href: '/#pricing', hash: '#pricing' },
  { label: 'Contact', href: '/#contact', hash: '#contact' },
] as const;

const SOCIAL_LINKS = [
  { label: 'X / Twitter', href: 'https://x.com/premotiohq' },
  { label: 'Instagram', href: 'https://www.instagram.com/premotiohq/' },
] as const;

const LEGAL_LINKS = [
  { label: 'Terms', href: '/legal/terms' },
  { label: 'Privacy', href: '/legal/privacy' },
  { label: 'Cookies', href: '/legal/cookies' },
  { label: 'Refunds', href: '/legal/refunds' },
  { label: 'Template license', href: '/legal/license' },
  { label: 'Acceptable use', href: '/legal/acceptable-use' },
] as const;

export interface AppFooterProps {
  hint?: boolean;
  onNavigate?: (hash: string) => void;
  onOpenCookieSettings?: () => void;
}

export function AppFooter({
  hint = true,
  onNavigate,
  onOpenCookieSettings,
}: AppFooterProps) {
  const handleProductClick = (hash: string) => (e: React.MouseEvent) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(hash);
    }
  };

  const handleLegalClick = (href: string) => (e: React.MouseEvent) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(href);
    }
  };

  return (
    <footer className="app-footer">
      <div className="app-footer__top">
        <div className="app-footer__brand">
          <p className="app-footer__line">
            Motion ready
            <br />
            before you are
          </p>
          <AppLink
            className="app-footer__mail"
            motion="line"
            href="mailto:support@premotio.com"
            rel="noopener noreferrer"
          >
            support@premotio.com
          </AppLink>
        </div>

        <nav className="app-footer__links" aria-label="Footer">
          <div className="app-footer__pages">
            <div className="app-footer__column">
              <span className="app-footer__title">Product</span>
              {PRODUCT_LINKS.map((item) => (
                <AppLink
                  key={item.label}
                  className="app-footer__link"
                  motion="roll"
                  href={item.href}
                  onClick={handleProductClick(item.hash)}
                >
                  {item.label}
                </AppLink>
              ))}
            </div>

            <div className="app-footer__column">
              <span className="app-footer__title">Socials</span>
              {SOCIAL_LINKS.map((item) => (
                <AppLink
                  key={item.label}
                  className="app-footer__link"
                  motion="roll"
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {item.label}
                </AppLink>
              ))}
            </div>
          </div>

          <div className="app-footer__column">
            <span className="app-footer__title">Legal</span>
            <div className="app-footer__legal">
              {LEGAL_LINKS.map((item) => (
                <AppLink
                  key={item.label}
                  className="app-footer__link"
                  motion="roll"
                  href={item.href}
                  onClick={handleLegalClick(item.href)}
                >
                  {item.label}
                </AppLink>
              ))}
              <AppLink
                className="app-footer__link"
                motion="roll"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenCookieSettings?.();
                }}
              >
                Cookie settings
              </AppLink>
            </div>
          </div>
        </nav>
      </div>

      <div className="app-footer__sign">
        <div className="app-footer__lockup">
          <LogoCarousel className="app-footer__mark" />
          <img
            className="app-footer__wordmark"
            src="/svg/wordmark-on-dark.svg"
            alt="premotio"
            width={952}
            height={228}
          />
        </div>

        <div className="app-footer__bottom">
          <span className="app-footer__small">© 2026 premotio</span>
          {hint && <span className="app-footer__hint">Keep scrolling to open premotio ↓</span>}
          <span className="app-footer__credit">
            website by{' '}
            <a
              className="app-footer__studio"
              target="_blank"
              rel="noopener noreferrer"
              href="https://emotion-agency.com/?utm_source=premotio-website"
            >
              emotion
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}
