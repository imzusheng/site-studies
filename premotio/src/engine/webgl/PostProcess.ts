import * as THREE from 'three';
import type { DistortionLook, Vec2, Vec3, Vec4 } from '../../types/story';
import {
  BLIT_FRAGMENT_SHADER,
  FULLSCREEN_VERTEX_SHADER,
  MASK_VERTEX_SHADER,
  POST_FRAGMENT_SHADER,
  makeMaskFragmentShader,
} from './shaders';

const DUMMY_TEX = new THREE.DataTexture(new Uint8Array(4), 1, 1);
DUMMY_TEX.needsUpdate = true;

const MASK_STEP1 = 4; // up

function createOccupancyMask() {
  const makeMat = (step: number, ch: 'a' | 'r') =>
    new THREE.ShaderMaterial({
      uniforms: { from: { value: DUMMY_TEX as THREE.Texture }, texel: { value: new THREE.Vector2() } },
      vertexShader: MASK_VERTEX_SHADER,
      fragmentShader: makeMaskFragmentShader(step, ch),
      depthTest: false,
      depthWrite: false,
    });
  const mat1 = makeMat(MASK_STEP1, 'a');
  const mat2 = makeMat(32 / MASK_STEP1, 'r');
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat1);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let rt1: THREE.WebGLRenderTarget | null = null;
  let rt2: THREE.WebGLRenderTarget | null = null;
  const ensureRT = (rt: THREE.WebGLRenderTarget | null, w: number, h: number) =>
    rt && rt.width === w && rt.height === h ? rt : (rt?.dispose(), new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }));

  return {
    of(renderer: THREE.WebGLRenderer, source: THREE.Texture, width: number, height: number) {
      rt1 = ensureRT(rt1, Math.ceil(width / MASK_STEP1), Math.ceil(height / MASK_STEP1));
      rt2 = ensureRT(rt2, Math.ceil(rt1.width / (32 / MASK_STEP1)), Math.ceil(rt1.height / (32 / MASK_STEP1)));
      quad.material = mat1;
      mat1.uniforms.from.value = source;
      mat1.uniforms.texel.value.set(1 / width, 1 / height);
      renderer.setRenderTarget(rt1);
      renderer.render(scene, camera);
      quad.material = mat2;
      mat2.uniforms.from.value = rt1.texture;
      mat2.uniforms.texel.value.set(1 / rt1.width, 1 / rt1.height);
      renderer.setRenderTarget(rt2);
      renderer.render(scene, camera);
      return rt2;
    },
    dispose() {
      rt1?.dispose();
      rt2?.dispose();
      quad.geometry.dispose();
      mat1.dispose();
      mat2.dispose();
    },
  };
}

export interface PostParams {
  width: number;
  height: number;
  R: number;
  a: number;
  appear: number;
  prism: number;
  edges: number;
  pixel: number;
  centre?: Vec2;
  distort?: DistortionLook;
  warp?: { k: number; z: number };
  dim?: Vec4;
}

export function canBypassPost(params: PostParams, wakeTex: THREE.Texture | null): boolean {
  return (
    !wakeTex &&
    params.appear <= 0 &&
    params.prism <= 0 &&
    params.edges <= 0 &&
    (params.warp?.k ?? 0) <= 0 &&
    (params.warp?.z ?? 1) === 1 &&
    (params.dim?.[3] ?? 0) <= 0 &&
    Object.values(params.distort ?? {}).every(([strength, , rays]) => strength <= 0 && rays <= 0)
  );
}

export interface PostProcess {
  ground(renderer: THREE.WebGLRenderer): void;
  over(
    renderer: THREE.WebGLRenderer,
    tex: THREE.Texture,
    scissor: { x: number; y: number; width: number; height: number } | null,
  ): void;
  draw(
    renderer: THREE.WebGLRenderer,
    source: THREE.Texture,
    params: PostParams,
    wakeTex: THREE.Texture | null,
    nose: Vec2,
  ): void;
  dispose(): void;
}

export function createPostProcess(paperRGB: Vec3 = [245 / 255, 245 / 255, 247 / 255]): PostProcess {
  const uniforms = {
    sheets: { value: DUMMY_TEX as THREE.Texture },
    mask: { value: DUMMY_TEX as THREE.Texture },
    cell: { value: new THREE.Vector2(1, 1) },
    wake: { value: DUMMY_TEX as THREE.Texture },
    stirred: { value: 0 },
    nose: { value: new THREE.Vector2() },
    size: { value: new THREE.Vector2(1, 1) },
    centre: { value: new THREE.Vector2() },
    ring: { value: new THREE.Vector2(150, 55) },
    appear: { value: 0 },
    prism: { value: 0 },
    edges: { value: 1 },
    dFlare: { value: new THREE.Vector3() },
    dPrism: { value: new THREE.Vector3() },
    dBend: { value: new THREE.Vector3() },
    dTunnel: { value: new THREE.Vector3() },
    warp: { value: new THREE.Vector2(0, 1) },
    paper: { value: new THREE.Vector3(paperRGB[0], paperRGB[1], paperRGB[2]) },
    dim: { value: new THREE.Vector4(0, 0, 0, 0) },
    halfRays: { value: DUMMY_TEX as THREE.Texture },
    halfOn: { value: 0 },
    pixel: { value: 1 },
  };

  const makePostMat = (defines: Record<string, number>) =>
    new THREE.ShaderMaterial({
      uniforms,
      defines,
      vertexShader: FULLSCREEN_VERTEX_SHADER,
      fragmentShader: POST_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
    });

  const fullMat = makePostMat({});
  const halfMat = makePostMat({ HALF: 1 });
  const blitMat = new THREE.ShaderMaterial({
    uniforms: { seen: { value: DUMMY_TEX as THREE.Texture } },
    vertexShader: FULLSCREEN_VERTEX_SHADER,
    fragmentShader: BLIT_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

  let halfRT: THREE.WebGLRenderTarget | null = null;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fullMat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mask = createOccupancyMask();
  const paper = uniforms.paper.value;
  const groundColor = new THREE.Color().setRGB(paper.x, paper.y, paper.z, THREE.SRGBColorSpace);
  const prevColor = new THREE.Color();

  const clearGround = (renderer: THREE.WebGLRenderer) => {
    renderer.setRenderTarget(null);
    renderer.getClearColor(prevColor);
    const prevAlpha = renderer.getClearAlpha();
    renderer.setClearColor(groundColor, 1);
    renderer.clear();
    renderer.setClearColor(prevColor, prevAlpha);
  };

  return {
    ground: clearGround,
    over(renderer, tex, scissor) {
      clearGround(renderer);
      blitMat.uniforms.seen.value = tex;
      quad.material = blitMat;
      const dpr = renderer.getPixelRatio();
      if (scissor) {
        renderer.setScissor(scissor.x / dpr, scissor.y / dpr, scissor.width / dpr, scissor.height / dpr);
        renderer.setScissorTest(true);
      }
      renderer.render(scene, camera);
      renderer.setScissorTest(false);
      quad.material = fullMat;
    },
    draw(renderer, source, params, wakeTex, nose) {
      const mRT = mask.of(renderer, source, params.width, params.height);
      uniforms.mask.value = mRT.texture;
      uniforms.cell.value.set(1 / (mRT.width * 32), 1 / (mRT.height * 32));
      uniforms.sheets.value = source;
      uniforms.wake.value = wakeTex ?? DUMMY_TEX;
      uniforms.stirred.value = wakeTex ? 1 : 0;
      uniforms.nose.value.set(nose[0], nose[1]);
      uniforms.size.value.set(params.width, params.height);
      const centre = params.centre ?? [params.width / 2, params.height / 2];
      uniforms.centre.value.set(centre[0], centre[1]);
      uniforms.ring.value.set(params.R, params.a);
      uniforms.pixel.value = params.pixel;
      uniforms.appear.value = params.appear;
      uniforms.prism.value = params.prism;
      uniforms.edges.value = params.edges;

      const d = params.distort;
      const flare = d?.flare ?? [0, 0, 0];
      const prism = d?.prism ?? [0, 0, 0];
      const bend = d?.bend ?? [0, 0, 0];
      const tunnel = d?.tunnel ?? [0, 0, 0];
      uniforms.dFlare.value.set(flare[0], flare[1], flare[2]);
      uniforms.dPrism.value.set(prism[0], prism[1], prism[2]);
      uniforms.dBend.value.set(bend[0], bend[1], bend[2]);
      uniforms.dTunnel.value.set(tunnel[0], tunnel[1], tunnel[2]);
      uniforms.warp.value.set(params.warp?.k ?? 0, params.warp?.z ?? 1);
      const dim = params.dim ?? [0, 0, 0, 0];
      uniforms.dim.value.set(dim[0], dim[1], dim[2], dim[3]);

      const useHalf =
        params.prism > 0 ||
        params.edges > 0 ||
        (params.warp?.k ?? 0) > 0 ||
        !!wakeTex ||
        Object.values(d ?? {}).some(([strength, , rays]) => strength > 0 && rays > 0);
      uniforms.halfOn.value = useHalf ? 1 : 0;

      if (useHalf) {
        const hw = Math.ceil(params.width / 2);
        const hh = Math.ceil(params.height / 2);
        if (!halfRT || halfRT.width !== hw || halfRT.height !== hh) {
          halfRT?.dispose();
          halfRT = new THREE.WebGLRenderTarget(hw, hh, {
            type: THREE.HalfFloatType,
            depthBuffer: false,
          });
        }
        quad.material = halfMat;
        renderer.setRenderTarget(halfRT);
        renderer.render(scene, camera);
        uniforms.halfRays.value = halfRT.texture;
      }

      quad.material = fullMat;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    },
    dispose() {
      mask.dispose();
      halfRT?.dispose();
      quad.geometry.dispose();
      fullMat.dispose();
      halfMat.dispose();
      blitMat.dispose();
    },
  };
}
