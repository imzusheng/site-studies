import { POST_OPTICS, TORUS_ANGLE } from './geometryMath';

export const WAKE_DECAY_TAU = 0.35; // _p
export const WAKE_MAX_SPEED = 1700; // hp
export const POST_FULL_TAPS = 16; // Cp
export const POST_HALF_RANGE: [number, number] = [4, 8]; // wp
export const POST_WARP_RAY_GAIN = 0.3; // Tp

// ============================================================================
// Pass 1: Instanced Flexible Paper Card Shaders (ym & bm)
// ============================================================================

export const CARD_VERTEX_SHADER = /* glsl */ `
uniform vec3 ring;
attribute vec3 iAt;
attribute vec4 iQ;
attribute vec4 iShape;
attribute vec4 iPaper;
attribute vec4 iLens;
attribute vec4 iTube;
attribute vec4 iWay;
attribute vec4 iLook;
attribute vec4 iDrum;
attribute vec4 iMore;
attribute float iLayer;
uniform float slots;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vLit;
flat varying vec4 vCut;
flat varying vec4 vLook;

vec3 turned(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

vec3 laneAt(float a, vec4 drum) {
  float over = abs(a) - drum.y;
  if (over <= 0.0) return vec3(a, 0.0, 0.0);
  float turn = min(over / drum.z, 1.5707963);
  return vec3(sign(a) * (drum.y + drum.z * sin(turn)), -drum.z * (1.0 - cos(turn)), sign(a) * turn);
}

void main() {
  vUv = uv;
  vCut = vec4(iShape.zw, iLook.x, iShape.x / iShape.y);
  vLook = vec4(iLook.yzw, iLayer);
  vec2 dims = iShape.xy;
  float bend = iPaper.x;
  float axis = iPaper.y;
  float flutter = iPaper.z;
  float size = iLens.w;
  vec4 drum = iDrum;
  vec2 drawn = position.xy * dims;
  float c = cos(axis);
  float s = sin(axis);
  float across = drawn.x * c + drawn.y * s;
  float length = -drawn.x * s + drawn.y * c;
  float bent = across;
  float z = 0.0;
  float tilt = 0.0;
  if (abs(bend) > 1e-4) {
    float r = dims.x / bend;
    tilt = across / r;
    bent = r * sin(tilt);
    z = r * (1.0 - cos(tilt));
  }
  float k = 3.14159265 / max(dims.x, dims.y);
  float wave = length * k + iPaper.w;
  z += flutter * sin(wave);
  vec3 lie = normalize(vec3(-sin(tilt), -flutter * k * cos(wave), cos(tilt)));
  vec3 local = vec3(bent * c - length * s, bent * s + length * c, z);
  float darker = 0.0;
  if (drum.w > 0.0) {
    vec3 m = laneAt(drum.x, drum);
    vec3 p = laneAt(drum.x + drawn.y, drum);
    float up = p.x - m.x;
    float back = p.y - m.y;
    vec3 rolled = vec3(drawn.x, up * cos(m.z) - back * sin(m.z), up * sin(m.z) + back * cos(m.z));
    local = mix(local, rolled, drum.w);
    darker = drum.w * iMore.x * min(1.0, 1.0 - cos(p.z));
  }
  vec3 world = iAt + turned(iQ, local * size);
  vec3 normal = normalize(turned(iQ, vec3(lie.x * c - lie.y * s, lie.x * s + lie.y * c, lie.z)));
  float shown = 1.0;
  if (iTube.w > 0.0) {
    float toward = iTube.x;
    vec2 heading = iWay.xy;
    float rc = cos(iTube.z);
    float rs = sin(iTube.z);
    vec2 d = vec2(drawn.x * rc - drawn.y * rs, drawn.x * rs + drawn.y * rc) * iTube.w;
    vec2 side = vec2(-heading.y, heading.x);
    float at = iTube.y + dot(d, heading);
    float top = ring.y * 1.5707963;
    float off = ring.y * ${(Math.PI - TORUS_ANGLE).toFixed(6)};
    float rho = ring.x - ring.y;
    float h = at;
    vec2 goes = vec2(0.0, 1.0);
    if (at >= 0.0) {
      float t = 3.14159265 - min(at, off) / ring.y;
      float past = max(0.0, at - off);
      goes = vec2(sin(t), -cos(t));
      rho = ring.x + ring.y * cos(t) + past * goes.x;
      h = ring.y * sin(t) + past * goes.y;
    }
    vec3 tube = vec3(heading * rho + side * dot(d, side) + iWay.zw, ring.z - ring.y + h);
    world = mix(tube, world, toward);
    normal = normalize(mix(vec3(heading * -goes.y, goes.x), normal, toward));
    shown = mix(smoothstep(0.0, 0.42 * top, at), 1.0, toward);
  }
  vNormal = mat3(viewMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  float far = clamp((gl_Position.w - iMore.z) / (iMore.w - iMore.z), 0.0, 1.0);
  vLit = vec3(shown, darker, (slots - 1.0 - iMore.y + 0.999 * far) / slots);
  gl_Position.xy = gl_Position.xy * iLens.x + iLens.yz * gl_Position.w;
}
`;

export const CARD_FRAGMENT_SHADER = /* glsl */ `
precision highp sampler2DArray;
#ifdef LAYERED
uniform sampler2DArray layers;
#else
uniform sampler2D one;
#endif
uniform float shade;
uniform vec4 box;
uniform float boxRound;
uniform vec4 frame;
uniform vec3 ground;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vLit;
flat varying vec4 vCut;
flat varying vec4 vLook;

void main() {
  if (vLit.x < 0.003) discard;
  float corner = vCut.z;
  float clip = vLook.x;
  vec2 uv = vUv;
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) {
    uv.x = 1.0 - uv.x;
    n = -n;
  }
  vec2 at = 0.5 + (uv - 0.5) * vCut.xy;
#ifdef LAYERED
  vec4 col = texture(layers, vec3(at, vLook.w));
#else
  vec4 col = texture2D(one, at);
#endif
  vec2 px = max(fwidth(vUv), vec2(1e-6));
  vec2 halfSize = 0.5 / px;
  float r = 0.5 * corner * (1.0 / px.x + vCut.w / px.y);
  vec2 q = abs(vUv - 0.5) / px - (halfSize - r);
  float inside = r - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0);
  col.rgb *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 1.4, inside));
  float lit = dot(n, normalize(vec3(-0.35, 0.5, 0.8)));
  float dim = 1.0 - shade * (1.0 - smoothstep(-0.1, 0.8, lit));
  float keep = 1.0;
  if (clip > 0.0) {
    vec4 b = clip > 1.0 ? frame : box;
    vec2 f = gl_FragCoord.xy;
    float br = clip > 1.0 ? 0.0 : boxRound;
    if (br > 0.0) {
      vec2 o = abs(f - 0.5 * (b.xy + b.zw)) - (0.5 * (b.zw - b.xy) - br);
      keep = clamp(br - length(max(o, 0.0)) - min(max(o.x, o.y), 0.0) + 0.5, 0.0, 1.0);
    } else
      keep = clamp(f.x - b.x + 0.5, 0.0, 1.0) * clamp(b.z - f.x + 0.5, 0.0, 1.0) *
        clamp(f.y - b.y + 0.5, 0.0, 1.0) * clamp(b.w - f.y + 0.5, 0.0, 1.0);
  }
  float a = vLit.x * clamp(inside, 0.0, 1.0) * keep * vLook.z;
  if (a < 0.004) discard;
  gl_FragDepthEXT = vLit.z;
  gl_FragColor = vec4(mix(col.rgb * dim * (1.0 - vLit.y), ground, vLook.y), a);
}
`;

// ============================================================================
// Pass 2: GPU Fluid Pointer Wake Shaders (Om & km)
// ============================================================================

export const FULLSCREEN_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const WAKE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform sampler2D field;
uniform vec2 texel;
uniform vec2 frame;
uniform float dt;
uniform vec2 from;
uniform vec2 to;
uniform vec2 force;
uniform float radius;
uniform float take;
varying vec2 vUv;

vec2 at(vec2 uv) {
  return texture2D(field, uv).xy;
}

void main() {
  vec2 uv = vUv - at(vUv) * dt / frame;
  vec2 e = vec2(texel.x, 0.0);
  vec2 n = vec2(0.0, texel.y);
  vec2 c = at(uv);
  vec2 E = at(uv + e);
  vec2 W = at(uv - e);
  vec2 N = at(uv + n);
  vec2 S = at(uv - n);
  vec2 NE = at(uv + e + n);
  vec2 NW = at(uv - e + n);
  vec2 SE = at(uv + e - n);
  vec2 SW = at(uv - e - n);
  vec2 gathers = vec2(
    E.x - 2.0 * c.x + W.x + 0.25 * (NE.y - NW.y - SE.y + SW.y),
    N.y - 2.0 * c.y + S.y + 0.25 * (NE.x - NW.x - SE.x + SW.x)
  );
  c = (c + 0.2 * gathers) * exp(-dt / ${WAKE_DECAY_TAU.toFixed(3)});

  vec2 p = vUv * frame;
  vec2 stroke = to - from;
  float along = clamp(dot(p - from, stroke) / max(dot(stroke, stroke), 1e-6), 0.0, 1.0);
  float d = length(p - from - stroke * along);
  c += (force - c) * take * exp(-d * d / (radius * radius)) * step(1e-3, dot(force, force));

  gl_FragColor = vec4(c, (E.y - W.y) - (N.x - S.x), 1.0);
}
`;

// ============================================================================
// Pass 3: 32x32 Occupancy Mask & Optical Post-Process Shaders (dp, fp, Dp, kp)
// ============================================================================

export const MASK_VERTEX_SHADER = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export function makeMaskFragmentShader(step: number, channel: 'a' | 'r'): string {
  return /* glsl */ `
precision highp float;
uniform sampler2D from;
uniform vec2 texel;
void main() {
  vec2 base = floor(gl_FragCoord.xy) * ${step}.0;
  float any = 0.0;
  for (int j = 0; j < ${step / 2}; j++) {
    for (int i = 0; i < ${step / 2}; i++) {
      any = max(any, texture2D(from, (base + vec2(float(i), float(j)) * 2.0 + 1.0) * texel).${channel});
    }
  }
  gl_FragColor = vec4(any > 0.0 ? 1.0 : 0.0);
}
`;
}

export const POST_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform sampler2D sheets;
uniform sampler2D mask;
uniform vec2 cell;
uniform sampler2D wake;
uniform float stirred;
uniform vec2 nose;
uniform vec2 size;
uniform vec2 centre;
uniform vec2 ring;
uniform float appear;
uniform float prism;
uniform float edges;
uniform vec3 dFlare;
uniform vec3 dPrism;
uniform vec3 dBend;
uniform vec3 dTunnel;
uniform vec2 warp;
uniform vec3 paper;
uniform sampler2D halfRays;
uniform float halfOn;
uniform vec4 dim;
uniform float pixel;
varying vec2 vUv;

vec4 tap(vec2 p) {
  vec2 uv = p / size;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
  return texture2D(sheets, uv);
}

vec3 spectrum(float t) {
  vec3 c = clamp(abs(mod(t * 4.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return mix(vec3(1.0), c, 0.85);
}

float ease(float x) {
  x = clamp(x, 0.0, 1.0);
  return x * x * (3.0 - 2.0 * x);
}

bool bare(vec2 p, vec2 dir, float reach) {
  float span = reach + 4.0;
  float steps = max(1.0, ceil(span / 32.0));
  if (steps + 1.0 > 9.0) return false;
  for (int k = 0; k < 9; k++) {
    if (float(k) > steps) break;
    if (texture2D(mask, (p + dir * span * (float(k) / steps - 0.5)) * cell).r > 0.0) return false;
  }
  return true;
}

vec4 rays(vec2 p, vec2 dir, float reach, out vec3 cover) {
  vec3 colour = vec3(0.0);
  cover = vec3(0.0);
  if (reach < 0.75 * pixel) {
    vec4 c = tap(p);
    cover = vec3(c.a);
    return c;
  }
  if (bare(p, dir, reach)) return vec4(0.0);
  vec3 weights = vec3(0.0);
#ifdef HALF
  uvec2 h = uvec2(gl_FragCoord.xy) * uvec2(1597334677u, 3812015801u);
  float grain = float((h.x ^ h.y) * 1597334677u) / 4294967296.0;
  const int most = 32;
  float apart = 1.5;
#else
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  const int most = ${POST_FULL_TAPS};
  float apart = 3.0;
#endif
  float taps = clamp(ceil(reach / (apart * pixel)), 4.0, float(most));
  for (int i = 0; i < most; i++) {
    if (float(i) >= taps) break;
    float t = (float(i) + grain) / taps;
    vec4 c = tap(p + dir * reach * (t - 0.5));
    vec3 k = spectrum(t);
    colour += c.rgb * k;
    cover += c.a * k;
    weights += k;
  }
  cover /= weights;
  return vec4(colour / weights, 1.0);
}

void main() {
  vec2 q = vUv;
  float aspect = size.x / size.y;
  float rayed = 0.0;
  float warped = 0.0;
  if (warp.x > 0.0 || warp.y != 1.0) {
    vec2 b = (q - 0.5) * vec2(aspect, 1.0);
    float r = length(b);
    float kr = warp.x * r;
    float len = r / sqrt(1.0 + kr * kr) / warp.y;
    rayed = kr * kr / (1.0 + kr * kr);
    warped = len;
    q = 0.5 + (r > 0.0 ? b / r * len : vec2(0.0)) / vec2(aspect, 1.0);
  }
  vec2 m = q - 0.5;
  float corner = (aspect * aspect + 1.0) / 4.0;
  float lane = 0.0;
  if (dFlare.x > 0.0) {
    lane = ease((abs(2.0 * q.x - 1.0) - (1.0 - dFlare.y)) / max(dFlare.y, 1e-4));
    q.y = 0.5 + (q.y - 0.5) / (1.0 + dFlare.x * lane);
  }
  if (dBend.x > 0.0) {
    vec2 b = q - 0.5;
    vec2 s = vec2(b.x * aspect, b.y);
    q = 0.5 + b * (1.0 + dBend.x * dot(s, s)) / (1.0 + dBend.x * corner);
  }
  if (dTunnel.x > 0.0) {
    vec2 b = q - 0.5;
    vec2 s = vec2(b.x * aspect, b.y);
    float inner = min(aspect, 1.0) * min(aspect, 1.0) / 4.0;
    float back = 1.0 + dTunnel.x * corner;
    q = 0.5 + b * (back / sqrt(1.0 + (back * back - 1.0) / inner * dot(s, s)));
  }
  float rim = max(abs(2.0 * m.x), abs(2.0 * m.y));
  float outward = size.x * (
    dPrism.z * ease((rim - (1.0 - dPrism.y)) / max(dPrism.y, 1e-4)) +
    dBend.z * ease((rim - (1.0 - dBend.y)) / max(dBend.y, 1e-4)) +
    dTunnel.z * ease((rim - (1.0 - dTunnel.y)) / max(dTunnel.y, 1e-4))
  );
  float across = size.x * dFlare.z * lane;
  outward += size.y * ${POST_WARP_RAY_GAIN.toFixed(3)} * rayed * warped;

  vec2 p = q * size;
  vec2 c = p - centre;
  float dist = length(c);
  vec2 dir = dist > 0.0 ? c / dist : vec2(0.0);
  float shorter = min(size.x, size.y);

  float far0 = dist / shorter;
  float pull = ${POST_OPTICS.lens.toFixed(3)} * appear * exp(-far0 * far0 / ${(2 * POST_OPTICS.spread ** 2).toFixed(4)});
  vec2 flow = vec2(0.0);
  float curl = 0.0;
  if (stirred > 0.5) {
    vec4 w = texture2D(wake, vUv);
    flow = w.xy;
    curl = w.z;
  }
  float speed = length(flow);
  vec2 seenAt = c * (1.0 - pull) - flow * ${POST_OPTICS.wakeShift.toFixed(4)} * pixel;
  float d = length(seenAt);

  float x = (d - ring.x) / ring.y;
  float near = prism * exp(-pow((x + 1.0) / 0.6, 2.0));
  vec2 e = abs(2.0 * vUv - 1.0);
  float far = edges * ease((max(e.x, e.y) - ${(1 - POST_OPTICS.edge).toFixed(3)}) / ${POST_OPTICS.edge.toFixed(3)});
  float reach =
    ring.y * near * ${(POST_OPTICS.nearSmear + POST_OPTICS.nearSplit).toFixed(3)} +
    shorter * far * ${(POST_OPTICS.farSmear + POST_OPTICS.farSplit).toFixed(3)};
  vec2 stretch = dir * (reach + outward) + vec2(0.0, m.y < 0.0 ? -across : across);
  if (speed > 1.0) {
    vec2 way = flow / speed;
    float drawn = min(speed * ${POST_OPTICS.wakeRays.toFixed(4)}, shorter / pixel * ${POST_OPTICS.wakeMost.toFixed(4)}) * pixel;
    stretch += (dot(way, dir) < 0.0 ? -way : way) * drawn;
  }
  float drawnOut = length(stretch);
  vec2 way = drawnOut > 0.0 ? stretch / drawnOut : dir;
  float light = appear * exp(-pow(d / max(0.8 * (ring.x - ring.y), 1.0), 2.0));
#ifdef HALF
  if (drawnOut < ${(POST_HALF_RANGE[0] / 2).toFixed(1)} * pixel) {
    gl_FragColor = vec4(paper, 1.0);
    return;
  }
  vec3 cover;
  vec4 seen = rays(centre + seenAt, way, drawnOut, cover);
  gl_FragColor = vec4(paper * (1.0 - cover) + mix(seen.rgb, cover, light), 1.0);
#else
  float drawnFar = halfOn * smoothstep(${POST_HALF_RANGE[0].toFixed(1)} * pixel, ${POST_HALF_RANGE[1].toFixed(1)} * pixel, drawnOut);
  vec3 colour = vec3(0.0);
  if (drawnFar < 1.0) {
    vec3 cover;
    vec4 seen = rays(centre + seenAt, way, drawnOut, cover);
    colour = paper * (1.0 - cover) + mix(seen.rgb, cover, light);
  }
  if (drawnFar > 0.0) colour = mix(colour, texture2D(halfRays, vUv).rgb, drawnFar);
  colour *= 1.0 + ${POST_OPTICS.wakeGlint.toFixed(4)} * clamp(curl / 500.0, -1.0, 1.0);
  if (speed > 1.0) {
    vec2 apart = flow / speed * ${POST_OPTICS.noseApart.toFixed(1)} * pixel / size;
    vec3 parted = vec3(length(texture2D(wake, vUv + apart).xy), speed, length(texture2D(wake, vUv - apart).xy));
    vec2 round = (vUv * size - nose) / (${POST_OPTICS.noseRound.toFixed(3)} * shorter);
    colour +=
      ${POST_OPTICS.noseSplit.toFixed(3)} * exp(-dot(round, round)) * (parted - dot(parted, vec3(1.0 / 3.0))) / ${WAKE_MAX_SPEED.toFixed(1)};
  }

  colour = mix(colour, dim.rgb, dim.a);
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 17.0, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(colour + (noise - 0.5) / 255.0, 1.0);
#endif
}
`;

export const BLIT_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D seen;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(seen, vUv);
}
`;

// ============================================================================
// 3D iPhone Shaders (Py, Ry, zy, By, Hy, Uy)
// ============================================================================

export const PHONE_SCREEN_METRICS = {
  sheet: 168 / 874,
  bar: [797 / 874, 860 / 874, 16 / 402, 386 / 402] as [number, number, number, number],
  round: 22,
  island: [0.342, 0.654, 0.019, 0.06] as [number, number, number, number],
};

export const NEUTRAL_TONE_GLSL = /* glsl */ `
vec3 neutralTone(vec3 color) {
  float x = min(color.r, min(color.g, color.b));
  color -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < 0.76) return color;
  float d = 0.24;
  float top = 1.0 - d * d / (peak + d - 0.76);
  color *= top / peak;
  return mix(color, vec3(top), 1.0 - 1.0 / (0.15 * (peak - top) + 1.0));
}
`;

const ISLAND_SDF_GLSL = /* glsl */ `
float islandOf(vec2 uv) {
  vec2 size = vec2(402.0, 874.0);
  vec2 lo = vec2(${PHONE_SCREEN_METRICS.island[0].toFixed(5)}, ${PHONE_SCREEN_METRICS.island[2].toFixed(5)}) * size + 1.5;
  vec2 hi = vec2(${PHONE_SCREEN_METRICS.island[1].toFixed(5)}, ${PHONE_SCREEN_METRICS.island[3].toFixed(5)}) * size - 1.5;
  vec2 extent = (hi - lo) / 2.0;
  vec2 q = abs(uv * size - (lo + hi) / 2.0) - vec2(extent.x - extent.y, 0.0);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - extent.y;
  float w = fwidth(d);
  return 1.0 - smoothstep(-w, w, d);
}
`;

const BAR_SDF_GLSL = /* glsl */ `
float barOf(vec2 uv, float grow) {
  vec2 size = vec2(402.0, 874.0);
  vec2 lo = vec2(${PHONE_SCREEN_METRICS.bar[2].toFixed(5)}, ${PHONE_SCREEN_METRICS.bar[0].toFixed(5)}) * size - grow;
  vec2 hi = vec2(${PHONE_SCREEN_METRICS.bar[3].toFixed(5)}, ${PHONE_SCREEN_METRICS.bar[1].toFixed(5)}) * size + grow;
  vec2 extent = (hi - lo) / 2.0;
  vec2 q = abs(uv * size - (lo + hi) / 2.0) - vec2(extent.x - extent.y, 0.0);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - extent.y;
  float w = fwidth(d);
  return 1.0 - smoothstep(-w, w, d);
}
`;

export const PHONE_SCREEN_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const PHONE_EDITOR_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D base;
uniform sampler2D sheet;
uniform float rise;
varying vec2 vUv;
${BAR_SDF_GLSL}
${ISLAND_SDF_GLSL}
void main() {
  float top = ${PHONE_SCREEN_METRICS.sheet.toFixed(5)};
  float edge = mix(1.0, top, rise);
  vec2 at = vec2(vUv.x, vUv.y - edge + top);
  vec2 p = at * vec2(402.0, 874.0);
  float r = ${PHONE_SCREEN_METRICS.round.toFixed(1)};
  vec2 inner = vec2(clamp(p.x, r, 402.0 - r), max(p.y, top * 874.0 + r));
  float d = length(p - inner) - r;
  float w = max(fwidth(d), 1e-3);
  float riding = clamp((edge - top) * 874.0 / 8.0, 0.0, 1.0);
  vec4 own = mix(texture2D(sheet, at), texture2D(sheet, vec2(0.01, 0.6)), barOf(at, 6.0) * riding);
  vec4 c = mix(texture2D(base, vUv), own, 1.0 - smoothstep(-w, w, d));
  c = mix(c, mix(texture2D(base, vUv), texture2D(sheet, vUv), rise), barOf(vUv, 0.0));
  gl_FragColor = sRGBTransferOETF(vec4(c.rgb * (1.0 - islandOf(vUv)), 1.0));
}
`;

export const PHONE_LOOP_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
${ISLAND_SDF_GLSL}
void main() {
  gl_FragColor = sRGBTransferOETF(vec4(texture2D(map, vUv).rgb * (1.0 - islandOf(vUv)), 1.0));
}
`;
