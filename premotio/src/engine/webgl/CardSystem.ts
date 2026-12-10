import * as THREE from 'three';
import type { CardPose, LensState, Vec3, Vec4, ViewportSize } from '../../types/story';
import {
  FOCAL,
  RING_MAG,
  clampCurvature,
  followPaper,
  type SmoothPaperValues,
} from './geometryMath';
import { CARD_FRAGMENT_SHADER, CARD_VERTEX_SHADER } from './shaders';

export const CARD_SUBDIVISIONS = 28;
export const CARD_CAMERA_NEAR = 10;
export const CARD_CAMERA_FAR = FOCAL * 40;

export interface LoadedPicture {
  texture: THREE.Texture;
  aspect: number;
}

export interface PackedTextureArray {
  texture: THREE.DataArrayTexture;
  layer: Map<number, number>;
}

const DUMMY_TEX = new THREE.DataTexture(new Uint8Array(4), 1, 1);
DUMMY_TEX.needsUpdate = true;

function cardDepthRange(
  card: CardPose,
  w: number,
  h: number,
  flutter: number,
  ring: { R: number; a: number },
): [number, number] {
  const halfDiag = Math.hypot(w, h) / 2;
  const reach = card.size * (halfDiag + Math.abs(flutter));
  let zMin = card.at[2] - reach;
  let zMax = card.at[2] + reach;
  if (card.tube) {
    const a = ring.a / RING_MAG;
    const z0 = FOCAL - FOCAL / RING_MAG - a;
    const span = a + Math.abs(card.tube.along) + card.tube.size * halfDiag;
    zMin = Math.min(zMin, z0 - span);
    zMax = Math.max(zMax, z0 + span);
  }
  const clampD = (d: number) => Math.min(CARD_CAMERA_FAR, Math.max(CARD_CAMERA_NEAR, d));
  const near = clampD(FOCAL - zMax);
  return [near, Math.max(near + 0.001, clampD(FOCAL - zMin))];
}

export async function packTextureArray(
  pictures: LoadedPicture[],
  yieldStep: () => Promise<void> = async () => {},
): Promise<PackedTextureArray | null> {
  const imgOf = (p: LoadedPicture) => p.texture.image as { width?: number; height?: number } | undefined;
  const first = imgOf(pictures[0]);
  if (!first?.width || !first.height || typeof document === 'undefined') return null;
  const width = first.width;
  const height = first.height;
  const matching = pictures.flatMap((p, idx) => {
    const im = imgOf(p);
    return im?.width === width && im.height === height ? [idx] : [];
  });
  if (!matching.length) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const stride = width * 4;
  const data = new Uint8Array(width * height * 4 * matching.length);
  for (let i = 0; i < matching.length; i++) {
    if (i > 0) await yieldStep();
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(pictures[matching[i]].texture.image as CanvasImageSource, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    for (let y = 0; y < height; y++) {
      data.set(pixels.subarray((height - 1 - y) * stride, (height - y) * stride), (i * height + y) * stride);
    }
  }

  const tex = new THREE.DataArrayTexture(data, width, height, matching.length);
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = pictures[0].texture.anisotropy;
  tex.needsUpdate = true;
  tex.onUpdate = () => {
    (tex.image as unknown as { data: Uint8Array | null }).data = null;
  };
  return {
    texture: tex,
    layer: new Map(matching.map((picIdx, layerIdx) => [picIdx, layerIdx])),
  };
}

const ATTR_STRIDES = {
  iAt: 3,
  iQ: 4,
  iShape: 4,
  iPaper: 4,
  iLens: 4,
  iTube: 4,
  iWay: 4,
  iLook: 4,
  iDrum: 4,
  iMore: 4,
  iLayer: 1,
} as const;

type AttrName = keyof typeof ATTR_STRIDES;

interface BatchSlot {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  materials: { layered: THREE.ShaderMaterial; own: THREE.ShaderMaterial };
  arrays: Record<AttrName, Float32Array>;
  room: number;
}

export interface CardSystemClip {
  box: Vec4;
  frame: Vec4;
  round?: number;
}

export interface CardSystem {
  readonly scene: THREE.Scene;
  update(
    cards: CardPose[],
    ring: { R: number; a: number },
    view: ViewportSize & LensState,
    clip: CardSystemClip,
    dt?: number,
  ): void;
  onLayers(picIndex: number): boolean;
  prepare(renderer: THREE.WebGLRenderer, camera: THREE.Camera, target: THREE.WebGLRenderTarget): Promise<void>;
  dispose(): void;
}

export function createCardSystem(
  pictures: LoadedPicture[],
  groundRGB: Vec3,
  packed: PackedTextureArray | null = null,
): CardSystem {
  const scene = new THREE.Scene();
  const basePlane = new THREE.PlaneGeometry(1, 1, CARD_SUBDIVISIONS, CARD_SUBDIVISIONS);
  const sharedUniforms = {
    ring: { value: new THREE.Vector3() },
    shade: { value: 0.3 },
    box: { value: new THREE.Vector4() },
    boxRound: { value: 0 },
    frame: { value: new THREE.Vector4() },
    ground: { value: new THREE.Vector3(groundRGB[0], groundRGB[1], groundRGB[2]) },
    slots: { value: 1 },
    layers: { value: packed?.texture ?? null },
  };

  const batches: BatchSlot[] = [];

  const createInstancedGeo = (capacity: number) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = basePlane.index;
    g.setAttribute('position', basePlane.getAttribute('position'));
    g.setAttribute('uv', basePlane.getAttribute('uv'));
    const arrays = {} as Record<AttrName, Float32Array>;
    for (const [name, stride] of Object.entries(ATTR_STRIDES) as Array<[AttrName, number]>) {
      const arr = new Float32Array(capacity * stride);
      arrays[name] = arr;
      const attr = new THREE.InstancedBufferAttribute(arr, stride);
      attr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, attr);
    }
    return { g, arrays };
  };

  const getBatch = (idx: number, needed: number): BatchSlot => {
    while (batches.length <= idx) {
      const { g, arrays } = createInstancedGeo(64);
      const makeMat = (layered: boolean) =>
        new THREE.ShaderMaterial({
          uniforms: { ...sharedUniforms, one: { value: DUMMY_TEX } },
          defines: layered ? { LAYERED: 1 } : {},
          vertexShader: CARD_VERTEX_SHADER,
          fragmentShader: CARD_FRAGMENT_SHADER,
          side: THREE.DoubleSide,
          transparent: true,
          forceSinglePass: true,
        });
      const materials = { layered: makeMat(true), own: makeMat(false) };
      const mesh = new THREE.Mesh(g, materials.layered);
      mesh.frustumCulled = false;
      scene.add(mesh);
      batches.push({ mesh, materials, arrays, room: 64 });
    }
    const slot = batches[idx];
    if (needed > slot.room) {
      const nextRoom = Math.max(needed, 2 * slot.room);
      slot.mesh.geometry.dispose();
      const { g, arrays } = createInstancedGeo(nextRoom);
      slot.mesh.geometry = g;
      slot.arrays = arrays;
      slot.room = nextRoom;
    }
    return slot;
  };

  let smoothPaper = new Map<number, SmoothPaperValues>();

  return {
    scene,
    update(cards, ring, view, clip, dt = 0) {
      const prevPaper = smoothPaper;
      smoothPaper = new Map();
      sharedUniforms.ring.value.set(ring.R / RING_MAG, ring.a / RING_MAG, FOCAL - FOCAL / RING_MAG);
      sharedUniforms.box.value.set(clip.box[0], clip.box[1], clip.box[2], clip.box[3]);
      sharedUniforms.boxRound.value = clip.round ?? 0;
      sharedUniforms.frame.value.set(clip.frame[0], clip.frame[1], clip.frame[2], clip.frame[3]);
      sharedUniforms.slots.value = Math.max(1, cards.length);

      const batchKey = (pic: number) => (packed?.layer.has(pic) ? -1 : pic);
      let batchIdx = -1;
      let runStart = 0;

      const writeInstance = (arrays: Record<AttrName, Float32Array>, instIdx: number, cardIdx: number) => {
        const c = cards[cardIdx];
        const put = (name: AttrName, ...vals: number[]) => arrays[name].set(vals, instIdx * ATTR_STRIDES[name]);
        put('iAt', c.at[0], c.at[1], c.at[2]);
        put('iQ', c.q[0], c.q[1], c.q[2], c.q[3]);

        const pic = pictures[c.picture] ?? pictures[0];
        const aspect = pic.aspect;
        const [bw, bh] = aspect >= 1 ? [1, 1 / aspect] : [aspect, 1];
        const [sw, sh] = c.shape ?? [bw, bh];
        const wider = sw / sh > bw / bh;
        put('iShape', sw, sh, wider ? 1 : (sw / sh) / (bw / bh), wider ? (bw / bh) / (sw / sh) : 1);

        const [clampedBend, clampedFlutter] = clampCurvature(c.bend, c.flutter, sw, sh);
        const smoothed = followPaper(
          prevPaper.get(c.key),
          { bend: clampedBend, flutter: clampedFlutter, axis: c.axis, phase: c.phase },
          dt,
        );
        smoothPaper.set(c.key, smoothed);
        put('iPaper', smoothed.bend, smoothed.axis, smoothed.flutter, smoothed.phase);

        const lens = c.lens ?? view;
        put('iLens', lens.zoom, (2 * lens.shift[0]) / view.width, (-2 * lens.shift[1]) / view.height, c.size);

        if (c.tube) {
          put('iTube', c.tube.toward, c.tube.along, c.tube.roll, c.tube.size);
          put('iWay', Math.cos(c.tube.heading), -Math.sin(c.tube.heading), c.tube.pushed[0], c.tube.pushed[1]);
        } else {
          put('iTube', 1, 0, 0, 0);
        }

        put('iLook', c.corner, c.clip > 1 ? 2 : c.clip > 0 ? 1 : 0, c.haze, c.shows ?? 1);

        if (c.drum && c.drum.weight > 0) {
          put('iDrum', c.drum.middle / c.size, c.drum.flat / c.size, c.drum.radius / c.size, c.drum.weight);
        } else {
          put('iDrum', 0, 0, 1, 0);
        }

        const [dNear, dFar] = cardDepthRange(c, sw, sh, smoothed.flutter, ring);
        put('iMore', c.drum && c.drum.weight > 0 ? c.drum.shade : 0, cardIdx, dNear, dFar);
        put('iLayer', packed?.layer.get(c.picture) ?? 0);
      };

      for (let i = 0; i <= cards.length; i++) {
        if (i < cards.length && i > runStart && batchKey(cards[i].picture) === batchKey(cards[runStart].picture)) {
          continue;
        }
        if (i > runStart) {
          batchIdx++;
          const count = i - runStart;
          const slot = getBatch(batchIdx, count);
          const firstPic = cards[runStart].picture;
          const isLayered = batchKey(firstPic) < 0;
          slot.mesh.material = isLayered ? slot.materials.layered : slot.materials.own;
          slot.materials.own.uniforms.one.value = isLayered ? DUMMY_TEX : (pictures[firstPic]?.texture ?? DUMMY_TEX);
          slot.mesh.renderOrder = batchIdx;
          slot.mesh.visible = true;
          slot.mesh.geometry.instanceCount = count;
          for (let j = 0; j < count; j++) {
            writeInstance(slot.arrays, j, runStart + j);
          }
          for (const name of Object.keys(ATTR_STRIDES) as AttrName[]) {
            const attr = slot.mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
            attr.clearUpdateRanges();
            attr.addUpdateRange(0, count * ATTR_STRIDES[name]);
            attr.needsUpdate = true;
          }
        }
        runStart = i;
      }
      for (let i = batchIdx + 1; i < batches.length; i++) {
        batches[i].mesh.visible = false;
      }
    },
    onLayers(picIndex: number) {
      return !!packed?.layer.has(picIndex);
    },
    async prepare(renderer, camera, target) {
      if (packed) renderer.initTexture(packed.texture);
      const slot = getBatch(0, 1);
      const [prevVis, prevMat, prevCount] = [
        slot.mesh.visible,
        slot.mesh.material,
        slot.mesh.geometry.instanceCount,
      ];
      const jobs: Array<Promise<unknown>> = [];
      for (const mat of [slot.materials.layered, slot.materials.own]) {
        slot.mesh.material = mat;
        slot.mesh.visible = true;
        slot.mesh.geometry.instanceCount = 0;
        const prevTarget = renderer.getRenderTarget();
        renderer.setRenderTarget(target);
        jobs.push(renderer.compileAsync(scene, camera));
        renderer.setRenderTarget(prevTarget);
      }
      slot.mesh.visible = prevVis;
      slot.mesh.material = prevMat;
      slot.mesh.geometry.instanceCount = prevCount;
      await Promise.all(jobs);
    },
    dispose() {
      basePlane.dispose();
      packed?.texture.dispose();
      for (const slot of batches) {
        slot.mesh.geometry.dispose();
        slot.materials.layered.dispose();
        slot.materials.own.dispose();
      }
    },
  };
}
