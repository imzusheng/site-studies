# Premotio.com — Visual & Live Interaction Specification

- **Target URL**: `https://premotio.com/`
- **Document Title**: `premotio — finished design into polished motion`
- **Desktop Inspection Viewport**: `1440 × 900` (`dpr: 1`, real GPU WebGL2 / ANGLE D3D11)
- **Mobile Inspection Viewport**: `390 × 844` (`dpr: 2`, `isMobile: true`, `hasTouch: true`)
- **Total Document Height**:
  - Desktop (`1440 × 900`): `50,734 px` (`.story` = `49,238 px`, `.story__room` = `46,103 px`, `footer.app-footer` = `749 px`, `.handoff` = `747 px`)
  - Mobile (`390 × 844`): `47,883 px` (`.handoff` height = `0 px`, `.scroll-ruler` hidden)
- **Reference Screenshot Artifact Directory**: 本地取证目录（截图与录屏未入库，仅用于比对）

---

## 1. Visual Language & Global System

### Palette, Surfaces & Materials
- **Primary Light Ground**: `#f5f5f7` (`rgb(245, 245, 247)`) — used across the preloader, pinned WebGL story stage, Pricing, Start CTA, and Handoff region.
- **Primary Ink**: `#1d1d1f` (`rgb(29, 29, 31)`) for headlines, active labels, dark buttons, and dark UI frames (`#141416`–`#18181a` for editor stage matte / active pill thumbs).
- **Dark Sections**:
  - **Distortion**: Full-bleed dark `#000000` canvas underneath the warped poster grid; pure `#ffffff` display typography; crisp white floating pills with soft shadows.
  - **Footer (`footer.app-footer`)**: Solid `#000000` background with `#ffffff` display/wordmark and muted `#8e8e93` section headings & copyright text.
- **Typography**: `Inter Tight` (Variable weight `100–900`, tight editorial tracking, crisp geometric grotesk) everywhere + `Loader Digits` (weight `500`) specifically for the preloader odometer counter.
- **Glassmorphism & Shadows**:
  - **Floating Header (`header.app-nav`)**: Translucent frosted-glass pill (`backdrop-filter: blur(...)`) with a hairline light border (`1px solid rgba(0,0,0,0.08)`), floating `20px` from top, `1312px × 56px` at `1440px` width, full pill border-radius. When scrolled over colorful 3D posters (e.g. Library wall), poster colors softly refract/blur behind the pill.
  - **Floating Control Pills** (Distortion mode switcher & Amount meter, Export ratio/res/fps pills, Pricing Monthly/Yearly switch, Cookie consent bar, Handoff capsule): Crisp `#ffffff` surfaces, full-pill radii, soft elevated ambient shadows (`0 8px 24px rgba(0,0,0,0.08)`–`0 12px 32px rgba(0,0,0,0.12)`).
  - **No grain/noise overlay**: Surfaces are ultra-clean, Swiss/Apple-inspired matte light grey (`#f5f5f7`) and pure white/black, letting the high-contrast graphic posters (9 curated editorial posters: *Modern Essentials for Today*, *Signal*, *Upward*, *Paper Takes Flight*, *NØR*, *Red R / Ladder*, *Chrome Sphere & Lava Rock*, *Minimalist Chair & Boots*, *Sculpture against Blue Sky*) and WebGL chromatic aberration trails supply visual texture.

### Global Persistent Chrome & Overlays
1. **Preloader (`div.app-loader`)**:
   - Full-viewport `#f5f5f7` overlay shown while WebGL textures/models load.
   - Centered rounded-square black Premotio app mark (`~64×64px`, rounded corners) containing the fanned-cards icon, with an odometer-rolling percentage counter (`0` → `54` → `100`) centered directly below in `Loader Digits` font.
   - Fades out cleanly once assets finish loading, revealing `story__stage.is-told` and `section.hero.is-on`.
2. **Floating Header (`header.app-nav`)**:
   - **Left**: Premotio icon mark (`22×22px`) + `premotio` wordmark (`71×17px`), links to `/`.
   - **Center (`nav.app-nav__links`)**: 5 anchor links: `Library` (`/#library` → `y=3780`), `How it works` (`/#how-it-works` → `y=19049`), `MCP` (`/#mcp` → `y=33551`), `Pricing` (`/#pricing` → `y=47003`), `Contact` (`/#contact` → `y=48338`).
   - **Right (`div.app-nav__right`)**: `Sign in` text link + dark pill CTA `Open premotio →` (`166×40px`).
   - **Scroll visibility choreography**: Visible on initial load (`app-nav--active`). Automatically hides upward when scrolling down into the story sections, and smoothly slides back down (`app-nav--coming` → `app-nav--active`) upon scrolling up or hovering near the top edge.
3. **Global Right-Edge Scroll Ruler (`div.scroll-ruler` / `canvas.scroll-ruler__canvas`)**:
   - Fixed right-edge vertical strip (`14px × 100vh`) spanning the full viewport height on desktop (hidden on mobile).
   - Renders evenly spaced fine horizontal tick marks along the right margin. Around the current vertical scroll progress position, a smooth Gaussian/bell-curve wave of ticks lengthens inward and darkens to `#1d1d1f` (and **automatically inverts to white `#ffffff`** over dark full-bleed sections like Distortion and Footer).
4. **Cookie Consent Bar & Expandable Card (`app-consent`)**:
   - Appears at bottom-left (`y ~ 6800+` or after initial dwell) as a floating white pill: `Can we use analytics cookies?` + underlined `Manage` + solid dark `Reject` + solid dark `Accept`.
   - Clicking `Manage` (or `Cookie settings` in the Footer) smoothly opens a floating white rounded card (`Cookies` / `Hide details`):
     - Copy: *"One choice for premotio.com and the editor. Change it any time under Cookie settings, at the bottom of the site and in the editor’s Settings."*
     - **Necessary** (`Always on`) + expandable `Show cookies` (`premotio_session` 60 days, `premotio_oauth` 10 minutes, `premotio_consent` 6 months, `Paddle`).
     - **Analytics** (iOS-style toggle switch) + expandable `Show cookies` (`_ga` 6 months, `_ga_*` 6 months).
     - Actions: full-width light pill `Save choices`, 2-column dark pills `Reject all` | `Accept all`, footer links `Cookie Policy` & `Privacy Policy`.

---

## 2. Signature Micro-Interactions & Motion Primitives

1. **Character-Wave Roll Link (`app-link--roll`)**:
   - Used on all Header nav links, `Sign in`, and Footer links.
   - Splits link text into individual character spans duplicated across two stacked rows (`.app-link__line`). Row 2 rests below at `translate(0%, 135%) scale(1, 1.3)`.
   - On hover, characters stagger upward in a fluid wave (Row 1 rolls up & compresses out; Row 2 rolls up & un-stretches into place).
2. **Primary & Secondary Button Arrow-Swap (`app-button`)**:
   - Default state: Label on left + right-pointing arrow (`Open premotio →`, `Go Pro →`, `Explore presets →`).
   - Hover state: Right arrow slides out to the right while a hidden left arrow (`.app-button__arrow-start`) slides in from the left, nudging the label cleanly rightward (`→ Open premotio`, `→ Go Pro`).
3. **Difference-Blend Marquee-in-Parens Headline (`( move )` / `( moves )`)**:
   - Used in Hero (`Now make it ( move )`) and Start CTA (`See where it ( moves )`).
   - The word inside the parentheses is clipped inside a tight horizontal window and loops continuously as a fast horizontal marquee (`ove m` / `ve mo` / `es mo`).
   - Headline & staggered hero copy use `mix-blend-mode: difference` (or inversion compositing) against the live WebGL canvas, so whenever bright/colored 3D cards sweep behind letters, the intersecting letterforms dramatically invert to vibrant cyan/orange/white negative colors.
4. **Split-Character Elastic Reveal (`data-reveal="heading"`)**:
   - Section headlines (`Distort anything`, `Connect your AI agent through MCP`, `On every device`, `Make it once. Send it out`) split into `.reveal-line > .reveal-word > .reveal-char`.
   - Scroll-scrubbed entrance animates each character from `opacity: 0.001; transform: translate(0%, 50%) scale(1, 1.4)` (vertically stretched below baseline) smoothly to `opacity: 1; transform: translate(0%, 0%) scale(1, 1)` in staggered wave order, and reverses cleanly on exit.
5. **Chromatic Aberration Motion Trails (WebGL)**:
   - Moving 3D poster cards across Hero, Library, Categories, Distortion, and Start CTA exhibit RGB channel separation + directional motion smear proportional to velocity/distance from center, giving every transition a tactile optical lens feel.
6. **Odometer Price & Subtitle Roll (Pricing)**:
   - Switching `Monthly` ↔ `Yearly −33%` slides the active dark thumb horizontally, inverts the `−33%` badge (`black bg / white text` ↔ `white bg / black text`), spins vertical `0–9` digit drums on `$15` → `$10`, and vertically swaps `Billed monthly` ↔ `$120 billed yearly`.

---

## 3. Section-by-Section Desktop Visual & Choreography Spec (`1440 × 900`)

The first 9 sections live inside a sticky full-viewport stage (`.story__stage`, `100vw × 100vh`) overlaid on top of a single full-bleed fixed WebGL2 canvas (`canvas.story-scene`), driven continuously by `.story__room` (`46,103px` scroll track). Sections 10–13 continue in normal document flow below the pinned stage.

---

### Section 1: Hero (`section.hero`) — `y = 0` to `~3,599 px`
- **Reference Screenshots**: `ref-01-hero.png` (`y=0`), `ref-02-hero-ring.png` (`y=1800`)
- **Layout & Copy**:
  - Top-left display block (2 lines): `Designed` / `already`
  - Top-right display block (2 lines, right-aligned): `Now make` / `it ( move )` — `move` scrolls horizontally inside clipped parentheses.
  - Bottom 3-step cascading editorial copy (left → center → lower-right stair-step):
    1. Left-center (`x ~ 30%`): *"Premotio turns finished design into polished motion — without sending you into a video editor"*
    2. Center (`x ~ 45%`): *"Drop in your work. Pick a starting point. Take it as far as you want"*
    3. Right-center (`x ~ 60%`): *"No account required"*
- **Visual & Motion Choreography**:
  - **Idle (`y=0`)**: ~14–16 flat 3D design poster cards float and tumble freely in deep 3D space across the `#f5f5f7` stage with directional RGB chromatic motion-blur trails. Text layers invert dynamically over passing cards via difference blending.
  - **Scroll-out (`y = 600 → 2,200`)**: Hero typography fades away while ALL scattered cards sweep inward and assemble into a **tight 3D cylindrical spiral ring** centered in the viewport (`ref-02-hero-ring.png`), echoing the Premotio logo mark.
  - **Transition to Library (`y = 2,200 → 3,600`)**: The cylindrical ring unfurls and flattens smoothly into a tilted isometric multi-column wall of rounded-corner posters gliding diagonally toward the left half of the viewport.

---

### Section 2: Library (`section.library`, `#library`) — `y = 3,600` to `~7,599 px` (Anchor `y = 3,780`)
- **Reference Screenshot**: `ref-03-library.png` (`y=5200`)
- **Layout (50 / 50 Split)**:
  - **Left 50%**: Clean vertical straight-edge mask clipping the tilted 3D isometric poster wall (`~49%` viewport width, full `100vh` height). Rows/columns continuously stream diagonally with subtle edge chromatic dispersion blur.
  - **Right 50%**: Vertically centered editorial block on `#f5f5f7`:
    - Headline (3 lines, left-aligned): `Start with` / `the good` / `part`
    - Staggered 2-part body copy:
      - Left block: *"Hundreds of handcrafted motion presets, built for designers."*
      - Indented right-lower block: *"Pick the movement. Drop in your work. Skip the blank timeline"*
    - Solid dark pill CTA: `Explore presets →` (`169 × 40px`, arrow-swap hover).
- **Exit Choreography (`y = 6,200 → 7,599`)**: Right text fades out; the left 3D poster wall peels apart into individual curved cards flying rightward across the stage to form the first Categories carousel.

---

### Section 3: Preset Categories (`section.categories`) — `y = 7,600` to `~16,799 px`
- **Reference Screenshots**: `ref-04-categories-carousels.png` (`y=8400`), `ref-05-categories-rings.png` (`y=10000`)
- **Layout (Left Interactive Index / Right 3D Live Preset Stage)**:
  - **Far-left vertical ruler (`app-ruler__canvas`, `20×690px`)**: Tick-mark strip aligned beside the category stack; ticks opposite the active category turn crisp dark `#1d1d1f` while distant ticks stay faint grey.
  - **Left column**: 7 stacked giant display buttons (`~90px` row height each, clickable to smooth-scroll directly to that preset's scroll anchor!):
    1. `Carousels` (`y ~ 7,600–9,599`) — Horizontal curved 3D cylindrical ribbon of cards rotating in perspective.
    2. `Rings` (`y ~ 9,600–10,799`) — Double concentric radial rosette/wheel of posters rotating around a hollow center.
    3. `Grids` (`y ~ 10,800–11,599`) — Multi-column staggered vertical masonry strips scrolling in alternating directions with chromatic edges.
    4. `Rolls` (`y ~ 11,600–12,799`) — Vertical barrel/slot-machine roll clipped inside a large rounded-corner viewport window with horizontal seam split.
    5. `Fields` (`y ~ 12,800–13,999`) — 3D depth-sorted Z-axis particle field of posters rushing toward camera with depth-of-field blur.
    6. `Reveals` (`y ~ 14,000–15,199`) — Nested concentric zooming frames (smaller poster expanding out of a larger poster).
    7. `Trails` (`y ~ 15,200–16,799`) — Cascading ribbon/arc of overlapping cards following a curved orbital path with trailing opacity falloff.
  - **Active vs Inactive Styling**: Active item displays a bold left arrow prefix (`→ Carousels`) in `#1d1d1f`; inactive items step down smoothly in opacity/greyness with distance from the active index (`#777` → `#aaa` → `#d8d8da`).

---

### Section 4: Shortcut Interlude (`section.shortcut`) — `y = 16,800` to `~18,799 px`
- **Reference Screenshot**: `ref-06-shortcut.png` (`y=17400`)
- **Layout & Visuals**:
  - Centered fanned stack/deck of ~8 tilted 3D posters floating cleanly in the middle of the `#f5f5f7` stage.
  - Giant single-line horizontal scroll-scrubbed display text sweeping right-to-left directly across the deck:
    `Take the shortcut. Kill the (template) look`
  - **Difference Blending**: Where the giant letters pass over the red/black/blue fanned posters (especially `(template)`), the typography inverts into electric cyan/white contrast against the cards!
- **Transition**: As the marquee exits left, the fanned poster deck shrinks smoothly into the center 3:4 canvas of the Premotio editor UI in Section 5.

---

### Section 5: Customization / How It Works (`section.customization`, `#how-it-works`) — `y = 18,800` to `~27,999 px` (Anchor `y = 19,049`)
- **Reference Screenshots**: `ref-07-customization-editor.png` (`y=19800`), `ref-08-customization-swatches.png` (`y=22400`), `ref-09-customization-outro.png` (`y=26600`)
- **Layout (Left Live Editor Stage / Center Vertical Ruler / Right Interactive Step List)**:
  - **Left (`~52%` width, `757×700px` rounded `24px` frame)**: Live animated Premotio editor mockup synchronized with the WebGL canvas, dynamically zooming/panning its camera across 5 beats:
    - **01 — `Swap the media`** (*"Drop in your pictures or clips. The movement stays as it is."*): Zoomed out inside a dark `#18181a` matte showing the full Premotio desktop editor (left `Library` sidebar, center 3:4 black canvas with live fanned deck, right `Marquee` inspector controls, bottom single-shot `Deck` timeline).
    - **02 — `Add type`** (*"Titles or a logo in any of 1,900+ fonts, animated in and out."*): Smoothly zooms tight onto the center 3:4 canvas (light `#e8e8ee` editor workspace surround); posters glide horizontally while bold `"New season"` title animates in character-by-character along the bottom edge.
    - **03 — `Change the background`** (*"A solid fill, a gradient or your own picture behind the cards."*): Stays zoomed on canvas with **4 live interactive circular color swatches** (`36×36px`, active swatch shows crisp `1px` outer selection ring with `3px` offset gap):
      - **Black** (`#000000`) — white `"New season"` text
      - **Cream** (`#eae5dc`) — **automatically flips `"New season"` text to dark `#1d1d1f`** for contrast!
      - **Purple** (rich vertical violet gradient `#7c42ff` → `#4a23a5`) — white text, wipes upward cleanly over prior fill!
      - **Red** (`#d92323`) — white text, wipes upward over prior fill!
    - **04 — `Stack shots`** (*"Chain presets into one film, joined by ten kinds of transition."*): Pulls back slightly to show the top aspect/FPS bar (`3:4 4:5 9:16 1:1 4:3 16:9 Custom | 24 25 30 60 FPS`) and bottom multi-shot timeline (`Marquee 6.00s` + `Bloom 5.20s`), demonstrating the Bloom cluster preset over the Red background.
    - **Beat 5 — Outro Statement (`y ~ 26,600`, `ref-09-customization-outro.png`)**: Editor zooms back into the dark `#18181a` rounded matte showing a 3-shot timeline (`Marquee 6.00s` + `Bloom 5.20s` + `Wall 6.00s`). The right step list and ruler fade out, replaced by a dramatic staggered editorial lockup:
      - Upper-left: `→ Start from` / `something` / `finished`
      - Lower-right: `then` / `make it` / `unmistakably` / `(yours)`
  - **Center divider**: `app-ruler__canvas` (`20×690px`) tick strip highlighting the active step.
  - **Right column**: Vertically scrolling clickable `<button>` steps with outlined pill step numbers (`01`..`04`). Active step is full `#1d1d1f`; inactive steps fade softly.

---

### Section 6: Distortion (`section.distortion`) — `y = 28,000` to `~31,999 px`
- **Reference Screenshots**: `ref-10-distortion-prism.png` (`y=29400`), `ref-11-distortion-bend.png` (`y=31200`)
- **Layout & Visuals**:
  - Full-bleed `100vw × 100vh` dark `#000000` WebGL shader stage filled with a live vertically scrolling 3-column poster grid subjected to dramatic real-time lens/shader distortion.
  - **Top-left**: Pure `#ffffff` large display title: `Distort` / `anything` (split-char elastic reveal).
  - **Bottom-left**: Two floating white pill indicators (scroll-driven displays, `role="meter"` on Amount):
    1. **Mode switcher pill**: `Off` | `Flare` | `Prism` | `Bend` — animated sliding dark `#141416` capsule highlights the active shader mode smoothly as scroll progresses.
    2. **Amount meter pill**: `Amount` label inside a subtle light-grey sliding fill bar (`#ececef`) + live integer percentage (`95%` – `210%`).
- **Distortion Visual Modes Observed**:
  - **Bend** (`y ~ 28,800` & `y ~ 31,200`): Extreme fisheye barrel bulge → hourglass pinch warp across the entire grid with strong edge chromatic dispersion (`ref-11-distortion-bend.png`).
  - **Prism** (`y ~ 29,400`): Clean crisp central viewport window framed by intense prismatic rainbow RGB radial refraction streaks around all four borders (`ref-10-distortion-prism.png`).
  - **Flare** (`y ~ 30,000`): Soft curved circular optical lens flare / periphery warp with blue-orange chromatic halo around the corners while center posters stay razor-sharp.

---

### Section 7: AI Agents / MCP (`section.agents`, `#mcp`) — `y = 32,000` to `~39,999 px` (Anchor `y = 33,551`)
- **Reference Screenshot**: `ref-12-agents-mcp.png` (`y=36500`)
- **Multi-Stage Scroll Choreography**:
  - **Stage 1 — Intro (`y = 32,000–33,800`)**:
    - Top-left display headline: `Connect your AI` / `agent through` / `→ MCP`
    - Below headline: 3 softly tilted floating white ecosystem pills with shadows and brand icons: `Claude` (orange starburst), `ChatGPT` (black OpenAI knot), `Cursor` (black 3D cube).
    - Bottom-left: Compact white rounded chat widget (`premotio × ✦ Claude | Connected` header + pill input `| Describe a change...` with circular `↵` button).
    - Right side: Two short subcopy blocks (*"It can build the sequence inside the editor while you stay in charge of the direction"* + *"Give it the assets, the brief and the constraints."*) above a dark rounded editor bezel peeking up from the bottom.
  - **Stage 2 — Chat & Editor Expand (`y = 33,800–35,500`)**:
    - Headline and floating chips scroll upward & fade out. The left chat card grows tall; the first dark user prompt pill appears: `"Start with Ring 07 and my nine posters."` The right editor frame expands cleanly into a full-size landscape workspace.
  - **Stage 3 — Live Multi-Shot Tool Execution (`y = 35,500–37,500`, `ref-12-agents-mcp.png`)**:
    - Left chat card shows:
      - User: `"Start with Ring 07 and my nine posters."` → Assistant: `"Added a shot: Ring 07, 20 s"`
      - User: `"Add two more shots."` → Tool call row with poster thumbnail: `premotio / add_shot ×2` / `Ring 03, Ring 04` → Assistant: `"Added two shots – 41.9 s in all"`
      - Input bar visibly types `"Wh..."` character-by-character!
    - Right editor live-updates in sync:
      - Center 3:4 canvas shows rotating 3D `Ring 04` cards.
      - Floating white toast pill above timeline: `Claude changed "Untitled loop": added 2 shots   Undo`.
      - Dashed selection box wraps shots 2 & 3 on the timeline, accompanied by a **live floating multiplayer cursor** (`↖` arrow + dark pill `[✦ Claude]`).
  - **Stage 4 — Transitions & Audio (`y = 37,500–39,999`)**:
    - Chat advances to: `"Whip between the shots."` → `"Both joins are a Whip now"` → `"Put my soundtrack under it."` → Tool call `premotio / set_sound | soundtrack.mp3, 0:00–0:24` → `"Added soundtrack.mp3"`.
    - Editor canvas displays a tilted spinning 3D Ring; bottom timeline adds a waveform track `♫ soundtrack.mp3 0:24.00` highlighted by Claude's dashed box & cursor; toast updates to `Claude changed "Untitled loop": added a sound   Undo`.

---

### Section 8: Devices (`section.devices`) — `y = 40,000` to `~43,199 px`
- **Reference Screenshots**: `ref-13b-devices-trio.png` (`y=40200`), `ref-13-devices.png` (`y=42600`)
- **Choreography**:
  - **Entry Trio (`y = 40,000–40,500`, `ref-13b-devices-trio.png`)**: Three photorealistic 3D WebGL silver/titanium iPhone models float horizontally across the `#f5f5f7` stage — left phone turned backward showing triple-lens camera bump & Apple mark, center phone facing forward running the Premotio mobile editor canvas, right phone angled in side profile showing hardware buttons.
  - **Focused Hero Phone (`y = 40,600–43,199`, `ref-13-devices.png`)**: Flanking phones sweep cleanly out of frame as the top-left headline `On every` / `→ device` reveals character-by-character and bottom-right copy fades in:
    - *"Start on desktop. Pick it up on tablet. Finish on your phone."*
    - *"Create a free account and your projects follow you, with 1 GB of media storage in the cloud."*
  - **In-Phone Screen Transition**: Inside the center 3D iPhone screen, the mobile UI smoothly transitions from the main editor canvas (`Grid` timeline) to an upward-sliding `Library 307` bottom sheet showing `Tunnel 01 (10s)` & `Tunnel 02 (14s)` presets while the 3D iPhone subtly rotates in perspective along the Y-axis.

---

### Section 9: Export (`section.export`, `#export`) — `y = 43,200` to `~46,999 px`
- **Reference Screenshot**: `ref-14-export.png` (`y=45000`)
- **Layout (Left Copy & Format Indicators / Right Morphing Aspect Frame)**:
  - **Left column**:
    - Headline: `Make it once.` / `→ Send it out`
    - Row 1 floating white pill: `3:4 | 4:5 | 9:16 | 1:1 | 4:3 | 16:9` (dark pill thumb slides across `9:16` → `1:1` → `16:9` with scroll).
    - Row 2 floating white pills + format note: `[720p | 1080p | 2K | 4K]` (active `4K`) + `[24 | 25 | 30 | 60]` (active `60`) + muted text `MP4 or WebM`.
    - Bottom 2-column subcopy:
      - *"Built for the places design gets seen — feeds, portfolios, case studies, launches."*
      - *"Export in social-ready formats, up to 4K at 60 FPS on Pro."*
  - **Right column**:
    - Rounded black viewport (`#000000`, `border-radius ~ 24px`) containing a live spinning 3D WebGL Ring of posters.
    - **Spring Aspect Morph**: As scroll progresses through `9:16` (`y ~ 43,400`) → `1:1` (`y ~ 43,800`) → `16:9` (`y ~ 45,000`), the black preview window smoothly morphs its width/height with subtle spring overshoot while **faint dashed-border ghost rectangles** remain visible behind it to illustrate the alternate social aspect ratios simultaneously!
  - **Exit to Pricing (`y = 46,000–46,999`)**: Export text & pills fade out; the black frame desaturates to medium grey and shrinks while the 3D cards break out of the ring and spiral upward into a reverse vortex.

---

### Section 10: Pricing (`section.pricing`, `#pricing`) — `y = 47,003` to `48,306 px` (Normal Flow)
- **Reference Screenshot**: `ref-15-pricing.png` (`y=47420`)
- **Layout**:
  - Centered giant 3-line display headline: `Try the whole editor` / `before we ask for` / `your email`
  - Centered 2-line subtitle: *"No card required. Make something first."* / *"Decide what you need later."*
  - Centered floating white pill radio switch (`app-switch`):
    - **Monthly** (default active: black pill, white text) | **Yearly** with inline black badge `−33%`.
    - Clicking **Yearly** slides the black pill over `Yearly`, **inverts the `−33%` badge to white-pill/black-text**, odometer-rolls Pro's `$15` → `$10`, and flips `Billed monthly` → `$120 billed yearly`.
  - **3-Column Equal-Width Card Grid (`ul.pricing__plans`, `681px` tall)**:
    1. **Guest** — *"Just try it"* — **`$0`** (`No signup`):
       - White `#ffffff` card, rounded `24px`, hairline `#e5e5e7` border.
       - Feature rows (separated by hairline `#ececef` dividers): `No account` / `Your own media` / `Works in your browser` / `Projects stay local` / `Exports up to 720p MP4, 10 a month`.
       - Secondary outlined pill CTA: `Open premotio →`
    2. **Free** — *"Save your work"* — **`$0`** (`With a free account`):
       - White `#ffffff` card, rounded `24px`, hairline `#e5e5e7` border.
       - Feature rows: `Cloud projects` / `Access across devices` / `1 GB media storage` / `Exports up to 720p MP4, 10 a month`.
       - Secondary outlined pill CTA: `Create free account →`
    3. **Pro** — *"Remove the limits"* — **`$15` `/ month`** (`Billed monthly`) or **`$10` `/ month`** (`$120 billed yearly`):
       - Highlighted `#ffffff` card with **crisp `1px solid #1d1d1f` dark border**!
       - Feature rows: `50 GB media storage` / `Unlimited exports` / `Up to 4K, MP4 and WebM` / `AI apps (MCP)`.
       - Solid dark primary pill CTA: `Go Pro →` (arrow-swap hover to `→ Go Pro`).
  - **Centered Fine Print**: *"Prices in USD. Taxes may apply at checkout. Payments are handled by Creem, our Merchant of Record. Full refund within 14 days of a first payment."* (underlined link to `/legal/refunds`).

---

### Section 11: Start / Final CTA (`section.start`, `#contact`) — `y = 48,338` to `49,238 px` (`900px` height)
- **Reference Screenshot**: `ref-16-start-cta.png` (`y=48338`)
- **Visuals & Layout**:
  - Full-viewport symmetrical bookend to the Hero! Floating 3D WebGL poster cards with chromatic aberration trails orbit freely across `#f5f5f7`.
  - Centered 3-line display headline with difference blend & scrolling marquee inside parentheses:
    `Put your work in.` / `See where` / `it ( moves )`
  - Centered subtitle: *"No signup. No setup. Nothing to configure first."*
  - Centered side-by-side large pill CTAs (`188×52px` each, `12px` gap):
    - Primary dark pill: `Start creating →`
    - Secondary white/glass outlined pill: `Explore presets →`

---

### Section 12: Dark Footer (`footer.app-footer`) — `y = 49,238` to `49,987 px` (`749px` height)
- **Reference Screenshot**: `ref-17-footer.png` (`y=49238`)
- **Layout on Solid `#000000` Ground**:
  - **Top Row**:
    - Left brand block: White 2-line tagline `Motion ready` / `before you are` + dotted-underlined `support@premotio.com` (`app-link--line`).
    - Right 3-column nav grid (`app-link--roll` hover on every link):
      - **Product**: `Library`, `How it works`, `MCP`, `Pricing`, `Contact`
      - **Socials**: `X / Twitter`, `Instagram`
      - **Legal**: `Terms`, `Privacy`, `Cookies`, `Refunds`, `Template license`, `Acceptable use`, `Cookie settings` (button opening the Cookies preferences card)
  - **Giant Brand Lockup (`app-footer__lockup`, `297px` tall)**:
    - Left: Giant `#ffffff` rounded-square app icon (`297×297px`) housing a **live animated Canvas2D rotating 3D fanned-cards carousel mark** (`canvas.logo-carousel__canvas`).
    - Right: Giant `#ffffff` `premotio` wordmark (`952×228px`) filling the remaining width.
  - **Bottom Bar**:
    - Left: `© 2026 premotio` (muted grey)
    - Center: `Keep scrolling to open premotio ↓` (muted grey — desktop only)
    - Right: `website by emotion` (`emotion` underlined white)

---

### Section 13: Overscroll Handoff (`div.handoff` + `div.handoff-layer`) — `y = 49,987` to `50,734 px` (Desktop Only)
- **Reference Screenshot**: `ref-18-handoff.png` (`y=50600`)
- **Visuals & Choreography**:
  - Scrolling past the bottom edge of the black footer exposes a `747px` `#f5f5f7` reveal zone (`div.handoff`), unveiling the fixed `handoff-layer` underneath.
  - **Center**: Clickable rounded desktop preview window (`950×594px`, soft drop shadow, links to `https://app.premotio.com/?from=site`) showing a crisp live-ready Premotio Editor UI (`Grid 08` active on 3:4 canvas, `Library 313` left panel, `Grid 2D` right inspector, 20s timeline).
  - **Bottom-center floating capsule (`handoff-layer__capsule`)**: White pill (`Opening premotio` + horizontal progress track bar) that fills progressively as the user keeps scrolling toward the bottom, seamlessly launching the web app when full.

---

## 4. Responsive Differences (`1440px` Desktop vs `390px` Mobile)

| Element / Section | Desktop (`1440 × 900`) | Mobile (`390 × 844`) |
| --- | --- | --- |
| **Root Scaling & Height** | Fluid `rem` (`16px` @ 1440px), `docHeight = 50,734px` | `16px` root, `docHeight = 47,883px` |
| **Floating Header (`app-nav`)** | Full lockup (mark + wordmark), 5 center links, `Sign in` + `Open premotio →` | Icon-only square mark on left, `Open premotio →` center-right, circular `=` / `×` menu toggle on right; clicking opens a **frosted-glass dropdown card** (`Library..Contact` + divider + `Sign in →` pill) over dimmed page |
| **Global Right Scroll Ruler** | Visible (`14px` fixed right edge, auto-inverts on dark sections) | **Hidden** (`display: none`) |
| **Overscroll Handoff (`handoff`)** | Active (`747px` reveal + `Keep scrolling to open premotio ↓` in footer) | **Disabled** (`height: 0px`), footer omits center scroll prompt |
| **Hero** | Side-by-side `Designed already` (left) & `Now make it (move)` (right) | Stacked `Designed already` (top-left) above right-aligned `Now make it (move)`; 3 bottom blocks keep left → mid → right stagger |
| **Library** | Horizontal 50/50 split (left 3D wall / right copy) | Vertical split: top ~55% angled 3D poster wall, bottom ~45% copy & CTA |
| **Categories** | Horizontal split (left ruler + 7 stacked items / right 3D stage) | Vertical split: top ~50% 3D stage, bottom ~50% ruler + vertically scrolling category list |
| **Customization** | Horizontal split (left editor frame / center ruler / right steps) | Vertical split: top ~40% dark editor frame, bottom ~60% left ruler + scrolling steps with bottom fade mask |
| **Distortion** | Two white pills side-by-side at bottom-left | Two white pills **stacked vertically** (`Off/Flare/Prism/Bend` above `Amount`) at bottom-left |
| **AI Agents (MCP)** | Side-by-side floating chat card (left) + wide editor (right) | Vertical stack: headline (no `→`) + copy → dark editor card → Claude chat widget docked below |
| **Devices** | 3-iPhone trio intro → centered iPhone with top-left title & bottom-right copy | Top-left `On every → device` → centered 3D iPhone → stacked bottom-left copy |
| **Export** | Side-by-side left copy/pills + right morphing aspect box | Vertical stack: top-left headline → centered morphing aspect box with dashed guides → 3 stacked pill rows → bottom copy |
| **Pricing** | 3-column card grid side-by-side | Single-column stacked cards (`Guest` → `Free` → `Pro`) |
| **Start CTA** | Side-by-side buttons (`Start creating →` \| `Explore presets →`) | Vertically stacked full-width pill buttons |
| **Footer** | 2-column top (brand left, 3 link columns right), giant lockup, 3-item bottom bar | Stacked tagline + email → 2-column `Product`/`Socials` → 2-column `Legal` → full-width lockup → 2-item bottom bar (`© 2026 premotio` / `website by emotion`) |

---

## 5. Captured Reference Screenshots Inventory

All curated desktop reference PNGs below are clean, full-window `1440 × 900` captures rendered with hardware WebGL2 acceleration. They were saved in the local forensics directory and are **not committed** to this repository:

1. `ref-01-hero.png` — Initial hero load: floating 3D cards, difference-blend headline, glass nav
2. `ref-02-hero-ring.png` — Hero mid-scroll: cards sweeping into 3D cylindrical ring
3. `ref-03-library.png` — Library: tilted 3D poster wall and right editorial copy
4. `ref-04-categories-carousels.png` — Categories: Carousels 3D preset with vertical tick ruler
5. `ref-05-categories-rings.png` — Categories: Rings double concentric radial poster wheel
6. `ref-06-shortcut.png` — Shortcut: difference-blended marquee sweeping across fanned deck
7. `ref-07-customization-editor.png` — Customization step 01: full Premotio editor inside dark frame
8. `ref-08-customization-swatches.png` — Customization step 03: purple gradient background wipe & 4 swatches
9. `ref-09-customization-outro.png` — Customization outro: 3-shot timeline & staggered editorial statement
10. `ref-10-distortion-prism.png` — Distortion: Prism shader with prismatic chromatic borders & pills
11. `ref-11-distortion-bend.png` — Distortion: Bend fisheye warp & live Amount percentage meter
12. `ref-12-agents-mcp.png` — AI Agents (MCP): live Claude chat, tool call, multiplayer cursor & toast
13. `ref-13b-devices-trio.png` — Devices intro: three 3D WebGL iPhones rotating in formation
14. `ref-13-devices.png` — Devices hero: angled 3D iPhone displaying Library bottom sheet
15. `ref-14-export.png` — Export: 16:9 morphing aspect window with dashed ghost format guides
16. `ref-15-pricing.png` — Pricing: Monthly 3-tier cards (Guest / Free / Pro) & pill switch
17. `ref-16-start-cta.png` — Start CTA: orbiting 3D cards, `(moves)` marquee, dual CTAs
18. `ref-17-footer.png` — Dark footer: 3 link columns, animated canvas mark & giant wordmark
19. `ref-18-handoff.png` — Overscroll handoff: editor preview window & "Opening premotio" progress capsule
20. `ref-19-cookie-modal.png` — Interactive states: glass nav scroll-up reveal & expandable Cookies modal

Additional raw sweeps (all 7 Categories, preloader frames, Yearly pricing state, Cream/Red swatch clicks, mobile `390 × 844` full section & menu captures) were kept locally and are **not committed**.
