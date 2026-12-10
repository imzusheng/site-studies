# premotio.com — Complete Technical Blueprint & Forensic Specification

> **Source audited**: `https://premotio.com/` (live SSR HTML + all 11 `/_nuxt/*.js` bundles + all 35 inline `<style>` blocks + `AppConsent.css` + `maker.worker` + 43 verified remote assets)
> **Forensics archive**: `docs/forensics/` (contains raw `index.html`, `body-pretty.html`, `styles-pretty.css`, `app-consent-pretty.css`, `asset-manifest-full.json`, extracted `assets/`, and formatted `app-code/*.js`)
>
> **Note**: `docs/forensics/` holds the original site's copyrighted HTML/CSS/JS and is **not committed** to this repository (see `.gitignore`); every path below refers to that local-only copy.

---

## 1. Tech Stack & Recommended Clone Architecture

### 1.1 Original `premotio.com` Production Stack
| Layer | Technology / Library | Evidence in Production Bundles |
| :--- | :--- | :--- |
| **Framework & Hosting** | **Nuxt 4** (Vue 3 SSR, static/ISR) on **Vercel** (`sin1`, `X-Vercel-Cache: HIT`) | `window.__NUXT__`, `__NUXT_DATA__`, `/_nuxt/*`, `Server: Vercel` |
| **3D / WebGL Engine** | **Three.js** (`WebGL2`, `InstancedBufferGeometry`, `DataArrayTexture`, `PMREMGenerator`, `RoomEnvironment`, `GLTFLoader`) + **MeshoptDecoder** (`EXT_meshopt_compression`) | `auDzjcX3.js` (811 KB), `DXTYc6wn.js` (26 KB), `maker.worker-BEm4Ac2Z.js` (169 KB Web Worker) |
| **Motion & Scroll** | **GSAP 3.13+** (`gsap`, `ScrollTrigger`, `SplitText`) + **Lenis** (`vue-lenis`) + custom 240Hz spring physics & WebGL post-processing | `CeRC1V7Q.js` (179 KB), `DvlB7Sp6.js` (193 KB), `DQQoFbHY.js` (410 B) |
| **2D Canvas Widgets** | Custom HTML5 Canvas2D renderers (`AppLoader` 24-card 3D ring, `LogoCarousel` footer mark, `ScrollRuler` & `AppRuler` tick-mark scrollbars) | `dvl-shell.js`, `DNDwzQ6k.js` |
| **Styling** | Vanilla scoped CSS + LightningCSS output, fluid `rem` scaling (`1.11111vw` = `16px` @ 1440px), CSS custom properties | 35 inline `<style>` blocks (`styles-pretty.css`) + `AppConsent.DwT96FhI.css` |
| **Typography** | **Inter Tight** (variable WOFF2 `100 900`) + metric-adjusted system fallbacks + inline base64 **`Loader Digits`** WOFF2 subset | `/fonts/InterTight-Variable.woff2`, `docs/forensics/assets/LoaderDigits.woff2` |
| **Analytics / Consent** | `nuxt-gtag` (manual consent mode) + custom glassmorphic cookie bar/dialog | `C3Dzj6vM.js`, `premotio_consent` cookie |

### 1.2 Recommended Stack for Standalone 1:1 Clone
Use **Vite + React 19 + TypeScript** (or **Vite + Vue 3 + TypeScript** if preferring 1:1 component parity; React + TS is equally clean since 95% of visual fidelity is driven by vanilla CSS, Three.js, GSAP, and Lenis):
- **Build**: `vite` + `typescript` (zero SSR needed, pure client SPA with instant static preload shell in `index.html`)
- **3D / WebGL**: `three` + `@types/three` + `three/examples/jsm/loaders/GLTFLoader.js` + `three/examples/jsm/environments/RoomEnvironment.js` + `meshoptimizer` (`meshopt_decoder.module.js`)
- **Motion**: `gsap` (includes `ScrollTrigger` and `SplitText` in GSAP 3.13+) + `lenis`
- **Styling**: Plain CSS with exact custom properties and BEM classes copied verbatim from `docs/forensics/styles-pretty.css` (do **not** replace with Tailwind utility classes that fight the fluid `1.11111vw` `rem` system and `calc()` 12-column offset math).
- **Local Assets**: Vendor all 43 static assets (~2.69 MB total) from `https://premotio.com` into `public/` so the clone runs 100% offline with zero broken links or CORS issues.

---

## 2. Complete Design Token Table

### 2.1 Semantic Color Tokens (`:root` in `#theme-tokens`)
| Token | Value | RGB Tuple (`-rgb`) | Usage |
| :--- | :--- | :--- | :--- |
| `--bg` | `#f5f5f7` | `245, 245, 247` | Page background, WebGL clear/paper color (`vec3(245/255, 245/255, 247/255)`), loader backdrop, handoff backdrop |
| `--fg` | `#1d1d1f` | `29, 29, 31` | Primary text, primary button skin, active switch pill, slider value, playhead, borders on Pro card |
| `--on-fg` | `#ffffff` | `255, 255, 255` | Text on dark buttons/pills, floating card/chat/toast/switch/pricing card surface |
| `--on-media` | `var(--bg)` (`#f5f5f7`) | — | Hero & Start title color (`mix-blend-mode: difference`) |
| `--glass` | `rgba(255, 255, 255, 0.5)` | `255, 255, 255` | Floating nav bar, secondary buttons, mobile menu drawer/button |
| `--hairline` | `rgba(29, 29, 31, 0.1)` | `29, 29, 31` | 1px borders on nav, secondary button, pricing cards, chat header, dividers |
| `--logo` | `#000000` | `0, 0, 0` | Brand mark / timeline clip frame background |
| `--fg-muted` | `#6e6e73` | `110, 110, 115` | Muted labels, pricing subtext/fine print, active ruler tick swell color |
| `--fg-secondary` | `rgba(29, 29, 31, 0.8)` | `29, 29, 31` | Customization step body copy |
| `--border` | `#e5e5ea` | `229, 229, 234` | Distortion meter border, handoff progress track |
| `--track` | `#ededf0` | `237, 237, 240` | Inactive track background |
| `--field` | `#f0f0f2` | `240, 240, 242` | Distortion amount meter fill bar |
| `--tick` | `#d9d9d9` | `217, 217, 217` | Resting tick-mark color in `ScrollRuler`, `AppRuler`, `NotFoundFilm`, toggle track |
| `--scrim` | `rgba(0, 0, 0, 0.2)` | `0, 0, 0` | Button hover shade overlay, mobile menu backdrop, Distortion section WebGL dim scrim |
| `--stage` | `#000000` | `0, 0, 0` | Dark stage surface |
| `--inverse-bg` | `#000000` | `0, 0, 0` | Footer background |
| `--inverse-fg` | `var(--bg)` (`#f5f5f7`) | — | Footer primary text & links |
| `--inverse-muted` | `#98989d` | `152, 152, 157` | Footer column headings, copyright, scroll hint |
| `--inverse-border` | `#2c2c2e` | `44, 44, 46` | Dark surface dividers |
| `::selection` | `color: var(--bg); background: var(--fg)` | — | Text selection inverted |
| **Brand Accent (Claude SVG)** | `#D97757` | `217, 119, 87` | Inline Claude SVG icon fill in MCP section |

### 2.2 Fluid Root Font Scaling & Breakpoints
| Breakpoint Query | Root `html { font-size }` | `--layout-margin` | `--grid-columns` | `--grid-gutter` |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop** (`> 1024px`) | `max(12px, 1.11111vw)` *(16px @ 1440px, 21.33px @ 1920px, 12px @ <=1080px)* | `max(4rem, var(--safe-x))` *(64px @ 1440px)* | `12` | `1.25rem` (`20px`) |
| **Tablet** (`width <= 1024px`) | `16px` | `max(2rem, var(--safe-x))` *(32px)* | `8` | `1rem` (`16px`) |
| **Mobile Portrait** (`width <= 640px and aspect-ratio <= 1`) | `16px` (`390px–640px`), `max(12px, 4.10256vw)` (`< 390px`, *16px @ 390px*) | `max(1rem, var(--safe-x))` *(16px)* | `6` | `0.75rem` (`12px`) |
| **Additional Component Breakpoints** | `width <= 768px` (Agents layout), `width < 800px` (Distortion switch/meter), `width <= 460px` (Start CTA stack), `width >= 1100px and hover:hover and pointer:fine` (Handoff & Footer scroll hint) | — | — | — |

### 2.3 Spacing, Sizing, Radii, Shadows, Blur & Z-Index
- **Spacing Scale** (`1rem = 16px` at 1440px desktop / 390px mobile):
  - `--space-2: 0.125rem` (2px), `--space-4: 0.25rem` (4px), `--space-6: 0.375rem` (6px), `--space-8: 0.5rem` (8px), `--space-10: 0.625rem` (10px), `--space-12: 0.75rem` (12px), `--space-14: 0.875rem` (14px), `--space-16: 1rem` (16px), `--space-20: 1.25rem` (20px), `--space-22: 1.375rem` (22px), `--space-28: 1.75rem` (28px), `--space-32: 2rem` (32px), `--space-36: 2.25rem` (36px), `--space-40: 2.5rem` (40px), `--space-48: 3rem` (48px), `--space-52: 3.25rem` (52px), `--space-64: 4rem` (64px)
- **Layout Constants**: `--layout-width: 90rem` (1440px), `--layout-content: 82rem` (1312px), `--indent-paragraph: 7rem`
- **Component Heights**: `--size-nav: 3.5rem` (56px), `--size-button-s: 2rem` (32px), `--size-button-m: 2.5rem` (40px), `--size-button-l: 3.25rem` (52px)
- **Border Radii**: `--radius-xs: 0.375rem` (6px), `--radius-s: 0.5rem` (8px), `--radius-card: 0.625rem` (10px), `--radius-m: 0.75rem` (12px), `--radius-l: 1rem` (16px), `--radius-xl: 1.25rem` (20px), `--radius-pill: 999px`
- **Hairline & Blur**: `--border-hairline: 1px`; `--blur-glass: 1.25rem` (20px) — note nav, menu, and secondary buttons apply `backdrop-filter: blur(calc(var(--blur-glass) / 2))` = **`blur(10px)`** (`0.625rem`)
- **Box Shadows**:
  - `--shadow-caption`: `0 0.5rem 1.5rem rgba(29, 29, 31, 0.12)` (`#1d1d1f1f`) — floating pills, switch, MCP chat, toasts, handoff capsule, consent card
  - `--shadow-card-glow`: `0 0.375rem 0.875rem -0.5rem rgba(255, 255, 255, 0.35)` (`#ffffff59`) — fallback category cards
  - `--shadow-s`: `0 0.125rem 0.25rem rgba(0, 0, 0, 0.08)` (`#00000014`) — distortion meter, toggle knob, scaled handoff preview
- **Z-Index Scale**:
  - `-1`: `.story-scene` (fixed full-viewport WebGL2 canvas) & `.app-button__skin` (isolated inside button)
  - `1`: `.handoff`, `.handoff-layer`, `.app-nav__bar`, `.film__time`, `.film__playhead`
  - `2`: `.hero__container`, `.shortcut` (`mix-blend-mode: difference`), `.app-footer`
  - `90`: `.scroll-ruler` (fixed right-edge custom scrollbar canvas)
  - `95`: `.app-consent` (fixed cookie consent pill/panel)
  - `100`: `.app-nav` (fixed top floating pill navigation)
  - `200`: `.app-loader__ground`, `.app-loader__mark`, `.app-loader__count` (preloader overlay)

---

## 3. Complete Typography Table

### 3.1 Font Families & `@font-face` Declarations
1. **Primary Family (`--font-sans`)**:
   ```css
   @font-face {
     font-family: "Inter Tight";
     src: local("Inter Tight Variable"), url("/fonts/InterTight-Variable.woff2") format("woff2");
     font-display: swap;
     font-weight: 100 900;
     font-style: normal;
   }
   ```
   Full fallback stack: `"Inter Tight", "Inter Tight Fallback: BlinkMacSystemFont", "Inter Tight Fallback: Segoe UI", "Inter Tight Fallback: Helvetica Neue", "Inter Tight Fallback: Arial", "Inter Tight Fallback: Noto Sans", sans-serif`
   *(Metric overrides in `styles-pretty.css` L43–82: BlinkMac `103.165%`, Segoe UI `96.9163%`, Helvetica Neue `95.4861%`, Arial `96.3855%`, Noto Sans `90.6514%`)*
2. **Preloader Digits (`Loader Digits`)**:
   - Embedded base64 WOFF2 (1,641 bytes, weight `500`, `font-display: block`), saved at `docs/forensics/assets/LoaderDigits.woff2`. Used exclusively by `.app-loader__count` with `font-variant-numeric: tabular-nums`.
3. **Antialiasing**: `body` sets `-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;`. No custom global `letter-spacing` (only `.customization__type` uses `letter-spacing: -0.02em`).

### 3.2 Type Scale (Desktop 1440px / Tablet <=1024px / Mobile <=640px)
| Role / Token | Weight | Desktop (`>1024px`) | Tablet (`<=1024px`) | Mobile (`<=640px`) | Line-Height | Notes / OpenType |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **H1** (`--font-size-h1`) | `500` | `6.25rem` (100px) | `5rem` (80px) | `3.5rem` (56px) | `0.9` (`--leading-h1`; `1` on pricing figures) | Hero, Library, Categories (clamped), Shortcut, Distortion, Agents, Devices, Export, Pricing title & figures, Start CTA |
| **H2** (`--font-size-h2`) | `500` | `3.25rem` (52px) | `2.75rem` (44px) | `2rem` (32px) | `1` | Customization "Start from..." headline, Pricing plan claims, Mobile menu links, Footer tagline |
| **H3** (`--font-size-h3`) | `500` | `2.25rem` (36px) | `1.875rem` (30px) | `1.5rem` (24px) | `1` | Customization step titles (`01–04`) |
| **Control** (`--font-size-control`) | `500` | `1.75rem` (28px) | `1.75rem` (`0.9375rem` `<800px`) | `0.9375rem` (15px) | `1.25` | Distortion large switch & Amount label |
| **Value** (`--font-size-value`) | `600` | `1.3125rem` (21px) | `1.3125rem` (`0.75rem` `<800px`) | `0.75rem` (12px) | `1` | Distortion Amount `%` readout |
| **Body** (`--font-size-body`) | `600` | `1.0625rem` (17px) | `1.0625rem` | `1rem` (16px) | `1.5` (`--leading-body`) | Legal pages & Consent dialog title |
| **Paragraph** (`--font-size-paragraph`) | `600` (`500` on buttons/links/captions) | `1rem` (16px) | `1rem` (16px) | `1rem` (16px) | `1.1` (`--leading-paragraph`; `1` on pills/links) | Body copy across Hero, Library, Customization, Agents, Devices, Export, Pricing lead/features, Start, Button L |
| **Label** (`--font-size-label`) | `500` | `0.9375rem` (15px) | `0.9375rem` (15px) | `0.9375rem` (15px) | `1` (`--leading-label`) | Nav links, Buttons S/M, Switches, Step numbers, Agents chat UI, Pricing plan name/notes/fine print, Footer small/titles, Loader count (`tabular-nums`) |
| **Meta** (`--font-size-meta`) | `600` | `0.75rem` (12px) | `0.75rem` (12px) | `0.75rem` (12px) | `1` | Compact Distortion readout (`<800px`) |

---

## 4. Complete DOM & Layout Architecture (Section-by-Section)

### 4.1 Global Shell & Sticky Story Structure
```text
<body>
  div.app-loader (fixed z-200, removed after flight completes)
  div#__nuxt
    header.app-nav (fixed z-100, top: 1.25rem, left/right: --layout-margin, height: 3.5rem pill)
      div.app-nav__bar (glass pill: logo lockup left | 5 centered links | Sign in + Open premotio + mobile menu btn)
      div.app-menu (conditional mobile glass drawer with scrim)
    div.scroll-ruler (fixed right: 0, width: 0.875rem, z-90; rendered only on pointer:fine)
    div.app-consent (fixed bottom-left z-95; appears after first user input if no cookie)
    main.home (overflow-x: clip)
      div.story (position: relative; --pinned: 51.226; --library: 4.2)
        span#library.story__mark (position: absolute; top: calc(var(--library) * 100svh))
        div.story__stage (position: sticky; top: 0; height: 100vh; display: grid; all children grid-area: 1/1)
          canvas.story-scene (fixed inset: 0; z-index: -1; pointer-events: none)
          [9 Pinned Story Sections overlaid in grid-area: 1/1; only active section gets .is-on pointer-events: auto]
            1. section.hero
            2. section.library
            3. section.categories
            4. section.shortcut
            5. section#how-it-works.customization
            6. section.distortion
            7. section#mcp.agents
            8. section.devices
            9. section#export.export
        div.story__room (height: calc(51.226 * 100svh) on desktop — provides scroll track for the 9 pinned sections)
        10. section#pricing.pricing (normal document flow after story__room)
        11. section#contact.start[data-story="start"] (normal document flow, 100svh, min-height: 35rem, margin-top: 2rem)
      footer.app-footer (z-index: 2; #000000 background; normal document flow)
      [AppHandoff — desktop >=1100px fine pointer only]
        div.handoff (scroll extension zone after footer)
        div.handoff-layer (fixed z-1 scaled editor preview + "Opening premotio" capsule)
```

> **12-Column Offset Helper Formula** used across Categories, Customization, and Export right/left split layouts on desktop:
> `left: calc(var(--layout-margin) + ((100% - 2 * var(--layout-margin) - 11 * var(--grid-gutter)) / 12 + var(--grid-gutter)) * 7);` *(starts cleanly at Column 8 of the 12-column grid)*

### 4.2 Shell & Section-by-Section DOM & Exact Copy

#### 0. Header Navigation (`.app-nav`)
- **Left**: Logo link (`/`): desktop/tablet shows `.logo-lockup` (`mark.svg` 22×22 + `wordmark.svg` 71×17, gap `0.292313rem`); mobile (`<=640px` portrait) shows `.app-nav__mark` (`36×36`).
- **Center** (`.app-nav__links`, hidden `<=1024px`, gap `1.75rem`): 5 `AppLink` (`motion="roll"`) anchors:
  `Library` (`/#library`), `How it works` (`/#how-it-works`), `MCP` (`/#mcp`), `Pricing` (`/#pricing`), `Contact` (`/#contact`).
- **Right** (`.app-nav__right`, gap `1.25rem` desktop / `0.75rem` tablet / `0.5rem` mobile):
  - `Sign in` (`AppLink` roll, hidden `<=640px` portrait, moved into mobile menu) -> `https://app.premotio.com/?signin`
  - `Open premotio` (`AppButton` primary size `m`, height `2.5rem`) -> `https://app.premotio.com`
  - `.app-menu-button` (40×40 circular glass button with 2 `1rem × 1.5px` bars rotating `±45deg`, visible `<=1024px`).

#### 1. Hero (`.hero`) — `100svh`
- `.hero__container` (`z-index: 2`, `mix-blend-mode: difference`, `color: #f5f5f7`, flex column `justify-content: space-between`, padding `8.0625rem 0 1.5625rem` desktop / `8.5rem 0 3rem` tablet / `6.5rem 0 2rem` mobile).
- **H1 (`.hero__title`)**: flex `justify-content: space-between` on desktop, column on `<=1024px`:
  - Left (`width: min-content`, `data-reveal="heading"`): `Designed already`
  - Right (`text-align: right`, `width: 4.7em`, `data-reveal="heading"`): `Now make it (move)` where `move` is inside `.hero__marquee` (continuous `3s linear infinite` horizontal marquee loop with 2 copies spaced by `padding-right: 0.25em`, clipped horizontally with `clip-path: inset(-0.5em 0)`).
- **Bottom staggered copy (`.hero__texts`)**: `--step: 13.875rem` desktop / `12.5rem` tablet / `6.625rem` mobile, `gap: 0.75rem`, `font-weight: 600`:
  - `.hero__text-1` (`max-width: 17.375rem`): `Premotio turns finished design into polished motion — without sending you into a video editor`
  - `.hero__text-2` (`margin-left: var(--step)`, `max-width: 16.0625rem`): `Drop in your work. Pick a starting point. Take it as far as you want`
  - `.hero__text-3` (`margin-left: calc(var(--step) * 2)`): `No account required`
- **Background WebGL**: 20 flying flexible poster sheets (`12` on `<700px`) emerging radially out of a central luminous white-ring torus with pointer-reactive fluid wake & chromatic rays.

#### 2. Library (`.library`) — `100svh`
- `.library__wall[data-story="wall"]`: absolute `left: -7.1875rem; top: 0; bottom: 0; width: 51.5625rem;` (on `<=1024px`: relative full-width top slot `min-height: 15rem` / `10rem` mobile). WebGL renders the tilted infinite 3D masonry wall of sliding poster rows directly into this rect; if WebGL fails, shows `/library/wall.webp`.
- `.library__text` (12-col grid `grid-column: 8/-1`; `1/-1` on `<=1024px`; `gap: 3.25rem`):
  - **H2 (`.library__title`, `max-width: 4.77em`)**: `Start with` `<br>` `the good part`
  - **Staggered copy (`--step: 13.8125rem` / `8.625rem` mobile, `max-width: 16rem`)**:
    - `Hundreds of handcrafted motion presets, built for designers.`
    - `Pick the movement. Drop in your work. Skip the blank timeline`
  - **CTA (`.library__action`)**: `AppButton` primary `m` -> `Explore presets`

#### 3. Preset Categories (`.categories`) — `100svh`
- `.categories__cards` (anchored at col 8 to right edge on desktop; `left: calc(50% + 1.4375rem)` tablet; flex top area on mobile portrait): contains `[data-story="categories"]` where WebGL renders all 7 live 3D motion presets!
- `.categories__list` (left side):
  - `AppRuler` (`width: 1.25rem`, canvas ticks aligned to active category)
  - Moving indicator arrow `→` (`.categories__arrow`)
  - 7 clickable category buttons (each letter wrapped in `.categories__letter` for wave-shift right when selected; opacity falls off by `d <= 1 ? 1 - 0.4*d : max(0.1, 0.7 - 0.1*d)`):
    1. `Carousels` (3D `ring`)
    2. `Rings` (3D dual `rings`)
    3. `Grids` (3D `grids` infinite masonry)
    4. `Rolls` (3D `roll` cylindrical drum filmstrip)
    5. `Fields` (3D `fields` 500-card spatial field)
    6. `Reveals` (3D `scale` blooming stack)
    7. `Trails` (3D `trail` looping spline)
  - Font size dynamically clamped: `clamp(5rem, (100svh - 3.25rem) / 6.9, 6.25rem)`.

#### 4. Shortcut Interlude (`.shortcut`) — `100svh`
- `z-index: 2`, `mix-blend-mode: difference`, `color: var(--on-fg)`.
- Single giant `nowrap` H1 line riding horizontally across the screen from right to left while the 9 poster cards collapse into a neat rotated stack in WebGL:
  - Copy: `Take the shortcut. Kill the (template) look`

#### 5. Customization / How It Works (`#how-it-works.customization`) — `100svh`
- **Left**: `[data-story="panel"]` & `[data-story="panel-later"]` (`aspect-ratio: 755/698`, width `min(7 cols, max(20.6875rem, (100svh - 4.375rem) * 755/698))`, rounded `20/755 * panelWidth`). WebGL renders the live dark editor window (`panel-dark.webp`, `shot.webp`, `drop.webp`, `drop-lit.webp`, background wipes `black`/`cream`/`purple`/`red`, live animated cards inside the editor canvas!).
- **DOM overlays aligned to WebGL stage**:
  - `.customization__canvas`: Dual-layer typography overlay (`New season` in white + clip-path-masked dark `New season` synced to the cream/purple/red background wipe!).
  - `.customization__timeline`: 3 animated timeline clips expanding along the editor's bottom track:
    - Clip 1: `Deck` (morphs label to `Marquee` at step `0.3`) — `6.00s` — frames `/pictures/9,1,2,3.webp`
    - Clip 2: `Bloom` — `5.20s` — frames `/pictures/8,4,6,2.webp`
    - Clip 3: `Wall` — `8.00s` — frames `/pictures/5,7,3,1.webp`
- **Right (`.customization__steps`, Col 8–12)**:
  - `AppRuler` (`1.25rem`) + scrollable masked list of 4 interactive steps (clicking smooth-scrolls to that step):
    - `01` **Swap the media** — `Drop in your pictures or clips. The movement stays as it is.`
    - `02` **Add type** — `Titles or a logo in any of 1,900+ fonts, animated in and out.`
    - `03` **Change the background** — `A solid fill, a gradient or your own picture behind the cards.` + 4 circular swatch buttons (`black`, `cream`, `purple`, `red`) with sliding `.customization__ring` (`border: 2px solid var(--fg)`).
    - `04` **Stack shots** — `Chain presets into one film, joined by ten kinds of transition.`
- **Second Right-Side Phase (`.customization__more`, H2, scatter-revealed as steps fade out at `step 4.5–6.95`)**:
  - `→ Start from` / `something` `<br>` `finished` (indented `2.1em`) / `then` `<br>` `make it` (right-aligned) / `unmistakably` `<br>` `(yours)` (end-aligned).

#### 6. Distortion (`.distortion`) — `100svh`
- WebGL zooms the Customization editor canvas to cover the full viewport (`deep: [7, 8.8]`) with a 5×5 scrolling poster wall behind it, applies a `20%` black dim scrim (`--scrim`), and runs the optical distortion shader live!
- **Top-left H1 (`.distortion__title`, `color: #fff`)**: `Distort` `<br>` `anything`
- **Bottom-left Controls (`.distortion__controls`, `gap: 1.375rem`)**:
  - `AppSwitch` (`size="l"`, pill height `3.625rem`): `Off` | `Flare` | `Prism` | `Bend` (scroll-scrubbed through `bend -> prism -> flare -> tunnel`)
  - `.distortion__amount` (`width: 17.6875rem; height: 4.25rem; border-radius: 999px; background: #fff; border: 1px solid #e5e5ea`): animated inner pill fill (`.distortion__fill`, `--full: 0..1` mapped over `0..300%`), label `Amount`, live `%` readout (`0%` up to `260%`).

#### 7. AI Agents / MCP (`#mcp.agents`) — `100svh`
- `.agents__frame` (`--height: clamp(39.25rem, 100svh, 48rem)`):
  - **4 invisible WebGL layout anchors**: `agents-panel` (`33.4375rem`, `755/698`), `agents-frame` (`43.8125rem × 29.875rem`), `agents-shot` (`42.1875rem`, `1440/900`), `agents-picture` (`54.25rem`, `1736/1085` — transitions through `editor-2.webp` -> `editor-6.webp` with live WebGL cards inside the editor stage!).
  - **Intro Headline & Copy (`.agents__words`, slides up by `--rise: 12.5rem` as `--open` goes `0 -> 1`)**:
    - H1 (`.agents__title`): `Connect your AI agent through` `<br>` `→ MCP`
    - Copy 1 (`left: 52.5625rem; top: 18.25rem; width: 16rem`): `It can build the sequence inside the editor while you stay in charge of the direction`
    - Copy 2 (`left: 66.5625rem; top: 22.375rem; width: 12.625rem`): `Give it the assets, the brief and the constraints.`
  - **3 Floating Bobbing Agent Badges (`.agents__captions`, desktop only)**:
    - `Claude` (`--turn: -5deg`, flies to top of chat as `--open` rises), `ChatGPT` (`+3deg`, 3.3s bob), `Cursor` (`-2deg`, 3.0s bob).
  - **Expanding Chat Panel (`.agents__chat`, morphs height `8.625rem -> 21.1875rem -> 33.75rem`, width `21.25rem`)**:
    - Header: premotio mark (22px) + `premotio` + `×` + Claude icon (16px) + `Claude` + `Connected` (`opacity: 0.45`)
    - 4 scroll-driven typed conversation turns + tool calls + replies + live floating toasts (`Claude changed “Untitled loop”: <toast> | Undo`) + dashed selection outlines + moving `Claude` pointer cursor (`.agents__hand`):
      1. Prompt: `Start with Ring 07 and my nine posters.` | Tool: `premotio / add_shot` (`Ring 07, 9 pictures`) | Reply: `Added a shot: Ring 07, 20 s` | Toast: `added a shot`
      2. Prompt: `Add two more shots.` | Tool: `premotio / add_shot ×2` (`Ring 03, Ring 04`) | Reply: `Added two shots – 41.9 s in all` | Toast: `added 2 shots`
      3. Prompt: `Whip between the shots.` | Tool: `premotio / update_shot` (`Whip transition, 0.6 s`) | Reply: `Both joins are a Whip now` | Toast: `2 transitions`
      4. Prompt: `Put my soundtrack under it.` | Tool: `premotio / set_sound` (`soundtrack.mp3, 0:00–0:24`) | Reply: `Added soundtrack.mp3` | Toast: `added a sound`
    - Input bar: live character-by-character typing + blinking `2px` caret (`1.06s step-end infinite`) + placeholder `Describe a change…` + dark circular send button (`1.875rem`).

#### 8. Devices (`.devices`) — `100svh`
- Radial barrel-warp portal transition (`Hr.warp`, `k: 22`, `zoom: 1.3`) cuts directly into **3 real-time Three.js 3D iPhones** (`/devices/iphone.glb`, Meshopt compressed, lit with `RoomEnvironment` PMREM + custom neutral tonemapping + Dynamic Island SDF + rising bottom-sheet shader)!
- Center anchor `.devices__phone[data-story="devices-phone"]` (`aspect-ratio: 303/616`, `height: min(38.5rem, 80svh)`).
- **Top-left H1**: `On every` `<br>` `→ device`
- **Bottom-right Copy** (`right: calc(var(--layout-margin) + 3.625rem)`, `width: 15.875rem`, `gap: 0.875rem`):
  - `Start on desktop. Pick it up on tablet. Finish on your phone.`
  - `Create a free account and your projects follow you, with 1 GB of media storage in the cloud.`

#### 9. Export (`#export.export`) — `100svh`
- **Left (`.export__words`, `width: 40rem`, `gap: 3.25rem`)**:
  - H1: `Make it once.` `<br>` `→ Send it out`
  - **Controls (`.export__controls`, 2 rows)**:
    - Row 1 (`AppSwitch` scroll-driven): `3:4` | `4:5` | `9:16` | `1:1` | `4:3` | `16:9` (active pill slides `9:16 -> 1:1 -> 16:9` synced with spring jelly!)
    - Row 2: `AppSwitch` (`720p` | `1080p` | `2K` | **`4K`**) + `AppSwitch` (`24` | `25` | `30` | **`60`**) + label `MP4 or WebM` (`opacity: 0.55`)
  - **2-col Copy (`grid-template-columns: 18.75rem 18.75rem; column-gap: 2.5rem`)**:
    - `Built for the places design gets seen — feeds, portfolios, case studies, launches.`
    - `Export in social-ready formats, up to 4K at 60 FPS on Pro.`
- **Right (`.export__formats[data-story="export-room"]`, Col 8–12, `height: 34rem`)**:
  - 4 clip-path-banded dashed aspect-ratio ghost outlines (`.export__shape--square` `1:1`, `.export__shape--wide` `16:9`, `1px dashed var(--fg)`, `opacity: 0.35`, `border-radius: 1.25rem`) framing a hole (`--hole-width`, `--hole-height`) where WebGL renders a black rounded frame morphing `9:16 -> 1:1 -> 16:9` with a live 22-card tilted 3D ring (`tip: 26deg, roll: -8deg`) spinning inside, then exploding radially outward on exit!

#### 10. Pricing (`#pricing.pricing`) — Normal Flow
- Centered header (`width: min(54.9375rem, 100%)`, `padding: 2rem var(--layout-margin) 4rem`, `gap: 2.25rem`):
  - H1: `Try the whole editor before we ask for your email`
  - Lead (`width: 18.75rem`): `No card required. Make something first. Decide what you need later.`
  - Interactive `AppSwitch` (`role="radiogroup"`, `aria-label="Billing period"`): `Monthly` | `Yearly` (badge `−33%`).
- **3-Column Plan Grid (`.pricing__plans`, `grid-template-columns: repeat(3, 1fr); gap: 1.25rem`; 1-col `<=1024px`)**:
  - Card style: `background: #fff`, `border: 1px solid var(--hairline)` (`1.5px solid var(--fg)` on `.is-pro`), `border-radius: 1.25rem`, `min-height: 41.8125rem`, `padding: 1.75rem`.
  - **Guest**: Claim `Just try it` | Price `$0` | Note `No signup` | Features: `No account`, `Your own media`, `Works in your browser`, `Projects stay local`, `Exports up to 720p MP4, 10 a month` | Button (secondary `l`): `Open premotio`
  - **Free**: Claim `Save your work` | Price `$0` | Note `With a free account` | Features: `Cloud projects`, `Access across devices`, `1 GB media storage`, `Exports up to 720p MP4, 10 a month` | Button (secondary `l`): `Create free account`
  - **Pro (`.is-pro`)**: Claim `Remove the limits` | Price `$15` monthly / `$10` yearly (with odometer `PriceRoll` + `/ month`) | Note `Billed monthly` / `$120 billed yearly` (with `TextRoll`) | Features: `50 GB media storage`, `Unlimited exports`, `Up to 4K, MP4 and WebM`, `AI apps (MCP)` | Button (primary `l`): `Go Pro`
- **Fine print** (`width: min(40rem, 100%)`, muted 15px):
  `Prices in USD. Taxes may apply at checkout. Payments are handled by Creem, our Merchant of Record. Full refund within 14 days of a first payment.`

#### 11. Final CTA / Start (`#contact.start[data-story="start"]`) — `100svh`, `min-height: 35rem`
- Centered flex column (`gap: 3.25rem`), over WebGL **reverse-vortex** poster ring (`backward: true`, posters pulled *into* the center ring!).
- **H1 (`color: var(--on-media); mix-blend-mode: difference; width: min(48.125rem, 100%)`)**:
  `Put your work in. See where it (moves)` (`moves` runs a `3s linear infinite` marquee identical to Hero!).
- **Subcopy**: `No signup. No setup. Nothing to configure first.`
- **Actions (2 equal-width grid columns, `gap: 0.75rem`, stacked `<=460px`)**:
  - Primary `l`: `Start creating`
  - Secondary `l`: `Explore presets`

#### 12. Footer (`.app-footer`) — `#000000` background, `z-index: 2`
- Padding: `4rem var(--layout-margin) 2rem`, `gap: 4rem`.
- **Top row**:
  - Left (`.app-footer__brand`): H2 `Motion ready` `<br>` `before you are` + `AppLink` (`motion="line"`) `support@premotio.com`
  - Right (`.app-footer__links`, 3 columns):
    - `Product`: `Library`, `How it works`, `MCP`, `Pricing`, `Contact`
    - `Socials`: `X / Twitter` (`https://x.com/premotiohq`), `Instagram` (`https://www.instagram.com/premotiohq/`)
    - `Legal`: `Terms`, `Privacy`, `Cookies`, `Refunds`, `Template license`, `Acceptable use`, `Cookie settings` (button opening `AppConsent`)
- **Brand Sign (`.app-footer__lockup`, `column-gap: 4.81227%`)**:
  - Left (`width: 22.6354%`): `LogoCarousel` (live Canvas2D slowly rotating 24-card white-on-black ring mark, `15° / 1.2s = 12.5°/s`)
  - Right (`width: 72.5524%`): `wordmark-on-dark.svg`
- **Bottom bar**: `© 2026 premotio` | `Keep scrolling to open premotio ↓` (desktop `>=1100px` fine pointer only) | `website by emotion`.

---

## 5. Exact Motion, Scroll Choreography & WebGL Engineering Specs

### 5.1 Smooth Scroll (Lenis) & Master Story Scroll Smoothing
- **Lenis Config** (`SmoothScroll` in `dvl-shell.js` L1768):
  - `autoRaf: false`, `duration: 0.5`, `easing: t => 1 - (1 - t) ** 3`, `smoothWheel: true` (disabled on `prefers-reduced-motion: reduce`), `allowNestedScroll: true`, custom touch inertia (`tau: 0.4`, `most: 3 * innerHeight`).
  - Driven directly inside `gsap.ticker` (`lenis.raf(time * 1000)`), and `lenis.on('scroll', ScrollTrigger.update)`.
- **Story Scroll Spring & Soft Clamp** (`index.vue` in `au-part2-components.js` L2463–2509):
  - Raw scroll normalized to `heights = Math.max(0, scrollY) / unit`, where `unit = 1.4 * window.innerHeight` (`wn = 1.4`).
  - Critically damped spring (`omega = 18`, `nn()` in `DQQoFbHY.js`):
    ```ts
    function stepCriticalSpring(s: { x: number; v: number }, target: number, dt: number, omega: number) {
      const a = s.x - target;
      const o = s.v + omega * a;
      const e = Math.exp(-omega * dt);
      return { x: target + (a + o * dt) * e, v: (s.v - omega * o * dt) * e };
    }
    ```
  - Difference clamped via soft `tanh` (`knee = 0.08`, `most = 0.16`) so fast scroll never lags more than `0.16 * unit` behind raw scroll.

### 5.2 Complete Master Story Scroll Timeline Map (`ce-story-timeline.js` L175–188, L622–650)
All scroll positions are expressed in **normalized `heights` units** (`1.0 height unit = 1.4 * window.innerHeight` before stretch zones `yi`, which slow down scroll rate by `by` inside busy sections, producing the total `--pinned: 51.226` `svh` track!).

| # | Section | Base `heights` Range (`from` -> end) | Duration (`heights`) | Anchor (`at`) | Slow-Stretch Multiplier (`yi`) | Key Synchronized Phases |
| :-: | :--- | :--- | :-: | :-: | :-: | :--- |
| 1 | **Hero** | `0.00` – `3.00` (`xn.scroll`) | `3.00` | `0.00` | `1.0×` | `progress = heights / 3`. Freeze `[0, 0.04]`, Hero text exit `[0.03, 0.17]`, Lens fade `[0, 0.20]`, Carousel gather `[0.04, 0.34]`, Land to Library wall `[0.42, 0.94]` (`fly: 0.16`), Wall mask `[0.70, 0.97]`. |
| 2 | **Library** | `2.40` – `4.32` (`+K.stays`) | `1.32` | `3.00` | `1.0×` | Library text enters `[0.80, 0.97]` of Hero progress; holds `1.32` units while 3D wall slides (`slide` velocity curve `Yn`/`Xn`). |
| 3 | **Categories** | `4.32` – `9.82` (`+K.over(2) + 7*0.5`) | `5.50` | `6.32` | `1.8×` on `[6.32, 9.82]` | `over`: `0..1` over `2.0` units (wall morphs into Carousels ring); `pick`: `0..7` over `7 × 0.5 = 3.5` units (`each: 0.5`, hysteresis `back: 0.1`). |
| 4 | **Shortcut** | `9.82` – `11.77` (`+K.shortcut(1.95)`) | `1.95` | `10.795` | `1.0×` | Horizontal title ride `translateX((1 - 2*t) * (vw + titleW)/2)`; 9 cards collapse into tilted stack (`sets: [0, 0.34]`, `takes: 0.22`, dip `0.18*vh`, jelly bounce `size: 0.06, turn: 3deg, bend: 0.25, swings: 40, dies: 12`). |
| 5 | **Customization** | `11.77` – `16.27` (`+custom(1) + 4*0.5 + wall(1.5)`) | `4.50` | `12.77` | `1.4×` (steps 0–2), `2.8×` (steps 2–4), `1.4×` (steps 4–7) | `comes`: `0..1` (`1.0` u); `step`: `0..7` (`0.5` u/step). Drop zone lights `[0.5, 0.9]`, cards lay into lane `[0.1, 0.5]`, zoom `[1, 1.4]`, "New season" text `[1.3–1.75]`..`[4–4.3]`, 3 bg wipes `[2.05–2.3], [2.37–2.62], [2.69–2.94]`, rosette push `[3.35–3.65]` & spin 60° `[3.55–4.4]`, 5×5 wall `[4.2–5.0]`, "Start from..." scatter headline `[4.5–5.9]`..`[6.2–6.95]`. |
| 6 | **Distortion** | `16.27` – `19.27` (`+K.distort(3.0)`) | `3.00` | `17.23` | `1.0×` | Fullscreen editor zoom `deep: [7, 8.8]`; Scrim darkens `[0.08, 0.30]`; Modes scrub smoothly (`blends: 0.08`): **Bend** `0->190->137%` `[0..0.45]`, **Prism** `163->219->159%` `[0.45..0.62]`, **Flare** `203->260->187%` `[0.62..0.80]`, **Tunnel** `88->120->87%` `[0.80..1.0]`. |
| 7 | **Agents (MCP)** | `19.27` – `24.77` (`+K.agents(5.5)`) | `5.50` | `20.70` | `4.0×` on `[0.24, 0.26]` | Editor un-zooms `[0.02, 0.20]`, Title `[0.15–0.24]`..`[0.38–0.45]`, Badges pop `[0.16..0.25]`, Chat grows `[0.29, 0.42]` & opens `[0.36, 0.48]`, 4 live typing/tool/canvas turns at `[0.30..0.55]`, `[0.52..0.70]`, `[0.68..0.86]`, `[0.85..0.99]` (`editor-2..6.webp` + Ring 07 -> Carousel -> Whip transition). |
| 8 | **Devices** | `24.77` – `27.76` (`+K.devices(2.99)`) | `2.99` | `26.47` | `1.0×` | Agents fade `[0, 0.08]`, Radial warp peaks at `cut: 0.24` (`k: 22`, `zoom: 1.3`, `lead: 0.16`, `tail: 0.24`), 3D iPhones animate over 360 virtual frames `[0.24..0.933]`, center phone turns `-520deg -> 0deg` (`Gr` ease-out quartic), side phones peel away `x: ±1.28 -> ±4.6`, bottom sheet rises `[0.60, 0.78]`, idle float + cursor tilt (`rise: 0.015, period: 5s, turn: ±8deg, tilt: ±5deg`). |
| 9 | **Export** | `27.76` – `30.66` (`+2.2 + 0.44 + 0.26`) | `2.90` | `28.365` | `1.0×` | Phone rotates out `0 -> +90deg` `[0, 0.1]`; Export frame swings in `-90deg -> 0` `[0.1, 0.2]`; Aspect morphs with 240Hz spring jelly (`omega: 2π/0.6, zeta: 0.3`): `9:16` -> `1:1` `[0.355, 0.535]` -> `16:9` `[0.685, 0.865]`; Cards explode radially out `[1.2, 1.38]`. |

### 5.3 CSS Keyframes & Transitions
| Name | Selector | Parameters |
| :--- | :--- | :--- |
| `hero-marquee` | `.hero__marquee-track` | `3s linear infinite`: `to { transform: translate(-50%); }` (paused via IntersectionObserver when offscreen) |
| `start-marquee` | `.start__marquee-track` | `3s linear infinite`: `to { transform: translate(-50%); }` |
| `agents-bob` | `.agents__caption` | `2.8s / 3.3s (-1.2s) / 3.0s (-2.1s) ease-in-out infinite alternate`: `translate: 0 -var(--bob)` <-> `0 var(--bob)` (`0.3125rem`) |
| `agents-blink` | `.agents__caret` | `1.06s step-end infinite`: `50% { opacity: 0; }` |
| Nav hide/show | `.app-nav__bar` | `transition: transform 0.45s cubic-bezier(0.16, 1, 0.3, 1)` |
| Button hover shade | `.app-button__skin:after` | `transition: opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1)` |
| Menu burger bars | `.app-menu-button__bar` | `transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)` |
| Consent toggle | `.app-toggle__fill`, `__knob` | `transition: 0.35s cubic-bezier(0.16, 1, 0.3, 1)` |

### 5.4 Interactive UI Micro-Animations (GSAP & Spring Physics)
1. **Damped-Oscillation Easing Function (`rn(zeta=0.42, settle=0.85)` in `DQQoFbHY.js`)**:
   ```ts
   function springEase(zeta = 0.42, settle = 0.85) {
     const d = Math.log(100) / settle;
     const w = (d / zeta) * Math.sqrt(1 - zeta * zeta);
     return (t: number) => {
       if (t <= 0) return 0;
       if (t >= 1) return 1;
       const osc = Math.exp(-d * t) * (Math.cos(w * t) + (d / w) * Math.sin(w * t));
       const fade = Math.max(0, (t - settle) / (1 - settle));
       return 1 - osc * (1 - fade * fade * fade * (fade * (6 * fade - 15) + 10));
     };
   }
   ```
   Used in `useReveal` headings (`rn(0.5)`), `PriceRoll` odometer (`duration: 1.1, ease: rn(0.5)`), and `AppConsent` morph (`rn(0.6)` open / `rn(0.85)` shut / `rn(0.7)` enter).
2. **`AppLoader` Preloader (`dvl-shell.js` L314–466)**:
   - Weighted progress: `0.35 * page + 0.15 * scene + 0.50 * ready` (`least: 1.2s, k: 6, slowest: 0.5`).
   - Renders rotating 24-card 3D ring on Canvas2D at `15° / 0.1s` (`150°/s`), `elev: 22°`, `f: 17.6503`, `cy: 9.4349`, `gap: 0.176`, rounded square corner `5.17/22`, greyscale LUT `[0,5,15,29,45,64,84,102,119,133,143,148]`.
   - At 100%: holds `0.2s` -> digits launch upward (`yPercent: -135, scaleY: 1.3, duration: 0.45, ease: 'power3.out', stagger: 0.025`) -> at `0.15s`, mark flies from center (`64px`) to `.app-nav__logo .logo-mark` (`22px` or `36px`) over `0.9s` (`power3.inOut`) with cubic Hermite angular deceleration to exact 15° snap -> Hero reveals at `0.6s`, Nav elements reveal at `0.8s`.
3. **`AppButton` Elastic Rubber Pill (`dvl-shell.js` L889–948)**:
   - On hover: trailing arrow pulls right edge outward (`--pull-end`: `s:8, m:10, l:12`, `0.18s power2.in`), skin scales `scaleY(1 - (pullStart+pullEnd)*0.003)` and morphs border-radius tip -> at `0.18s`, edge snaps back with `0.75s elastic.out(1, 0.32)`, trailing arrow shoots off (`0.14s power1.out`), label slides right by `arrowW + gap` (`0.32s power3.out`), leading arrow slides in from left (`0.32s power3.out`). Hover-out plays the symmetric reverse on `--pull-start`.
4. **`AppLink` Rolling Grapheme Link (`dvl-shell.js` L741–835)**:
   - Splits text via `Intl.Segmenter`, measures exact optical kerning positions (`Cl`), duplicates into `.app-link__line` (now/next).
   - Hover: `now` exits `yPercent: -135, scaleY: 1.3` (`0.45s power3.out`, `stagger: 0.025`); `next` enters from `+135` to `0`, `scaleY: 1` (`0.7s back.out(1.7)`, `stagger: 0.025`).
   - `motion="line"` (footer email): dashed underline (`linear-gradient(90deg, currentColor 50%, transparent 50%)`, `background-size: 0.375rem 100%`) sweeps `--from: 0->1` (`0.35s power2.in`), resets, sweeps `--to: 0->1` (`0.45s power3.out`).
5. **Scroll Text Reveal Engine (`ub` in `au-part2-components.js` L774–1034)**:
   - Headings (`data-reveal="heading"`): GSAP `SplitText` (`type: 'lines, words, chars'`, kerning-preserved via `Ht/Ut`), each char rises from `yPercent: 50, scaleY: 1.4` over `duration: 1.4, stagger: 0.025, ease: rn(0.5)`, opacity fades smoothly over `[0.03, 0.30]` × `[0.20, 0.80]`.
   - Body lines (`data-reveal="text"`): `SplitText` (`type: 'lines', mask: 'lines'`), `yPercent: 120 -> 0`, `0.8s power3.out`, `stagger: 0.04`.
   - Blocks (`data-reveal="block"`): `yPercent: 110 -> 0`, `0.8s power3.out`.
   - Scatter mode (Customization headline): deterministic hash `lb(i)` stagger with scale `0.75 -> 1` (`1s rn(0.5)`), then leading `→` arrow slides text right (`1.2s power3.inOut`).
6. **`ScrollRuler` & `AppRuler` (`DNDwzQ6k.js`)**:
   - Canvas2D 1px horizontal ticks spaced every `11px * remScale` (`rest: 10px`, `full: 20px`, active zone `least: 88px`, cosine swell ramp `55px`), color interpolated from `--tick` (`#d9d9d9`) to `--fg-muted` (`#6e6e73`). `ScrollRuler` hides after `1s` idle (`0.3s power3.in`), supports pointer drag-to-scrub with `cursor: grabbing`.
7. **`AppHandoff` Overscroll App Launcher (`au-part2-components.js` L1097–1279)**:
   - Active on desktop `(width >= 1100px) and (hover: hover) and (pointer: fine)`.
   - Scrolling past footer reveals scaled (`0.66`, `border-radius: 20px`) editor screenshot (`/handoff/1440x900-light.webp` or `-dark.webp`).
   - At bottom (`scrollY >= M - 1`), extra wheel/key down deltas accumulate (`fills: 700px`), driving a 240Hz spring (`omega: 9, zeta: 0.8`, drains after `0.09s` idle over `0.9s`). Reaching 100% (or clicking) locks Lenis, smoothly expands preview to fullscreen (`1.0s` cubic Hermite), and redirects to `https://app.premotio.com/?from=site`.

### 5.5 WebGL2 `StoryScene` Pipeline (`au-part1-engine.js` & `au-part2-components.js`)
1. **Pass 1 — Instanced Flexible Paper Cards (`Dm`, shaders `ym` & `bm`)**:
   - Base geometry: `PlaneGeometry(1, 1, 28, 28)` (`_m = 28`), instanced with 11 custom per-instance attributes (`iAt`, `iQ`, `iShape`, `iPaper`, `iLens`, `iTube`, `iWay`, `iLook`, `iDrum`, `iMore`, `iLayer`).
   - All 9 posters (`720×1019`) packed into a single `THREE.DataArrayTexture` (`sampler2DArray`) for single-draw-call batching; editor/background textures bound via `one` (`sampler2D`).
   - Vertex shader computes cylindrical bend (`bend`, `axis`), half-wave flutter (`flutter`, `phase`), drum wrap (`laneAt`), and toroidal tube emergence (`iTube`), plus exact per-card depth slot (`gl_FragDepthEXT`) so overlapping flexible sheets never Z-fight!
   - Fragment shader applies front/back UV flip, SDF rounded corners + 1px AA edge, subtle `14%` edge darkening so white posters read against `#f5f5f7`, directional lighting (`normalize(vec3(-0.35, 0.5, 0.8))`, `shade: 0.3`), rectangular/rounded clip box, and atmospheric ground haze.
2. **Pass 2 — GPU Fluid Pointer Wake (`Mm`, shader `km`)**:
   - Ping-pong half-float `WebGLRenderTarget` (`160px` max side), advects velocity field with divergence-spreading Laplacian (`+ 0.2 * gathers`), exponential decay `exp(-dt / 0.35)`, Gaussian pointer stroke splat (`radius: 0.05 * min(w,h)`), outputs `(vx, vy, curl, 1)`.
   - Pointer force also feeds per-card damped springs (`Mp: 1950, Np: 4.4, Pp: 4.8, Fp: 2000`, `Vp: 2π/1.15, Hp: 0.56`) so cards physically scatter and tilt away from the cursor!
3. **Pass 3 — Optical Post-Process (`Ap`, shader `Dp`)**:
   - Builds a 2-step 32×32 empty-space occupancy mask (`pp`) to early-out bare pixels.
   - Runs a **half-resolution (`HALF`, 32-tap) pass** for long chromatic rays (`> 4–8px`) blended with the **full-resolution (16-tap) pass**.
   - Applies: Devices radial barrel warp (`r / sqrt(1 + k²r²) / z`), 4 Distortion effects (`dFlare`, `dPrism`, `dBend`, `dTunnel`), Hero central spherical magnifying lens (`lens: 0.2, spread: 0.42`), pointer wake displacement (`wakeShift: 0.011`) + curl glint (`0.035`) + nose RGB split (`0.25`), central white hole glow, dim scrim, and 1-LSB blue-noise/IGN dithering.
4. **3D iPhone Sub-Renderer (`qy`)**:
   - Loads `/devices/iphone.glb` (Meshopt) into an offscreen MSAA `WebGLRenderTarget` (`samples: min(4, maxSamples)`), renders with `RoomEnvironment` PMREM (`sigma: 0.04`), `neutralTone()` shader injection, custom glass SDF screen cutout (`Iy`), and custom screen shader (`Hy`) with Dynamic Island SDF + animated rising bottom sheet (`screen-editor.webp` + `screen-library.webp`), plus two flanking phones (`screen-loop-a.webp`, `screen-loop-b.webp`).
5. **Off-Thread Worker (`maker.worker`) & Fallback**:
   - Precomputes topological polygon depth-sort orders (`Uh`) and paper-bend air physics (`dm`) for Hero->Library and Category->Category transitions in a Web Worker (`Transferable Float64Array`), falling back gracefully to main-thread budgeted stepping (`budget: 2ms/frame`) if Worker creation fails, and to static DOM images (`/library/wall.webp`, `.categories__still`, `/customization/panel-still.webp`) if WebGL2/GPU is unavailable.

---

## 6. Complete Asset Inventory

All **43 remote assets** on `https://premotio.com` were verified (`HTTP 200`, **2.69 MB total**). All inline SVGs, brand SVGs, inline WebP, and `LoaderDigits.woff2` are already saved locally in `docs/forensics/assets/`.

### 6.1 Fonts (2 files — 76.6 KB)
| Asset Path / URL | Size | Format / Notes | Local Copy / Vendoring |
| :--- | :-: | :--- | :--- |
| `https://premotio.com/fonts/InterTight-Variable.woff2` | 75.0 KB | Variable WOFF2 (`100 900`) | Vendor to `public/fonts/InterTight-Variable.woff2` |
| Inline CSS base64 (`Loader Digits`) | 1.6 KB | WOFF2 weight `500` (digits `0–9`) | Already extracted: `docs/forensics/assets/LoaderDigits.woff2` |

### 6.2 Brand & UI SVGs (12 files — All Extracted in `docs/forensics/assets/`)
| File in `docs/forensics/assets/` | Original URL / Source | Dimensions / ViewBox | Role |
| :--- | :--- | :--- | :--- |
| `mark.C6BgRHx3.svg` | `/_nuxt/mark.C6BgRHx3.svg` | `22×22` | Light-mode nav & MCP header logo mark |
| `mark-on-dark.CNBO27cc.svg` | `/_nuxt/mark-on-dark.CNBO27cc.svg` | `24×24` | Dark-mode footer fallback logo mark |
| `wordmark.BhESjaqX.svg` | `/_nuxt/wordmark.BhESjaqX.svg` | `70.516×16.8615` | Light-mode nav wordmark (`premotio`) |
| `wordmark-on-dark.Bh-0pk6H.svg` | `/_nuxt/wordmark-on-dark.Bh-0pk6H.svg` | `76.9265×18.3943` | Footer giant white wordmark |
| `favicon.svg` | `/favicon.svg` | `512×512` | Site favicon |
| `raw-svg-1.svg` | Inline `<svg>` in `.app-loader__mark` | `22×22` | Static SSR preloader logo before canvas draws |
| `inline-svg-1.svg` | Data URI in `Agents` badge 0 | `24×24` | Claude starburst icon (`#D97757`) |
| `inline-svg-2.svg` | Data URI in `Agents` badge 1 | `24×24` | ChatGPT / OpenAI icon (`#000`) |
| `inline-svg-3.svg` | Data URI in `Agents` badge 2 | `21×24` | Cursor cube icon (`#000`) |
| `inline-svg-4.svg` | Data URI in `Agents` chat header | `16×16` | Claude icon (`#D97757`, 16px) |
| `inline-svg-6.svg` | Data URI in `Agents` send button | `15×15` | `corner-down-left` return arrow (`#F5F5F7`) |
| `inline-svg-7.svg` | Data URI in `Agents` `.agents__pointer` | `15.88×21.57` | Cursor arrow pointer (`#1D1D1F` fill, white stroke) |
| `inline-svg-8.svg` | Data URI in `Agents` `.agents__mark` | `14×14` | Claude icon (`#D97757`, 14px) |

### 6.3 Raster Images & 3D Models (33 remote + 1 inline — ~2.61 MB total)
| Asset URL (`https://premotio.com` + path) | Dimensions | Size | Role |
| :--- | :-: | :-: | :--- |
| `/pictures/1.webp` .. `/pictures/9.webp` (9 files) | `720×1019` each | 317.0 KB total | Core 9 design posters used across Hero, Library, all 7 Categories, Customization, Distortion, Agents, Export, Start |
| `/library/wall.webp` | `816×760` | 121.8 KB | WebGL-fallback static image for Library wall |
| `/customization/panel-dark.webp` | `16×16` | <0.1 KB | Editor window dark base texture |
| `/customization/shot.webp` | `2880×1536` | 96.1 KB | Customization editor UI chrome frame |
| `/customization/drop.webp` & `drop-lit.webp` | `726×1026` | 31.9 KB | Media drop-zone normal & highlighted states |
| `/customization/black.webp`, `cream.webp`, `red.webp` | `16×16` | 0.2 KB | Solid swatch & WebGL stage background fills |
| `/customization/purple.webp` | `512×724` | 4.0 KB | Purple gradient swatch & WebGL background |
| `/customization/editor-2.webp` .. `editor-6.webp` (5 files) | `1736×1085` each | 363.6 KB total | MCP section live editor chrome stages (base + 4 Claude edits) |
| `/customization/panel-still.webp` | `2016×1864` | 89.1 KB | WebGL-fallback static image for Customization panel |
| `inline-img-5.webp` (extracted in `docs/forensics/assets/`) | `88×129` | 2.6 KB | MCP Turn 1 tool-call thumbnail (`Ring 07`) |
| `/devices/iphone.glb` | glTF v2 (Meshopt) | 430.6 KB | 3D iPhone model (`Frame`, `Glass`, `Display`, `Island` materials) |
| `/devices/screen-editor.webp` & `screen-library.webp` | `804×1748` each | 135.0 KB | Center iPhone screen base & rising preset sheet |
| `/devices/screen-loop-a.webp` & `screen-loop-b.webp` | `604×1312` each | 77.6 KB | Left & right flanking iPhone screen textures |
| `/handoff/1440x900-light.webp` & `1440x900-dark.webp` | `2880×1800` each | 370.9 KB | Bottom overscroll Handoff editor preview (`light`/`dark` scheme) |
| `/favicon.ico`, `/apple-touch-icon.png` (`180×180`), `/icon-512.png` (`512×512`), `/og-image.png` (`1200×630`), `/twitter-image.png` (`1200×600`), `/site.webmanifest` | Meta/SEO icons | 591.9 KB | Browser icons & OpenGraph metadata |

### 6.4 Vendoring Strategy for Builder
All 43 assets above return `200 OK` without auth or hotlink blocks. A single 20-line Node script can mirror them directly into `public/` preserving the exact paths (`/fonts/...`, `/pictures/...`, `/customization/...`, `/library/...`, `/devices/...`, `/handoff/...`, `/svg/...`), and copy the extracted `docs/forensics/assets/*.svg` + `LoaderDigits.woff2` + `inline-img-5.webp` into `public/` or `src/assets/`. No external runtime API calls, videos, or audio files exist (`soundtrack.mp3` is purely UI copy in MCP Turn 4).
