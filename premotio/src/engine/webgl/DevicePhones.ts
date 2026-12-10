import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'meshoptimizer/meshopt_decoder.module.js';
import type { ViewportSize } from '../../types/story';
import {
  NEUTRAL_TONE_GLSL,
  PHONE_EDITOR_FRAGMENT_SHADER,
  PHONE_LOOP_FRAGMENT_SHADER,
  PHONE_SCREEN_VERTEX_SHADER,
} from './shaders';
import { DEVICES_CFG, type DevicesRenderState } from './storyPhases';

const DEVICES_PATH = '/devices/';
const GLASS_OPACITY = 0.06;
const ENV_OVERRIDES: Record<string, number> = { Frame: 0, Glass: 0, Island: 0 };

function injectNeutralTone(mat: THREE.Material, applyTone: boolean) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${NEUTRAL_TONE_GLSL}\nvoid main() {`)
      .replace(
        '#include <colorspace_fragment>',
        `#include <colorspace_fragment>\n${applyTone ? 'gl_FragColor.rgb = neutralTone(gl_FragColor.rgb);\n' : ''}gl_FragColor = sRGBTransferOETF(gl_FragColor);`,
      );
  };
  mat.customProgramCacheKey = () => `phone-${applyTone}`;
}

function injectGlassCutout(mat: THREE.Material, glassMesh: THREE.Mesh, displayMesh: THREE.Mesh) {
  const dispToGlass = glassMesh.matrixWorld.clone().invert().multiply(displayMesh.matrixWorld);
  const dispBox = new THREE.Box3()
    .setFromBufferAttribute(displayMesh.geometry.attributes.position as THREE.BufferAttribute)
    .clone()
    .applyMatrix4(dispToGlass);
  const size = dispBox.getSize(new THREE.Vector3());
  const center = dispBox.getCenter(new THREE.Vector3());
  const [tallAxis, wideAxis, depthAxis] = [0, 1, 2].sort(
    (a, b) => size.getComponent(b) - size.getComponent(a),
  );
  const axisName = (i: number) => 'xyz'[i];
  const glassBox = new THREE.Box3().setFromBufferAttribute(
    glassMesh.geometry.attributes.position as THREE.BufferAttribute,
  );
  const frontSign = center.getComponent(depthAxis) > glassBox.getCenter(new THREE.Vector3()).getComponent(depthAxis) ? 1 : -1;
  const w = size.getComponent(wideAxis);
  const h = size.getComponent(tallAxis);
  const uniforms = {
    screenMid: { value: new THREE.Vector2(center.getComponent(wideAxis), center.getComponent(tallAxis)) },
    screenHalf: { value: new THREE.Vector2(w / 2 - 0.004 * w, h / 2 - 0.004 * w) },
    screenRound: { value: 0.14 * w },
    frontAt: { value: glassBox.getCenter(new THREE.Vector3()).getComponent(depthAxis) },
  };
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vFace;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvFace = vec3(position.${axisName(wideAxis)}, position.${axisName(tallAxis)}, position.${axisName(depthAxis)});`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vFace;
uniform vec2 screenMid;
uniform vec2 screenHalf;
uniform float screenRound;
uniform float frontAt;
float rounded(vec2 p, vec2 half_, float r) {
  vec2 q = abs(p) - (half_ - r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {`,
      )
      .replace(
        '#include <alphamap_fragment>',
        `#include <alphamap_fragment>
if (${frontSign.toFixed(1)} * (vFace.z - frontAt) > 0.0) {
  float open = rounded(vFace.xy - screenMid, screenHalf, screenRound);
  float w = fwidth(open);
  float clear = 1.0 - smoothstep(-w, w, open);
  diffuseColor.a = mix(1.0, diffuseColor.a, clear);
}`,
      );
  };
  mat.customProgramCacheKey = () => 'phone-glass';
}

function projectScreenUVs(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const clone = geo.clone();
  clone.computeBoundingBox();
  const { min, max } = clone.boundingBox!;
  const span = [max.x - min.x, max.y - min.y, max.z - min.z];
  const lo = [min.x, min.y, min.z];
  const [tallAxis, wideAxis] = [0, 1, 2].sort((a, b) => span[b] - span[a]);
  const pos = clone.attributes.position as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const pt = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    uvs[2 * i] = (pt[wideAxis] - lo[wideAxis]) / span[wideAxis];
    uvs[2 * i + 1] = 1 - (pt[tallAxis] - lo[tallAxis]) / span[tallAxis];
  }
  clone.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return clone;
}

function createEditorScreenMat(base: THREE.Texture, sheet: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      base: { value: base },
      sheet: { value: sheet },
      rise: { value: 0 },
    },
    vertexShader: PHONE_SCREEN_VERTEX_SHADER,
    fragmentShader: PHONE_EDITOR_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

function createLoopScreenMat(map: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map } },
    vertexShader: PHONE_SCREEN_VERTEX_SHADER,
    fragmentShader: PHONE_LOOP_FRAGMENT_SHADER,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

interface ScissorBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const tmpV = new THREE.Vector3();

function projectBoxes(
  boxes: THREE.Box3[],
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  pad: number,
): ScissorBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of boxes) {
    if (box.isEmpty()) continue;
    for (let i = 0; i < 8; i++) {
      tmpV.set(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z,
      );
      tmpV.applyMatrix4(camera.matrixWorldInverse);
      if (tmpV.z >= 0) return { x: 0, y: 0, width, height };
      tmpV.applyMatrix4(camera.projectionMatrix);
      const sx = ((tmpV.x + 1) / 2) * width;
      const sy = ((tmpV.y + 1) / 2) * height;
      if (sx < minX) minX = sx;
      if (sy < minY) minY = sy;
      if (sx > maxX) maxX = sx;
      if (sy > maxY) maxY = sy;
    }
  }
  if (minX > maxX) return { x: 0, y: 0, width: 0, height: 0 };
  const x0 = Math.max(0, Math.floor(minX - pad));
  const y0 = Math.max(0, Math.floor(minY - pad));
  const x1 = Math.min(width, Math.ceil(maxX + pad));
  const y1 = Math.min(height, Math.ceil(maxY + pad));
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

function unionScissor(a: ScissorBox, b: ScissorBox): ScissorBox {
  if (!a.width || !a.height) return b;
  if (!b.width || !b.height) return a;
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.width, b.x + b.width);
  const y1 = Math.max(a.y + a.height, b.y + b.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export interface DevicePhones {
  readonly ready: boolean;
  readonly box: ScissorBox | null;
  readonly steps: number;
  readonly begun: number;
  step(): Promise<void>;
  load(): void;
  reserve(size: { width: number; height: number }): void;
  draw(targetSize: { width: number; height: number }, vp: ViewportSize, state: DevicesRenderState): THREE.Texture;
  dispose(): void;
}

export function createDevicePhones(renderer: THREE.WebGLRenderer): DevicePhones {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera((DEVICES_CFG.fov * 180) / Math.PI, 1, 0.05, 40);
  const phonePivots: THREE.Object3D[] = [];
  let centerScreenMat: THREE.ShaderMaterial | null = null;
  const disposables: Array<{ dispose: () => void }> = [];
  const stateFlags = { asked: false, ready: false, gone: false };
  const samples = Math.min(4, renderer.capabilities.maxSamples);

  let msaaRT: THREE.WebGLRenderTarget | null = null;
  let pmrem: THREE.PMREMGenerator | null = null;
  let lastDrawKey = '';
  let lastBox: ScissorBox | null = null;
  const phoneBoxes: [THREE.Box3, THREE.Box3, THREE.Box3] = [new THREE.Box3(), new THREE.Box3(), new THREE.Box3()];
  let warmRT: THREE.WebGLRenderTarget | null = null;
  const screenTextures: THREE.Texture[] = [];

  const mountModels = ([gltf, editorTex, libraryTex, loopATex, loopBTex]: [
    GLTF,
    THREE.Texture,
    THREE.Texture,
    THREE.Texture,
    THREE.Texture,
  ]) => {
    const model = gltf.scene;
    const modelSize = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    model.scale.setScalar(DEVICES_CFG.phone / modelSize.y);
    model.updateMatrixWorld(true);

    const findByMat = (name: string): THREE.Mesh | null => {
      let found: THREE.Mesh | null = null;
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === name) {
          found = mesh;
        }
      });
      return found;
    };
    const glassMesh = findByMat('Glass');
    const displayMesh = findByMat('Display');
    const clonedMats = new Map<THREE.Material, THREE.Material>();

    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const orig = mesh.material;
      if (orig.name !== 'Display') {
        if (!clonedMats.has(orig)) {
          const mat = orig.clone();
          if (mat.name === 'Glass') mat.opacity = GLASS_OPACITY;
          if (mat.name in ENV_OVERRIDES) {
            Object.assign(mat, {
              envMap: scene.environment,
              envMapIntensity: ENV_OVERRIDES[mat.name],
            });
          }
          injectNeutralTone(mat, true);
          if (mat.name === 'Glass' && glassMesh && displayMesh) {
            injectGlassCutout(mat, glassMesh, displayMesh);
          }
          clonedMats.set(orig, mat);
          disposables.push(mat);
        }
        mesh.material = clonedMats.get(orig)!;
      }
    });

    centerScreenMat = createEditorScreenMat(editorTex, libraryTex);
    disposables.push(centerScreenMat);

    for (const sideTex of [null, loopATex, loopBTex]) {
      const inst = model.clone(true);
      inst.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === 'Display') {
          const uvGeo = projectScreenUVs(mesh.geometry);
          mesh.geometry = uvGeo;
          disposables.push(uvGeo);
          if (sideTex) {
            const mat = createLoopScreenMat(sideTex);
            mesh.material = mat;
            disposables.push(mat);
          } else {
            mesh.material = centerScreenMat!;
          }
        }
      });
      const pivot = new THREE.Object3D();
      pivot.add(inst);
      scene.add(pivot);
      phonePivots.push(pivot);
    }
  };

  const getWarmRT = () => {
    if (!warmRT) {
      warmRT = new THREE.WebGLRenderTarget(4, 4, { samples });
      disposables.push(warmRT);
    }
    camera.aspect = 1;
    camera.position.set(0, 0, 8.8);
    camera.updateProjectionMatrix();
    for (const p of phonePivots) p.position.set(0, 0, 0);
    return warmRT;
  };

  const preloadSteps: Array<() => Promise<unknown> | void> = [
    () => {
      pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      scene.environment = pmrem.fromScene(room, 0.04).texture;
      room.dispose();
    },
    () => {
      const imgLoader = new THREE.ImageBitmapLoader();
      const loadScreen = (name: string) =>
        imgLoader.loadAsync(`${DEVICES_PATH}${name}.webp`).then((bmp) => {
          const tex = new THREE.Texture(bmp);
          tex.flipY = false;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
          tex.needsUpdate = true;
          disposables.push(tex, { dispose: () => bmp.close() });
          screenTextures.push(tex);
          return tex;
        });

      const loadGlb = MeshoptDecoder.ready.then(() => {
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        return loader.loadAsync(`${DEVICES_PATH}iphone.glb`);
      });

      return Promise.all([
        loadGlb,
        loadScreen('screen-editor'),
        loadScreen('screen-library'),
        loadScreen('screen-loop-a'),
        loadScreen('screen-loop-b'),
      ]).then((res) => {
        if (!stateFlags.gone) mountModels(res);
      });
    },
    async () => {
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(getWarmRT());
      const p = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(prev);
      await p;
    },
    ...[0, 1, 2, 3].map((idx) => () => {
      if (screenTextures[idx]) renderer.initTexture(screenTextures[idx]);
    }),
    () => {
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(getWarmRT());
      renderer.render(scene, camera);
      renderer.setRenderTarget(prev);
    },
  ];

  const reserve = (size: { width: number; height: number }) => {
    if (msaaRT && msaaRT.width === size.width && msaaRT.height === size.height) return;
    msaaRT?.dispose();
    msaaRT = new THREE.WebGLRenderTarget(size.width, size.height, {
      samples,
      resolveDepthBuffer: false,
    });
    const r = renderer as THREE.WebGLRenderer & { initRenderTarget?: (rt: THREE.WebGLRenderTarget) => void };
    r.initRenderTarget?.(msaaRT);
    lastDrawKey = '';
    lastBox = null;
  };

  let stepIdx = 0;
  let chain: Promise<void> = Promise.resolve();

  const step = (): Promise<void> => {
    if (stepIdx < preloadSteps.length) {
      const fn = preloadSteps[stepIdx++];
      chain = chain.then(async () => {
        if (!stateFlags.gone) await fn();
      });
      if (stepIdx === preloadSteps.length) {
        chain = chain
          .then(() => {
            stateFlags.ready = !stateFlags.gone;
          })
          .catch((err) => {
            console.warn('The phones could not be loaded', err);
          });
      }
    }
    return chain;
  };

  return {
    get ready() {
      return stateFlags.ready;
    },
    get box() {
      return lastBox;
    },
    steps: preloadSteps.length,
    get begun() {
      return stepIdx;
    },
    step,
    load() {
      stateFlags.asked = true;
      while (stepIdx < preloadSteps.length) step();
    },
    reserve,
    draw(targetSize, vp, state) {
      reserve(targetSize);
      const key = JSON.stringify([targetSize.width, targetSize.height, vp.width, vp.height, state]);
      if (key === lastDrawKey) return msaaRT!.texture;
      lastDrawKey = key;

      camera.aspect = vp.width / vp.height;
      camera.position.set(0, 0, state.distance);
      camera.updateProjectionMatrix();
      for (let i = 0; i < state.phones.length; i++) {
        const pose = state.phones[i];
        const pivot = phonePivots[i];
        if (!pivot) continue;
        pivot.position.set(pose.x, pose.y, pose.z);
        pivot.rotation.set(pose.tilt, pose.turn, -pose.lean, 'YZX');
      }
      if (centerScreenMat) centerScreenMat.uniforms.rise.value = state.sheet;
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      for (let i = 0; i < phonePivots.length; i++) {
        phoneBoxes[i].setFromObject(phonePivots[i]);
      }
      const curBox = projectBoxes(phoneBoxes, camera, targetSize.width, targetSize.height, 4);
      const dirty = lastBox
        ? unionScissor(lastBox, curBox)
        : { x: 0, y: 0, width: targetSize.width, height: targetSize.height };
      lastBox = curBox;

      msaaRT!.scissor.set(dirty.x, dirty.y, dirty.width, dirty.height);
      msaaRT!.scissorTest = true;
      renderer.setRenderTarget(msaaRT);
      renderer.clear();
      renderer.render(scene, camera);
      return msaaRT!.texture;
    },
    dispose() {
      stateFlags.gone = true;
      msaaRT?.dispose();
      pmrem?.dispose();
      scene.environment?.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
