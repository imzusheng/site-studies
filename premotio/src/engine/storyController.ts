/**
 * Master scroll & choreography orchestrator for premotio.com.
 *
 * Unifies:
 * - Lenis smooth scrolling (SmoothScrollManager)
 * - GSAP ScrollTrigger master progress & `.library__wall` opacity timeline
 * - Critically damped scroll spring (`omega = 18`) + `softClamp(0.08, 0.16)`
 * - Dynamic `[data-tall]` section overflow measurement & vertical pan
 * - 240Hz Export spring jelly (`omega = 2*PI/0.6`, `zeta = 0.3`)
 * - Cached `[data-story="..."]` DOM anchor rect measurement for WebGL alignment
 * - Active section `.is-told` / `.is-on` synchronization & pointer velocity tracking
 * - Hash / category / customization step programmatic scrolling
 *
 * Ported directly from production `au-part2-components.js` (L618-715 & L2454-2558).
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type {
  ExportJellyState,
  PinnedSectionName,
  PointerState,
  Rect,
  ScrollStretchZone,
  StoryAnchorName,
  StoryAnchorRects,
  StoryController,
  StoryFrame,
  StorySceneStatus,
} from '../types/story';
import {
  isSpringSettled,
  softClamp,
  stepCriticalSpring,
  stepDampedSpring,
  type SpringState,
} from './math';
import { createSmoothScroll, type SmoothScrollManager } from './smoothScroll';
import {
  computeExportProgress,
  computeExportTargets,
  computeExtraStretchHeights,
  computeStoryFrame,
  createEmptyAnchors,
  getCategoryTargetHeights,
  getCustomizationSwatchTargetOffset,
  getCustomizationTargetHeights,
  getUnitHeight,
  heightsToRawScroll,
  HERO_TIMING,
  PINNED_SECTIONS,
  rawScrollToHeights,
  SCROLL_CLAMP,
  STORY_STRETCH_ZONES,
  TOTAL_BASE_HEIGHTS,
} from './timeline';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

/** Master scroll spring natural frequency (`cC = 18` in production). */
export const MASTER_SCROLL_OMEGA = 18;

/** Export 240Hz jelly spring constants (`$y` & `eb` in production). */
export const EXPORT_JELLY_SPRING = {
  omega: (2 * Math.PI) / 0.6,
  zeta: 0.3,
  substep: 1 / 240,
} as const;

export interface StoryStageElements {
  story: HTMLElement;
  stage: HTMLElement;
  room: HTMLElement;
  mark?: HTMLElement | null;
  canvas?: HTMLCanvasElement | null;
}

export interface StoryControllerOptions {
  /** Optional pre-created SmoothScrollManager; one is created automatically if omitted. */
  smoothScroll?: SmoothScrollManager;
  /** Initial loader started flag (controls whether scene delta time advances). Default: true. */
  loaderStarted?: boolean;
  /** Optional callback when active pinned section changes (e.g. analytics / UI hooks). */
  onSectionChange?: (section: PinnedSectionName, index: number) => void;
}

interface EndSectionMetrics {
  from: number;
  top: number;
  height: number;
  release: number;
}

interface JellySpringPair {
  f: SpringState;
  out: SpringState;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isCoarsePointer(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

function stepExportJelly(
  state: JellySpringPair,
  target: ExportJellyState,
  dt: number
): JellySpringPair {
  const { omega, zeta, substep } = EXPORT_JELLY_SPRING;
  const k = omega * omega;
  let { f, out } = state;

  for (let remaining = dt; remaining > 1e-9; remaining -= substep) {
    const h = Math.min(substep, remaining);
    f = stepDampedSpring(f, k * target.f, h, omega, zeta);
    out = stepDampedSpring(out, k * target.out, h, omega, zeta);
  }

  return { f, out };
}

const HASH_TO_SECTION_INDEX: Record<string, number> = {
  hero: 0,
  library: 1,
  categories: 2,
  shortcut: 3,
  'how-it-works': 4,
  customization: 4,
  distortion: 5,
  mcp: 6,
  agents: 6,
  devices: 7,
  export: 8,
};

export class StoryControllerImpl implements StoryController {
  private readonly smoothScroll: SmoothScrollManager;
  private readonly ownsSmoothScroll: boolean;
  private readonly onSectionChange?: (section: PinnedSectionName, index: number) => void;

  private elements: StoryStageElements | null = null;
  private gsapCtx: gsap.Context | null = null;
  private attached = false;
  private destroyed = false;

  // Layout & stretch state
  private unit: number;
  private tallZones: ScrollStretchZone[] = STORY_STRETCH_ZONES.map((z) => ({ ...z }));
  private tallElements: Array<HTMLElement | null> = STORY_STRETCH_ZONES.map(() => null);
  private lastPans: number[] = [];
  private endMetrics: EndSectionMetrics | null = null;
  private lastActiveSection = -1;

  // Master scroll spring state (`P` in production)
  private scrollSpring = {
    raw: 0,
    shown: 0,
    pace: 0,
    ready: false,
  };

  // Export 240Hz jelly spring state
  private jellySpring: JellySpringPair | null = null;
  private manualJellyOverride = false;

  // Anchor DOM cache & viewport origin
  private anchorCache = new Map<StoryAnchorName, HTMLElement | null>();
  private canvasOrigin = { left: 0, top: 0 };
  private anchors: StoryAnchorRects = createEmptyAnchors();

  // Pointer state (with 0.35 exponential velocity smoothing matching StoryScene.client)
  private rawPointer = { x: 0, y: 0, active: false };
  private prevPointer: { x: number; y: number } | null = null;
  private pointer: PointerState = { x: 0, y: 0, vx: 0, vy: 0, active: false };

  // Scene & loader readiness
  private sceneStatus: StorySceneStatus = 'waiting';
  private readyProgress = 0;
  private loaderStarted: boolean;

  // Subscribers & current frame snapshot
  private frame: StoryFrame;
  private listeners = new Set<(frame: StoryFrame) => void>();
  private statusListeners = new Set<(status: StorySceneStatus) => void>();
  private readyListeners = new Set<(ratio: number) => void>();

  constructor(options: StoryControllerOptions = {}) {
    this.ownsSmoothScroll = !options.smoothScroll;
    this.smoothScroll = options.smoothScroll ?? createSmoothScroll();
    this.onSectionChange = options.onSectionChange;
    this.loaderStarted = options.loaderStarted ?? true;
    this.unit =
      typeof window !== 'undefined' ? getUnitHeight(window.innerHeight) : getUnitHeight(900);
    this.frame = computeStoryFrame(0, null, this.anchors);
  }

  /** Attach to the `.story` DOM tree and start scroll/spring/anchor synchronization. */
  public attach(elements: StoryStageElements): void {
    if (this.destroyed) return;
    if (this.attached) {
      this.detach();
    }

    this.elements = elements;
    this.attached = true;
    this.anchorCache.clear();
    this.lastActiveSection = -1;
    this.scrollSpring.ready = false;

    this.measureLayout();
    ScrollTrigger.addEventListener('refreshInit', this.handleRefreshInit);

    const { story, stage } = elements;

    this.gsapCtx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: story,
        start: 'top top',
        end: 'max',
        onUpdate: (self) => {
          this.onRawScrollUpdate(Math.max(0, self.scroll()) / this.unit);
        },
        onRefresh: (self) => {
          this.onRawScrollUpdate(Math.max(0, self.scroll()) / this.unit);
        },
      });
    }, stage);

    if (typeof window !== 'undefined' && !prefersReducedMotion()) {
      window.addEventListener('pointermove', this.handlePointerActive, { passive: true });
      window.addEventListener('pointerdown', this.handlePointerActive, { passive: true });
      window.addEventListener('pointerup', this.handlePointerEnd, { passive: true });
      window.addEventListener('pointercancel', this.handlePointerEnd, { passive: true });
      document.documentElement.addEventListener('pointerleave', this.handlePointerEnd, {
        passive: true,
      });
    }

    // Priority pre-tick to measure anchors before main tick
    gsap.ticker.add(this.measureAnchors, false, true);
    gsap.ticker.add(this.handleTick);

    // Initial synchronous sync
    this.measureAnchors();
    this.onRawScrollUpdate(Math.max(0, this.smoothScroll.getScroll()) / this.unit);
  }

  /** Set or update the WebGL canvas element used as the anchor coordinate origin. */
  public setCanvas(canvas: HTMLCanvasElement | null): void {
    if (this.elements) {
      this.elements.canvas = canvas;
    }
  }

  /** Detach DOM listeners and ScrollTriggers without destroying SmoothScroll. */
  public detach(): void {
    if (!this.attached) return;
    this.attached = false;

    ScrollTrigger.removeEventListener('refreshInit', this.handleRefreshInit);
    gsap.ticker.remove(this.measureAnchors);
    gsap.ticker.remove(this.handleTick);

    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', this.handlePointerActive);
      window.removeEventListener('pointerdown', this.handlePointerActive);
      window.removeEventListener('pointerup', this.handlePointerEnd);
      window.removeEventListener('pointercancel', this.handlePointerEnd);
      document.documentElement.removeEventListener('pointerleave', this.handlePointerEnd);
    }

    this.gsapCtx?.revert();
    this.gsapCtx = null;

    for (const el of this.tallElements) {
      if (el) el.style.transform = '';
    }
    this.tallElements = [];
    this.lastPans = [];
    this.anchorCache.clear();
    this.elements = null;
  }

  /** Full teardown (detaches DOM and destroys owned SmoothScrollManager). */
  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.detach();
    if (this.ownsSmoothScroll) {
      this.smoothScroll.destroy();
    }
    this.listeners.clear();
    this.statusListeners.clear();
    this.readyListeners.clear();
  }

  /** Re-measure layout heights, `[data-tall]` zones, and refresh ScrollTrigger. */
  public refresh(): void {
    if (this.destroyed) return;
    this.measureLayout();
    this.smoothScroll.resize();
    ScrollTrigger.refresh();
  }

  // --- StoryController Interface Implementation ---

  public getFrame(): StoryFrame {
    return this.frame;
  }

  public subscribe(listener: (frame: StoryFrame) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public scrollToHeights(heights: number, onComplete?: () => void): void {
    const rawHeights = heightsToRawScroll(heights, this.tallZones, this.unit);
    const targetPx = Math.max(0, rawHeights * this.unit);
    this.smoothScroll.scrollTo(targetPx, { onComplete });
  }

  public scrollToCategory(categoryIndex: number): void {
    this.scrollToHeights(getCategoryTargetHeights(categoryIndex));
  }

  public scrollToCustomizationStep(stepOffset: number): void {
    this.scrollToHeights(getCustomizationTargetHeights(stepOffset));
  }

  public scrollToCustomizationSwatch(swatchIndex: number): void {
    this.scrollToCustomizationStep(getCustomizationSwatchTargetOffset(swatchIndex));
  }

  public scrollToHash(hash: string): boolean {
    if (typeof document === 'undefined' || typeof window === 'undefined') return false;

    const clean = hash.replace(/^\/?#/, '').trim().toLowerCase();
    if (!clean || clean === 'top') {
      this.smoothScroll.scrollTo(0);
      return true;
    }

    // 1. Check pinned section aliases (e.g. #library, #how-it-works, #mcp)
    if (clean in HASH_TO_SECTION_INDEX) {
      const idx = HASH_TO_SECTION_INDEX[clean];
      const meta = PINNED_SECTIONS[idx];
      if (meta) {
        this.scrollToHeights(meta.at);
        return true;
      }
    }

    // 2. Look up DOM element by id
    const target = document.getElementById(clean);
    if (!target) return false;

    // If inside `.story__stage`, map to its pinned section `.at` height
    const stage = this.elements?.stage ?? document.querySelector<HTMLElement>('.story__stage');
    if (stage && stage.contains(target)) {
      const sections = Array.from(stage.querySelectorAll<HTMLElement>(':scope > section'));
      const sectionIdx = sections.findIndex((sec) => sec === target || sec.contains(target));
      if (sectionIdx >= 0 && PINNED_SECTIONS[sectionIdx]) {
        this.scrollToHeights(PINNED_SECTIONS[sectionIdx].at);
        return true;
      }
    }

    // Otherwise scroll to regular document flow position (e.g. #pricing, #contact)
    const topPx = target.getBoundingClientRect().top + window.scrollY;
    this.smoothScroll.scrollTo(Math.max(0, topPx));
    return true;
  }

  public setJelly(jelly: ExportJellyState): void {
    this.manualJellyOverride = true;
    this.jellySpring = {
      f: { x: jelly.f, v: 0 },
      out: { x: jelly.out, v: 0 },
    };
    if (
      Math.abs(jelly.f - this.frame.jelly.f) > 1e-5 ||
      Math.abs(jelly.out - this.frame.jelly.out) > 1e-5
    ) {
      this.frame = {
        ...this.frame,
        jelly: { f: jelly.f, out: jelly.out },
      };
      this.notifyFrame();
    }
  }

  public getSceneStatus(): StorySceneStatus {
    return this.sceneStatus;
  }

  public setSceneStatus(status: StorySceneStatus): void {
    if (this.sceneStatus === status) return;
    this.sceneStatus = status;
    for (const listener of this.statusListeners) {
      listener(status);
    }
  }

  public getReadyProgress(): number {
    return this.readyProgress;
  }

  public setReadyProgress(ratio: number): void {
    const clamped = Math.max(0, Math.min(1, ratio));
    if (clamped === this.readyProgress) return;
    this.readyProgress = clamped;
    for (const listener of this.readyListeners) {
      listener(clamped);
    }
  }

  // --- Extended Helpers for WebGL, Shell, and Sections ---

  public subscribeStatus(listener: (status: StorySceneStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public subscribeReady(listener: (ratio: number) => void): () => void {
    this.readyListeners.add(listener);
    return () => {
      this.readyListeners.delete(listener);
    };
  }

  public getSmoothScroll(): SmoothScrollManager {
    return this.smoothScroll;
  }

  public getPointer(): PointerState {
    return this.pointer;
  }

  public getUnit(): number {
    return this.unit;
  }

  public getTallZones(): readonly ScrollStretchZone[] {
    return this.tallZones;
  }

  public setLoaderStarted(started: boolean): void {
    this.loaderStarted = started;
  }

  public isLoaderStarted(): boolean {
    return this.loaderStarted;
  }

  // --- Internal Layout, Scroll Spring, Jelly & Anchor Mechanics ---

  private handleRefreshInit = (): void => {
    this.measureLayout();
  };

  private measureLayout(): void {
    if (!this.elements || typeof window === 'undefined') return;
    const { story, stage, room, mark } = this.elements;

    const vh = window.innerHeight;
    const unit = getUnitHeight(vh);
    this.unit = unit;

    const sections = Array.from(stage.querySelectorAll<HTMLElement>(':scope > section'));
    const dynamicZones: Array<ScrollStretchZone & { screen: HTMLElement | null }> = [];

    for (let idx = 0; idx < sections.length; idx++) {
      const sec = sections[idx];
      const tallEl = sec.querySelector<HTMLElement>('[data-tall]');
      const overflowPx = tallEl ? Math.round(tallEl.offsetHeight - sec.clientHeight) : 0;
      const meta = PINNED_SECTIONS[idx];
      if (!tallEl || overflowPx <= 0 || !meta) continue;
      dynamicZones.push({
        from: meta.at,
        to: meta.till ?? meta.at,
        px: overflowPx,
        by: 1,
        back: meta.back,
        screen: tallEl,
      });
    }

    const staticZones = STORY_STRETCH_ZONES.map((z) => ({
      ...z,
      px: 0,
      screen: null as HTMLElement | null,
    }));

    const merged = [...dynamicZones, ...staticZones].sort((a, b) => a.from - b.from);

    for (const prevEl of this.tallElements) {
      if (prevEl) prevEl.style.transform = '';
    }

    this.tallElements = merged.map((z) => z.screen);
    this.lastPans = [];
    this.tallZones = merged.map(({ screen: _screen, ...zone }) => zone);

    const extraStretch = computeExtraStretchHeights(this.tallZones, unit);
    room.style.height = `${(TOTAL_BASE_HEIGHTS + extraStretch) * unit}px`;
    stage.style.height = `${vh}px`;
    if (mark) {
      mark.style.top = `${HERO_TIMING.scroll * unit}px`;
    }

    const contactEl = story.querySelector<HTMLElement>('#contact');
    const storyRect = story.getBoundingClientRect();
    if (contactEl) {
      const contactRect = contactEl.getBoundingClientRect();
      this.endMetrics = {
        from: storyRect.top + window.scrollY,
        top: contactRect.top - storyRect.top,
        height: contactRect.height,
        release: storyRect.height - vh,
      };
    } else {
      this.endMetrics = null;
    }
  }

  private onRawScrollUpdate(rawHeights: number): void {
    this.scrollSpring.raw = rawHeights;
    if (!(this.scrollSpring.ready && !prefersReducedMotion())) {
      this.scrollSpring.ready = true;
      this.scrollSpring.shown = rawHeights;
      this.scrollSpring.pace = 0;
      this.applyRawHeights(rawHeights);
    }
  }

  private applyRawHeights(rawHeights: number): void {
    const { heights, pans } = rawScrollToHeights(rawHeights, this.tallZones, this.unit);

    for (let i = 0; i < this.tallElements.length; i++) {
      const el = this.tallElements[i];
      if (!el) continue;
      const rounded = Math.round((pans[i] ?? 0) * 10) / 10;
      if (this.lastPans[i] !== rounded) {
        this.lastPans[i] = rounded;
        el.style.transform = rounded ? `translateY(${-rounded}px)` : '';
      }
    }

    const nextFrame = computeStoryFrame(heights, this.frame, this.anchors);
    this.syncActiveSectionDom(nextFrame.activeSectionIndex, nextFrame.activeSection);
    this.frame = nextFrame;
    this.notifyFrame();
  }

  private syncActiveSectionDom(sectionIndex: number, sectionName: PinnedSectionName): void {
    const stage = this.elements?.stage;
    if (!stage || sectionIndex === this.lastActiveSection) return;

    this.lastActiveSection = sectionIndex;
    stage.classList.add('is-told');

    const sections = stage.querySelectorAll<HTMLElement>(':scope > section');
    for (let i = 0; i < sections.length; i++) {
      sections[i].classList.toggle('is-on', i === sectionIndex);
    }

    this.onSectionChange?.(sectionName, sectionIndex);
  }

  private handlePointerActive = (e: PointerEvent): void => {
    this.rawPointer.x = e.clientX;
    this.rawPointer.y = e.clientY;
    this.rawPointer.active =
      e.pointerType === 'mouse' || e.buttons > 0 || e.type === 'pointerdown';
  };

  private handlePointerEnd = (): void => {
    this.rawPointer.active = false;
  };

  private queryAnchor(name: StoryAnchorName): Rect | null {
    if (typeof document === 'undefined') return null;
    let el = this.anchorCache.get(name) ?? null;
    if (!el || !el.isConnected) {
      el = document.querySelector<HTMLElement>(`[data-story="${name}"]`);
      this.anchorCache.set(name, el);
    }
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      left: rect.left - this.canvasOrigin.left,
      top: rect.top - this.canvasOrigin.top,
      width: rect.width,
      height: rect.height,
    };
  }

  private computeStartAnchor(measuredStart: Rect | null): Rect | null {
    if (typeof window === 'undefined') return measuredStart;
    if (isCoarsePointer() || !this.endMetrics) return measuredStart;

    const lenis = this.smoothScroll.getLenis();
    if (!lenis) return measuredStart;

    const scrollDelta = lenis.scroll - this.endMetrics.from;
    const clamped = Math.min(Math.max(scrollDelta, 0), this.endMetrics.release);
    const width =
      this.elements?.canvas?.clientWidth ||
      this.elements?.stage?.clientWidth ||
      window.innerWidth;

    return {
      left: 0,
      top: this.endMetrics.top - clamped,
      width,
      height: this.endMetrics.height,
    };
  }

  private measureAnchors = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

    const canvasRect = this.elements?.canvas?.getBoundingClientRect();
    this.canvasOrigin = {
      left: canvasRect?.left ?? 0,
      top: canvasRect?.top ?? 0,
    };

    const wall = this.queryAnchor('wall');
    const field = this.queryAnchor('categories');
    const panel = this.queryAnchor('panel');
    const later = this.queryAnchor('panel-later');
    const aPanel = this.queryAnchor('agents-panel');
    const aFrame = this.queryAnchor('agents-frame');
    const aShot = this.queryAnchor('agents-shot');
    const aPicture = this.queryAnchor('agents-picture');
    const phone = this.queryAnchor('devices-phone');
    const stage = this.queryAnchor('export-room');
    const rawStart = this.queryAnchor('start');

    this.anchors = {
      wall,
      field,
      panel,
      later,
      agents:
        aPanel && aFrame && aShot && aPicture
          ? { panel: aPanel, frame: aFrame, shot: aShot, picture: aPicture }
          : null,
      phone,
      stage,
      start: this.computeStartAnchor(rawStart),
    };

    this.frame.anchors = this.anchors;
  };

  private handleTick = (_time: number, deltaMs: number): void => {
    const dt = Math.min(0.1, deltaMs / 1000);

    // 1. Update smoothed pointer velocity
    this.pointer.active = this.rawPointer.active;
    const instVx = this.prevPointer && dt > 0 ? (this.rawPointer.x - this.prevPointer.x) / dt : 0;
    const instVy = this.prevPointer && dt > 0 ? (this.rawPointer.y - this.prevPointer.y) / dt : 0;
    this.pointer.vx += (instVx - this.pointer.vx) * 0.35;
    this.pointer.vy += (instVy - this.pointer.vy) * 0.35;
    this.pointer.x = this.rawPointer.x;
    this.pointer.y = this.rawPointer.y;
    this.prevPointer = this.pointer.active
      ? { x: this.rawPointer.x, y: this.rawPointer.y }
      : null;

    // 2. Step master scroll spring (`omega = 18` + `softClamp(0.08, 0.16)`)
    let frameUpdated = false;
    if (this.scrollSpring.shown !== this.scrollSpring.raw || this.scrollSpring.pace !== 0) {
      const next = stepCriticalSpring(
        { x: this.scrollSpring.shown, v: this.scrollSpring.pace },
        this.scrollSpring.raw,
        dt,
        MASTER_SCROLL_OMEGA
      );
      if (isSpringSettled(next, this.scrollSpring.raw)) {
        this.scrollSpring.shown = this.scrollSpring.raw;
        this.scrollSpring.pace = 0;
      } else {
        this.scrollSpring.shown = next.x;
        this.scrollSpring.pace = next.v;
      }

      const clampedDiff = softClamp(
        this.scrollSpring.raw - this.scrollSpring.shown,
        SCROLL_CLAMP.knee,
        SCROLL_CLAMP.most
      );
      this.applyRawHeights(this.scrollSpring.raw - clampedDiff);
      frameUpdated = true;
    }

    // 3. Step 240Hz Export jelly spring unless manually overridden this tick
    if (!this.manualJellyOverride) {
      const exportProgress = computeExportProgress(this.frame.heights);
      const target = computeExportTargets(exportProgress);

      if (!this.jellySpring || prefersReducedMotion()) {
        this.jellySpring = {
          f: { x: target.f, v: 0 },
          out: { x: target.out, v: 0 },
        };
      } else {
        this.jellySpring = stepExportJelly(this.jellySpring, target, dt);
      }

      const nextJelly: ExportJellyState = {
        f: this.jellySpring.f.x,
        out: this.jellySpring.out.x,
      };

      if (
        Math.abs(nextJelly.f - this.frame.jelly.f) > 1e-5 ||
        Math.abs(nextJelly.out - this.frame.jelly.out) > 1e-5
      ) {
        this.frame = {
          ...this.frame,
          jelly: nextJelly,
        };
        if (!frameUpdated) {
          this.notifyFrame();
        }
      }
    }
    this.manualJellyOverride = false;
  };

  private notifyFrame(): void {
    const snapshot = this.frame;
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export function createStoryController(options?: StoryControllerOptions): StoryControllerImpl {
  return new StoryControllerImpl(options);
}
