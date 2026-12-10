import * as THREE from 'three';
import type { PointerState, Vec2, ViewportSize } from '../../types/story';
import {
  FULLSCREEN_VERTEX_SHADER,
  WAKE_DECAY_TAU,
  WAKE_FRAGMENT_SHADER,
  WAKE_MAX_SPEED,
} from './shaders';

const WAKE_MAX_SIDE = 160; // mp
const WAKE_MIN_SPEED = 12; // gp
const WAKE_TAIL_TIME = WAKE_DECAY_TAU * 7; // vp
const WAKE_RADIUS_FRAC = 0.05; // Am
const WAKE_TAKE_RATE = 22; // jm

const DUMMY_TEX = new THREE.DataTexture(new Uint8Array(4), 1, 1);
DUMMY_TEX.needsUpdate = true;

function wakeDims(vp: ViewportSize): ViewportSize {
  const m = Math.max(1, Math.max(vp.width, vp.height));
  return {
    width: Math.max(1, Math.round((vp.width / m) * WAKE_MAX_SIDE)),
    height: Math.max(1, Math.round((vp.height / m) * WAKE_MAX_SIDE)),
  };
}

function createPointerFeeder() {
  let lastPt: Vec2 | null = null;
  let idleTime = Infinity;
  return {
    feed(dt: number, ptr: PointerState, vp: ViewportSize) {
      idleTime += dt;
      if (!ptr.active) {
        lastPt = null;
        return { from: [0, 0] as Vec2, to: [0, 0] as Vec2, force: [0, 0] as Vec2, live: idleTime < WAKE_TAIL_TIME };
      }
      const cur: Vec2 = [ptr.x, vp.height - ptr.y];
      const from = lastPt ?? cur;
      lastPt = cur;
      const spd = Math.hypot(ptr.vx, ptr.vy);
      if (spd < WAKE_MIN_SPEED) {
        return { from, to: cur, force: [0, 0] as Vec2, live: idleTime < WAKE_TAIL_TIME };
      }
      idleTime = 0;
      const cap = Math.min(1, WAKE_MAX_SPEED / spd);
      return { from, to: cur, force: [ptr.vx * cap, -ptr.vy * cap] as Vec2, live: true };
    },
  };
}

export interface FluidWake {
  readonly live: boolean;
  readonly nose: Vec2;
  readonly texture: THREE.Texture | null;
  step(dt: number, ptr: PointerState, vp: ViewportSize): void;
  dispose(): void;
}

export function createFluidWake(renderer: THREE.WebGLRenderer): FluidWake | null {
  const hasFloat =
    renderer.extensions.has('EXT_color_buffer_float') ||
    renderer.extensions.has('EXT_color_buffer_half_float');
  if (!hasFloat) return null;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      field: { value: DUMMY_TEX },
      texel: { value: new THREE.Vector2() },
      frame: { value: new THREE.Vector2() },
      dt: { value: 0 },
      from: { value: new THREE.Vector2() },
      to: { value: new THREE.Vector2() },
      force: { value: new THREE.Vector2() },
      radius: { value: 40 },
      take: { value: 0 },
    },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: WAKE_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const feeder = createPointerFeeder();

  let targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null;
  let isLive = false;
  let nosePt: Vec2 = [0, 0];

  const makeRT = (w: number, h: number) =>
    new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });

  return {
    get live() {
      return isLive;
    },
    get nose() {
      return nosePt;
    },
    get texture() {
      return targets ? targets[0].texture : null;
    },
    step(dt, ptr, vp) {
      const dims = wakeDims(vp);
      if (!targets || targets[0].width !== dims.width || targets[0].height !== dims.height) {
        targets?.forEach((rt) => rt.dispose());
        targets = [makeRT(dims.width, dims.height), makeRT(dims.width, dims.height)];
        for (const rt of targets) {
          renderer.setRenderTarget(rt);
          renderer.clear();
        }
      }
      const fed = feeder.feed(dt, ptr, vp);
      isLive = fed.live;
      if (ptr.active) nosePt = fed.to;
      if (!isLive) return;

      const u = mat.uniforms;
      u.field.value = targets[0].texture;
      u.texel.value.set(1 / dims.width, 1 / dims.height);
      u.frame.value.set(vp.width, vp.height);
      u.dt.value = dt;
      u.from.value.set(fed.from[0], fed.from[1]);
      u.to.value.set(fed.to[0], fed.to[1]);
      u.force.value.set(fed.force[0], fed.force[1]);
      u.radius.value = WAKE_RADIUS_FRAC * Math.min(vp.width, vp.height);
      u.take.value = 1 - Math.exp(-dt * WAKE_TAKE_RATE);
      renderer.setRenderTarget(targets[1]);
      renderer.render(scene, camera);
      targets = [targets[1], targets[0]];
    },
    dispose() {
      targets?.forEach((rt) => rt.dispose());
      quad.geometry.dispose();
      mat.dispose();
    },
  };
}
