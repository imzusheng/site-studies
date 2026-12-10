import * as THREE from 'three';
import type {
  DistortionLook,
  ExportJellyState,
  PointerState,
  Rect,
  StoryFrame,
  StorySceneStatus,
  Vec2,
  Vec3,
  Vec4,
  ViewportSize,
} from '../../types/story';
import {
  CARD_CAMERA_FAR,
  CARD_CAMERA_NEAR,
  createCardSystem,
  packTextureArray,
  type CardSystem,
  type LoadedPicture,
} from './CardSystem';
import { createDevicePhones, type DevicePhones } from './DevicePhones';
import { createFluidWake, type FluidWake } from './FluidWake';
import {
  canBypassPost,
  createPostProcess,
  type PostParams,
  type PostProcess,
} from './PostProcess';
import {
  CUSTOM_TEXTURES,
  EMPTY_ORDER_STATE,
  FOCAL,
  H_DISTORT_START,
  HERO_TIMING,
  IDLE_POINTER,
  cardCorners,
  clamp,
  createHeroWorld,
  easeInOutCubicRange,
  frameScale,
  remap,
  ringMetrics,
  sheetToCard,
  smoothstep,
  topoDepthSort,
  type HeroWorld,
  type OrderState,
} from './geometryMath';
import { createPassage, type PassageEngine } from './passage';
import { createCategoriesEngine, type CategoriesEngine, type CategoriesStepOutput } from './presets';
import {
  DEVICES_CFG,
  DISTORT_CFG,
  EXPORT_CFG,
  calmDistortionLook,
  computeAgentsProgress,
  computeCustomizationClip,
  computeCustomizationCards,
  computeCustomizationProgress,
  computeDevicesProgress,
  computeDistortionProgress,
  computeExportProgress,
  computeExportScene,
  computeShortcutCards,
  computeShortcutProgress,
  evaluateDevicesIdle,
  evaluateDevicesState,
  evaluateDevicesWarp,
  evaluateDistortionLook,
  exportFormatTarget,
  exportOutTarget,
  exportPhoneLeaveTurn,
  initExportJelly,
  lerpPanelRect,
  stepExportJelly,
  type DevicesRenderState,
  type ExportJellySpring,
} from './storyPhases';
import type { MakerWorkerRequest, MakerWorkerResponse } from '../worker/maker.worker';

export interface StorySceneOptions {
  canvas: HTMLCanvasElement;
  onProgress?: (ratio: number) => void;
  onReady?: () => void;
  onStatusChange?: (status: StorySceneStatus) => void;
  onJellyUpdate?: (jelly: ExportJellyState) => void;
}

const HERO_APPEAR_DUR = 1.1; // Jy
const START_SEEN_TAU = 0.12; // Yy
const PRISM_FACTORS = { carousel: 0.45, wall: 0.35 }; // Xy
const GROUND_RGB: Vec3 = [245 / 255, 245 / 255, 247 / 255]; // #f5f5f7
const SCRIM_RGB: Vec3 = [0, 0, 0];
const SCRIM_ALPHA = 0.2;

const easeOutCubic = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 3;

const POSTER_URLS = Array.from({ length: 9 }, (_, i) => `/pictures/${i + 1}.webp`);
const CUSTOM_URLS = CUSTOM_TEXTURES.map((name) => `/customization/${name}.webp`);

function scheduleIdle(): Promise<void> {
  return new Promise((resolve) => {
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    if (typeof ric === 'function') {
      ric(() => resolve(), { timeout: 400 });
    } else {
      setTimeout(resolve, 30);
    }
  });
}

export class StoryScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly options: StorySceneOptions;

  private disposed = false;
  private initialized = false;
  private drawnOnce = false;
  private status: StorySceneStatus = 'waiting';
  private contextLostCount = 0;

  private still = false;
  private hover = true;
  private finger = false;
  private sheetCount = 20;
  private dpr = 1;

  private renderer: THREE.WebGLRenderer | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private pictures: LoadedPicture[] = [];
  private backPromises = new Map<number, Promise<void>>();
  private aspects: number[] = [];

  private worker: Worker | null = null;
  private sentCast = -1;
  private passageOpts = { aspects: [] as number[], count: 20, still: false, fed: false };
  private categoriesOpts = { aspects: [] as number[], still: false, fed: false };

  private passage: PassageEngine | null = null;
  private categories: CategoriesEngine | null = null;
  private cards: CardSystem | null = null;
  private post: PostProcess | null = null;
  private wake: FluidWake | null = null;
  private phones: DevicePhones | null = null;

  private startWorld: HeroWorld | null = null;
  private startOrder: OrderState = EMPTY_ORDER_STATE;
  private startElapsed = 0;
  private startSeenSmooth: number | null = null;

  private elapsed = 0;
  private offscreenCleared = false;
  private lastStillKey = '';

  private jellySpring: ExportJellySpring | null = null;
  private lastJelly: ExportJellyState = { f: 0, out: 0 };
  private phoneCursor = { time: 0, x: 0, y: 0 };

  private onContextLostBound: (e: Event) => void;

  constructor(options: StorySceneOptions) {
    this.options = options;
    this.canvas = options.canvas;
    this.onContextLostBound = this.handleContextLost.bind(this);
    this.canvas.addEventListener('webglcontextlost', this.onContextLostBound);
    void this.init();
  }

  private setStatus(next: StorySceneStatus) {
    if (this.status === next) return;
    this.status = next;
    this.options.onStatusChange?.(next);
  }

  private handleContextLost(e: Event) {
    e.preventDefault();
    this.contextLostCount++;
    this.initialized = false;
    this.drawnOnce = false;
    this.canvas.classList.remove('is-drawn');
    this.teardownResources();
    if (this.contextLostCount > 3 || this.disposed) {
      this.setStatus('failed');
      return;
    }
    if (document.visibilityState === 'visible') {
      void this.init();
    } else {
      const onVis = () => {
        if (document.visibilityState === 'visible') {
          document.removeEventListener('visibilitychange', onVis);
          if (!this.disposed) void this.init();
        }
      };
      document.addEventListener('visibilitychange', onVis);
    }
  }

  private async init() {
    try {
      this.still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.hover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      this.finger = window.matchMedia('(pointer: coarse)').matches;
      this.sheetCount = window.innerWidth < 700 ? 12 : 20;
      const maxTexDim = this.finger
        ? Math.ceil(1.25 * Math.max(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio || 1, 1.5))
        : 0;

      const ctxOpts: WebGLContextAttributes = {
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
      };
      const gl = this.canvas.getContext('webgl2', ctxOpts);
      if (!gl) {
        throw new Error('WebGL2 unavailable');
      }

      const renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        context: gl,
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = false;
      this.renderer = renderer;

      const texLoader = new THREE.TextureLoader();
      const loadPicture = async (url: string): Promise<LoadedPicture> => {
        const tex = await texLoader.loadAsync(url);
        tex.colorSpace = THREE.NoColorSpace;
        tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        const img = tex.image as HTMLImageElement | ImageBitmap;
        const aspect = img.width / img.height;
        const maxSide = Math.max(img.width, img.height);
        if (maxTexDim && maxSide > maxTexDim) {
          const scale = maxTexDim / maxSide;
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img as CanvasImageSource, 0, 0, c.width, c.height);
            tex.image = c;
          }
        }
        return { texture: tex, aspect };
      };

      const posterPics = await Promise.all(POSTER_URLS.map(loadPicture));
      if (this.disposed) {
        posterPics.forEach((p) => p.texture.dispose());
        renderer.dispose();
        return;
      }

      this.pictures = [...posterPics];
      this.backPromises.clear();
      for (const url of CUSTOM_URLS) {
        const placeholder: LoadedPicture = { texture: new THREE.Texture(), aspect: 1 };
        const idx = this.pictures.push(placeholder) - 1;
        this.backPromises.set(
          idx,
          loadPicture(url).then(
            (loaded) => {
              if (this.disposed) {
                loaded.texture.dispose();
                return;
              }
              placeholder.texture.dispose();
              Object.assign(placeholder, loaded);
            },
            (err) => {
              console.warn(`Could not load texture ${url}`, err);
            },
          ),
        );
      }

      this.aspects = posterPics.map((p) => p.aspect);

      // Spawn off-thread maker worker with graceful main-thread fallback
      let worker: Worker | null = null;
      try {
        worker = new Worker(new URL('../worker/maker.worker.ts', import.meta.url), {
          type: 'module',
        });
      } catch {
        worker = null;
      }
      this.worker = worker;

      this.passageOpts = {
        aspects: this.aspects,
        count: this.sheetCount,
        still: this.still,
        fed: !!worker,
      };
      this.categoriesOpts = {
        aspects: this.aspects,
        still: this.still,
        fed: !!worker,
      };
      this.passage = createPassage(this.passageOpts);
      this.categories = createCategoriesEngine(this.categoriesOpts);
      this.sentCast = -1;

      if (worker) {
        worker.onmessage = (event: MessageEvent<MakerWorkerResponse>) => {
          const msg = event.data;
          if (msg.kind === 'passage') {
            this.passage?.feed(msg);
          } else {
            for (const piece of msg.pieces) {
              this.categories?.feed(msg.cast, piece);
            }
          }
        };
        worker.onerror = () => {
          this.worker?.terminate();
          this.worker = null;
          this.passageOpts.fed = false;
          this.categoriesOpts.fed = false;
          this.sentCast = -1;
        };
      }

      const packed = await packTextureArray(this.pictures, () => new Promise((r) => setTimeout(r, 0)));
      if (this.disposed) {
        packed?.texture.dispose();
        this.teardownResources();
        return;
      }

      this.cards = createCardSystem(this.pictures, GROUND_RGB, packed);
      this.post = createPostProcess(GROUND_RGB);
      this.wake = this.still ? null : createFluidWake(renderer);
      this.camera = new THREE.PerspectiveCamera(50, 1, CARD_CAMERA_NEAR, CARD_CAMERA_FAR);
      this.camera.position.set(0, 0, FOCAL);
      this.phones = createDevicePhones(renderer);
      this.elapsed = this.still ? HERO_APPEAR_DUR : 0;

      this.initialized = true;
      this.setStatus('on');
      this.resize();
      void this.prepare();
    } catch (err) {
      console.warn('StoryScene WebGL2 failed to start:', err);
      this.teardownResources();
      this.setStatus('failed');
      this.options.onProgress?.(1);
      this.options.onReady?.();
    }
  }

  private async prepare() {
    if (!this.renderer || !this.cards || !this.camera || !this.phones) return;
    const renderer = this.renderer;
    const cards = this.cards;
    const camera = this.camera;
    const phones = this.phones;

    const tempRT = this.sceneRT ?? new THREE.WebGLRenderTarget(4, 4);
    const jobs: Array<() => Promise<unknown> | void> = [
      () => cards.prepare(renderer, camera, tempRT),
      ...this.pictures.flatMap((pic, idx) =>
        cards.onLayers(idx)
          ? []
          : [
              async () => {
                await this.backPromises.get(idx);
                if (!this.disposed) renderer.initTexture(pic.texture);
              },
            ],
      ),
      ...Array.from({ length: phones.steps - phones.begun }, () => () => phones.step()),
      () => {
        if (this.sceneRT) phones.reserve(this.sceneRT);
      },
    ];

    for (let i = 0; i < jobs.length; i++) {
      await scheduleIdle();
      if (this.disposed) break;
      await jobs[i]();
      if (!this.disposed && this.contextLostCount === 0) {
        this.options.onProgress?.((i + 1) / jobs.length);
      }
    }
    if (tempRT !== this.sceneRT) tempRT.dispose();
    if (!this.disposed) {
      this.options.onProgress?.(1);
      this.options.onReady?.();
    }
  }

  public resize(): void {
    if (!this.initialized || !this.renderer || !this.camera || !this.passage || !this.categories) return;
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || window.innerWidth));
    const height = Math.max(1, Math.round(rect.height || window.innerHeight));
    const vp: ViewportSize = { width, height };
    this.dpr = Math.min(window.devicePixelRatio || 1, this.finger ? 1.5 : 2);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(width, height, false);

    this.camera.fov = (2 * Math.atan(height / 2 / FOCAL) * 180) / Math.PI;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    const buf = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.sceneRT?.dispose();
    this.sceneRT = new THREE.WebGLRenderTarget(Math.max(1, buf.x), Math.max(1, buf.y), {
      depthBuffer: true,
    });

    this.passage.resize(vp);
    this.categories.resize(vp);
    this.startWorld?.resize(vp);
    this.startOrder = EMPTY_ORDER_STATE;
    this.lastStillKey = '';
  }

  private dispatchWorkerCast(wall: Rect | null, field: Rect | null) {
    if (!this.worker || !this.passage) return;
    const castInput = this.passage.castInput;
    if (!castInput || this.passage.casts === this.sentCast || !wall || !field) return;
    this.sentCast = this.passage.casts;
    const req: MakerWorkerRequest = {
      cast: this.passage.casts,
      frame: this.passage.frame,
      aspects: this.aspects,
      count: this.sheetCount,
      still: this.still,
      wall,
      field,
      poses: castInput.poses,
      slid: castInput.slid,
    };
    this.worker.postMessage(req);
  }

  public update(
    frame: StoryFrame,
    dtRaw: number,
    pointer: PointerState = IDLE_POINTER,
    _scrollY = 0,
    _timeSec = 0,
  ): void {
    if (
      this.disposed ||
      !this.initialized ||
      !this.renderer ||
      !this.camera ||
      !this.sceneRT ||
      !this.passage ||
      !this.categories ||
      !this.cards ||
      !this.post ||
      !this.phones
    ) {
      return;
    }

    const dt = clamp(dtRaw, 0, 0.1);
    this.elapsed += dt;
    const cardDt = this.still ? 0 : dt;
    const heights = frame.heights ?? 0;
    const anchors = frame.anchors;

    // 240Hz Export spring jelly update
    const expP = computeExportProgress(heights);
    const jellyTarget: ExportJellyState = {
      f: exportFormatTarget(expP),
      out: exportOutTarget(expP),
    };
    this.jellySpring =
      !this.jellySpring || this.still
        ? initExportJelly(jellyTarget.f, jellyTarget.out)
        : stepExportJelly(this.jellySpring, jellyTarget, dt);
    const curJelly: ExportJellyState = {
      f: this.jellySpring.f.x,
      out: this.jellySpring.out.x,
    };
    if (
      Math.abs(curJelly.f - this.lastJelly.f) > 1e-5 ||
      Math.abs(curJelly.out - this.lastJelly.out) > 1e-5
    ) {
      this.lastJelly = curJelly;
      this.options.onJellyUpdate?.(curJelly);
    }

    // Phase 1 & 2: Hero -> Carousel -> Library Wall
    const passageCards = this.passage.step(dt, pointer, {
      progress: frame.progress,
      wall: anchors.wall,
      slide: frame.slide,
      over: frame.over,
      heights,
    });
    this.dispatchWorkerCast(anchors.wall, anchors.field);

    const vp = this.passage.frame;
    const fullBox: Rect = { left: 0, top: 0, width: vp.width, height: vp.height };
    const passageLens = this.passage.lensAt(this.passage.progress);

    // Phase 3: Categories (7 live 3D presets)
    let stageOut: CategoriesStepOutput | null = this.categories.step(
      dt,
      {
        over: frame.over,
        pick: Math.min(frame.pick, 7),
        slide: frame.slide,
        field: anchors.field,
        wall: anchors.wall,
      },
      {
        cards: passageCards,
        lens: passageLens,
        cut: this.passage.cut ?? fullBox,
        box: this.passage.box ?? fullBox,
        ahead: this.passage.ahead,
        casts: this.passage.casts,
        made: this.passage.made,
      },
    );

    // Phase 4: Shortcut 9-card collapse
    const shortcutP = computeShortcutProgress(heights);
    if (stageOut && shortcutP > 0) {
      stageOut.cards = computeShortcutCards(stageOut.cards, stageOut.lens, vp, shortcutP);
      stageOut.cut = fullBox;
      stageOut.field = fullBox;
    }

    // Phase 5, 6, 7: Customization, Distortion, Agents (MCP)
    const customState = computeCustomizationProgress(heights);
    const customEdgeFade = smoothstep(0, 0.3, customState.comes);
    const distortP = computeDistortionProgress(heights);
    const agentsP = computeAgentsProgress(heights);
    const distortLook: DistortionLook = calmDistortionLook(evaluateDistortionLook(distortP), agentsP);
    const scrimAlpha =
      SCRIM_ALPHA *
      remap(distortP, DISTORT_CFG.dark) *
      (1 - remap(agentsP, DISTORT_CFG.lightens));

    if (stageOut && customState.comes > 0 && anchors.panel) {
      const panelRect = lerpPanelRect(
        anchors.panel,
        anchors.later ?? anchors.panel,
        customState.step,
        anchors.agents,
      );
      stageOut.cards = computeCustomizationCards(
        stageOut.cards,
        vp,
        panelRect,
        customState.comes,
        customState.step,
        anchors.agents,
      );
      Object.assign(
        stageOut,
        computeCustomizationClip(vp, panelRect, customState.comes, customState.step, anchors.agents),
      );
    }

    // Phase 8: Devices (3D iPhones + radial warp)
    if (heights >= H_DISTORT_START) this.phones.load();
    const devP = computeDevicesProgress(heights);
    const warp = evaluateDevicesWarp(devP);
    let devicesState: DevicesRenderState | null =
      devP >= DEVICES_CFG.warp.cut && expP < EXPORT_CFG.leave[1] && anchors.phone
        ? evaluateDevicesState(devP, vp, anchors.phone)
        : null;
    if (devicesState) {
      devicesState.phones[0].turn += exportPhoneLeaveTurn(expP);
    }
    if (!this.still) {
      this.phoneCursor.time += dt;
      const [tx, ty] =
        this.hover && pointer.active ? [(2 * pointer.x) / vp.width - 1, 1 - (2 * pointer.y) / vp.height] : [0, 0];
      const follow = 1 - Math.exp(-dt * DEVICES_CFG.alive.follow);
      this.phoneCursor.x += (clamp(tx, -1, 1) - this.phoneCursor.x) * follow;
      this.phoneCursor.y += (clamp(ty, -1, 1) - this.phoneCursor.y) * follow;
      if (devicesState) {
        const leaveAtten = 1 - clamp(expP / EXPORT_CFG.leave[1], 0, 1);
        const idle = evaluateDevicesIdle(devP, this.phoneCursor.time, this.phoneCursor);
        const center = devicesState.phones[0];
        center.y += idle.y * leaveAtten;
        center.turn += idle.turn * leaveAtten;
        center.tilt += idle.tilt * leaveAtten;
      }
    }

    // Phase 9: Export (rounded black frame + 22-card tilted ring + explosion)
    const exportScene = stageOut && anchors.stage ? computeExportScene(expP, anchors.stage, vp, curJelly) : null;
    if (stageOut && exportScene) {
      stageOut.cards = exportScene.cards;
      stageOut.cut = exportScene.cut;
      stageOut.field = exportScene.cut;
      stageOut.round = 0;
    }

    // Phase 11: Start CTA Reverse Vortex
    let startOverlay: { dy: number; seen: number } | null = null;
    const startRect = anchors.start;
    if (stageOut && startRect && startRect.top < 1.5 * vp.height && startRect.top + startRect.height > -0.5 * vp.height) {
      if (!this.startWorld) {
        this.startWorld = createHeroWorld({
          frame: vp,
          aspects: this.aspects,
          count: this.sheetCount,
          backward: true,
        });
        if (this.still) this.startWorld.warm(14);
      }
      const gap = vp.height - startRect.height;
      const rawSeen = clamp(1 - (startRect.top - gap) / vp.height, 0, 1);
      this.startSeenSmooth =
        this.startSeenSmooth === null
          ? rawSeen
          : this.startSeenSmooth + (rawSeen - this.startSeenSmooth) * (1 - Math.exp(-dt / START_SEEN_TAU));
      const dy = this.finger ? gap / 2 : startRect.top + startRect.height / 2 - vp.height / 2;
      const alpha = smoothstep(0.25, 1, this.startSeenSmooth);
      if (!this.still) {
        this.startElapsed += dt;
        this.startWorld.step(dt, { ...pointer, y: pointer.y - dy });
      }
      const cSize = 325 * frameScale(vp);
      const startLens = { zoom: 1, shift: [0, dy] as Vec2 };
      const vortexCards = this.startWorld.poses().map((sh) => {
        const base = sheetToCard(sh, cSize);
        return {
          ...base,
          lens: startLens,
          ...(alpha < 1 ? { shows: alpha } : {}),
        };
      });
      const sorted = topoDepthSort(
        vortexCards.map((c) => {
          const asp = this.aspects[c.picture];
          const corners = cardCorners(c, asp >= 1 ? 1 : asp, asp >= 1 ? 1 / asp : 1);
          return {
            key: c.key,
            corners,
            seen: corners.map(([x, y, z]): Vec2 => {
              const dz = Math.max(1, FOCAL - z);
              return [(FOCAL * x) / dz, (-FOCAL * y) / dz];
            }),
            depth: FOCAL - c.at[2],
          };
        }),
        [0, 0, FOCAL],
        this.startOrder,
      );
      this.startOrder = sorted.last;
      stageOut.cards = [...stageOut.cards, ...sorted.order.map((idx) => vortexCards[idx])];
      startOverlay = { dy, seen: this.startSeenSmooth };
    } else {
      this.startSeenSmooth = null;
    }

    // Pass 2: GPU Fluid Pointer Wake
    this.wake?.step(dt, pointer, vp);

    // Early-out if scene is completely scrolled offscreen and idle
    const visField = stageOut ? stageOut.field : this.passage.box;
    if (
      this.passage.progress >= 1 &&
      visField !== null &&
      visField.top + visField.height <= 0 &&
      !this.wake?.live &&
      !startOverlay
    ) {
      if (!this.offscreenCleared) {
        this.renderFrame([], null, customEdgeFade, distortLook, scrimAlpha, warp, devicesState, startOverlay, cardDt);
        this.offscreenCleared = true;
      }
      return;
    }
    this.offscreenCleared = false;

    if (this.still) {
      const stillKey = `${this.passage.progress}|${this.passage.box?.top}|${this.passage.box?.width}|${vp.width}|${vp.height}|${frame.over}|${frame.pick}|${anchors.field?.top}|${heights}`;
      if (stillKey === this.lastStillKey && !stageOut) return;
      this.lastStillKey = stillKey;
    }

    this.renderFrame(
      passageCards,
      stageOut,
      customEdgeFade,
      distortLook,
      scrimAlpha,
      warp,
      devicesState,
      startOverlay,
      cardDt,
    );

    if (!this.drawnOnce) {
      this.drawnOnce = true;
      this.canvas.classList.add('is-drawn');
    }
  }

  private renderFrame(
    passageCards: ReturnType<PassageEngine['step']>,
    stageOut: CategoriesStepOutput | null,
    customEdgeFade: number,
    distortLook: DistortionLook,
    scrimAlpha: number,
    warp: { k: number; z: number },
    devicesState: DevicesRenderState | null,
    startOverlay: { dy: number; seen: number } | null,
    cardDt: number,
  ) {
    const renderer = this.renderer!;
    const sceneRT = this.sceneRT!;
    const passage = this.passage!;
    const cards = this.cards!;
    const post = this.post!;
    const phones = this.phones!;
    const camera = this.camera!;

    const vp = passage.frame;
    const progress = passage.progress;
    const ring = ringMetrics(vp);
    const landT = easeInOutCubicRange(progress, HERO_TIMING.land);
    const fullBox: Rect = { left: 0, top: 0, width: vp.width, height: vp.height };
    const toGLBox = (r: Rect): Vec4 => [
      r.left * this.dpr,
      (vp.height - r.top - r.height) * this.dpr,
      (r.left + r.width) * this.dpr,
      (vp.height - r.top) * this.dpr,
    ];
    const clip = stageOut
      ? { box: toGLBox(stageOut.cut), frame: toGLBox(stageOut.field), round: (stageOut.round ?? 0) * this.dpr }
      : { box: toGLBox(passage.cut ?? fullBox), frame: toGLBox(passage.box ?? fullBox) };

    const activeLens = stageOut?.lens ?? passage.lensAt(progress);
    const lensFade = 1 - easeInOutCubicRange(progress, HERO_TIMING.lens);
    const appearEase = easeOutCubic(this.elapsed / HERO_APPEAR_DUR);
    const carouselEnter = easeInOutCubicRange(progress, [HERO_TIMING.freeze[1], HERO_TIMING.carousel[0] + 0.1]);
    const startAppear = startOverlay
      ? easeOutCubic((this.still ? HERO_APPEAR_DUR : this.startElapsed) / HERO_APPEAR_DUR) * startOverlay.seen
      : 0;

    const postParams: PostParams = {
      width: sceneRT.width,
      height: sceneRT.height,
      R: ring.R * this.dpr,
      a: ring.a * this.dpr,
      appear: startOverlay ? startAppear : appearEase * lensFade,
      prism: startOverlay ? startAppear : appearEase * (1 - (1 - PRISM_FACTORS.carousel) * carouselEnter) * (1 - landT),
      edges: startOverlay ? startOverlay.seen : (1 - (1 - PRISM_FACTORS.wall) * landT) * (1 - customEdgeFade),
      pixel: this.dpr,
      distort: distortLook,
      warp,
      dim: [SCRIM_RGB[0], SCRIM_RGB[1], SCRIM_RGB[2], scrimAlpha],
      ...(startOverlay ? { centre: [sceneRT.width / 2, (vp.height / 2 - startOverlay.dy) * this.dpr] as Vec2 } : {}),
    };

    const wakeTex = this.wake?.live ? this.wake.texture : null;
    const bypass = canBypassPost(postParams, wakeTex);

    let sourceTex = sceneRT.texture;
    if (devicesState && phones.ready) {
      sourceTex = phones.draw(sceneRT, vp, devicesState);
      if (bypass) {
        post.over(renderer, sourceTex, phones.box);
        return;
      }
    } else {
      cards.update(stageOut?.cards ?? passageCards, ring, { ...vp, ...activeLens }, clip, cardDt);
      if (bypass) {
        post.ground(renderer);
        renderer.render(cards.scene, camera);
        return;
      }
      renderer.setRenderTarget(sceneRT);
      renderer.clear();
      renderer.render(cards.scene, camera);
    }

    const nose: Vec2 = this.wake ? [this.wake.nose[0] * this.dpr, this.wake.nose[1] * this.dpr] : [0, 0];
    post.draw(renderer, sourceTex, postParams, wakeTex, nose);
  }

  private teardownResources() {
    this.worker?.terminate();
    this.worker = null;
    this.sceneRT?.dispose();
    this.sceneRT = null;
    this.cards?.dispose();
    this.cards = null;
    this.post?.dispose();
    this.post = null;
    this.phones?.dispose();
    this.phones = null;
    this.wake?.dispose();
    this.wake = null;
    for (const pic of this.pictures) pic.texture.dispose();
    this.pictures = [];
    this.backPromises.clear();
    if (this.renderer) {
      this.renderer.dispose();
      const gl = this.renderer.getContext();
      if (!gl.isContextLost()) {
        this.renderer.forceContextLoss();
      }
      this.renderer = null;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.initialized = false;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.teardownResources();
  }
}
