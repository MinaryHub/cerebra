import * as THREE from 'three';

/**
 * Shader patches for MeshPhysicalMaterial that turn the stylised glass cortex into
 * living-tissue rendering on demand:
 *
 *  - uRealism (0..1): blends from the original vertex-colour look to pink-beige tissue whose
 *    sulci are darker (vertex colour encodes gyral crown vs. sulcal depth = baked AO),
 *    with mottling and a procedural network of surface veins.
 *  - uLobeMix (0..1): tints the cortex by lobe (frontal / parietal / temporal / occipital),
 *    read from a per-vertex `lobeColor` attribute.
 *  - Region highlights: up to MAX_HIGHLIGHTS glowing spheres (object space) that light up
 *    the cortical surface over active / live / selected regions.
 */

export const MAX_HIGHLIGHTS = 10;

export interface TissueUniforms {
  uRealism: { value: number };
  uLobeMix: { value: number };
  uHlCount: { value: number };
  uHlPos: { value: THREE.Vector4[] };
  uHlColor: { value: THREE.Vector4[] };
}

export function createTissueUniforms(): TissueUniforms {
  return {
    uRealism: { value: 0 },
    uLobeMix: { value: 0 },
    uHlCount: { value: 0 },
    uHlPos: { value: Array.from({ length: MAX_HIGHLIGHTS }, () => new THREE.Vector4()) },
    uHlColor: { value: Array.from({ length: MAX_HIGHLIGHTS }, () => new THREE.Vector4()) },
  };
}

export interface TissueOptions {
  /** Vertex colour red-channel range mapping sulcal floor (min) → gyral crown (max). */
  crownMin: number;
  crownMax: number;
  /** Cortex-only features. */
  vessels: boolean;
  lobes: boolean;
  highlights: boolean;
  /** Base tissue palette. */
  gyrusColor: string;
  sulcusColor: string;
  /** Unique key so three.js caches a distinct program per variant. */
  cacheKey: string;
  /** Cerebellum: draw fine folia per-pixel as arcs around this object-space centre. */
  foliaCenter?: [number, number, number];
  /** Brainstem: transverse pontine fibres within this object-space y range. */
  ponsY?: [number, number];
}

// Ashima / Stefan Gustavson 3D simplex noise (MIT)
export const SIMPLEX_GLSL = /* glsl */ `
vec3 tsMod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 tsMod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 tsPermute(vec4 x) { return tsMod289(((x * 34.0) + 1.0) * x); }
vec4 tsTaylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float tsNoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = tsMod289(i);
  vec4 p = tsPermute(tsPermute(tsPermute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
          + i.y + vec4(0.0, i1.y, i2.y, 1.0))
          + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = tsTaylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
`;

function glslColor(hex: string): string {
  const c = new THREE.Color(hex).convertSRGBToLinear();
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}

export function applyTissueShader(
  material: THREE.MeshPhysicalMaterial,
  uniforms: TissueUniforms,
  opts: TissueOptions
): void {
  const defines = [
    opts.vessels ? '#define TS_VESSELS' : '',
    opts.lobes ? '#define TS_LOBES' : '',
    opts.highlights ? '#define TS_HIGHLIGHTS' : '',
    opts.foliaCenter ? `#define TS_FOLIA vec3(${opts.foliaCenter.map((v) => v.toFixed(4)).join(', ')})` : '',
    opts.ponsY ? `#define TS_PONS vec2(${opts.ponsY.map((v) => v.toFixed(4)).join(', ')})` : '',
    `#define TS_MAX_HL ${MAX_HIGHLIGHTS}`,
  ].join('\n');

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${defines}
varying vec3 vTsObj;
#ifdef TS_LOBES
attribute vec3 lobeColor;
varying vec3 vTsLobe;
#endif`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vTsObj = position;
#ifdef TS_LOBES
vTsLobe = lobeColor;
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${defines}
uniform float uRealism;
uniform float uLobeMix;
uniform int uHlCount;
uniform vec4 uHlPos[TS_MAX_HL];
uniform vec4 uHlColor[TS_MAX_HL];
varying vec3 vTsObj;
#ifdef TS_LOBES
varying vec3 vTsLobe;
#endif
${SIMPLEX_GLSL}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
// Procedural height for bump mapping (micro relief of the pia + raised surface vessels)
float tsBumpH = 0.0;
float tsStructBump = 0.0; // > 0 when fine anatomical relief (folia, pontine fibres) is drawn
{
  #ifdef USE_COLOR
  float tsCrown = clamp((vColor.r - ${opts.crownMin.toFixed(3)}) / ${(opts.crownMax - opts.crownMin).toFixed(3)}, 0.0, 1.0);
  #else
  float tsCrown = 0.7;
  #endif
  vec3 p = vTsObj;

  if (uRealism > 0.001) {
    // Gyral crowns pale pink-beige, sulcal floors deep red-brown (baked ambient occlusion)
    float ao = smoothstep(0.0, 1.0, tsCrown);
    vec3 tissue = mix(${glslColor(opts.sulcusColor)}, ${glslColor(opts.gyrusColor)}, pow(max(ao, 0.0001), 0.8));
    // Fine mottling of the pia mater
    float mottle = tsNoise(p * 11.0) * 0.5 + tsNoise(p * 27.0) * 0.25;
    tissue *= 1.0 + mottle * 0.07;
    tsBumpH = (tsNoise(p * 38.0) * 0.5 + tsNoise(p * 85.0) * 0.25) * 0.12;
    tissue = mix(tissue, tissue * vec3(1.05, 0.93, 0.93), smoothstep(0.2, 0.8, tsNoise(p * 1.6) * 0.5 + 0.5) * 0.35);
    #ifdef TS_VESSELS
    // Surface veins: thin ridged-noise filaments, denser along sulci, plus a fine capillary web
    // A low-frequency mask breaks the ridge lines into separate branching segments
    vec3 q = p * 1.45 + 0.45 * vec3(tsNoise(p * 1.1 + 7.1), tsNoise(p * 1.1 - 3.7), tsNoise(p * 1.1 + 2.9));
    float vein = 1.0 - abs(tsNoise(q));
    float mask = smoothstep(0.05, 0.45, tsNoise(p * 0.8 + 5.3));
    // Width varies along the vessel (tapering branches), wider than before so veins read clearly
    float widthVar = 0.9 + 0.04 * tsNoise(p * 3.1 + 2.2);
    float big = smoothstep(widthVar, widthVar + 0.07, vein) * mask;
    vec3 q2 = p * 3.6 + 0.3 * vec3(tsNoise(p * 2.7 - 1.3), tsNoise(p * 2.7 + 8.8), tsNoise(p * 2.7 + 4.1));
    float mask2 = smoothstep(0.3, 0.65, tsNoise(p * 1.7 - 9.1));
    float twig = smoothstep(0.935, 0.985, 1.0 - abs(tsNoise(q2))) * mask2;
    float sulcBias = 0.6 + 0.4 * (1.0 - ao);
    // Cortical veins: deoxygenated blood reads purple-blue through the thin vessel wall
    tissue = mix(tissue, ${glslColor('#4b2443')}, big * 0.8 * sulcBias);
    tissue = mix(tissue, ${glslColor('#7a2f43')}, twig * 0.28 * sulcBias);
    // Vessels sit on top of the surface: raise them in the height field so they catch light
    tsBumpH += big * 1.2 + twig * 0.5;
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, tissue, uRealism);
  }

  #ifdef TS_FOLIA
  {
    // Cerebellar folia: thin transverse leaves (polar angle from a vertical axis), separated by
    // narrow fissures; gentle noise makes them waver and occasionally branch like real folia
    vec3 fd = p - TS_FOLIA;
    float fpol = acos(clamp(fd.y / max(length(vec3(fd.x * 0.7, fd.y, fd.z)), 1e-4), -1.0, 1.0));
    float fw = sin(fpol * 90.0 + tsNoise(p * 2.2) * 1.8);
    float crease = smoothstep(0.45, 0.98, -fw);
    diffuseColor.rgb *= 1.0 - crease * 0.5;
    tsBumpH += (0.5 + 0.5 * fw) * 0.4;
    tsStructBump = 1.0;
  }
  #endif
  #ifdef TS_PONS
  {
    // Transverse pontine fibres wrapping the front of the pons
    float band = smoothstep(TS_PONS.x, TS_PONS.x + 0.06, p.y) * (1.0 - smoothstep(TS_PONS.y - 0.06, TS_PONS.y, p.y));
    float fib = sin(p.y * 170.0 + tsNoise(p * 7.0) * 0.8);
    diffuseColor.rgb *= 1.0 - band * smoothstep(0.3, 1.0, -fib) * 0.14;
    tsBumpH += band * (0.5 + 0.5 * fib) * 0.12;
    tsStructBump = max(tsStructBump, band);
  }
  #endif

  #ifdef TS_LOBES
  if (uLobeMix > 0.001) {
    float shade = 0.45 + 0.55 * tsCrown;
    diffuseColor.rgb = mix(diffuseColor.rgb, vTsLobe * shade, uLobeMix * 0.62);
  }
  #endif
}`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (uRealism > 0.001 || tsStructBump > 0.0) {
  // Derivative bump mapping (three.js perturbNormalArb) guarded against zero-length derivatives (prevents NaN bloom flashes!)
  vec3 tsDx = dFdx(-vViewPosition);
  vec3 tsDy = dFdy(-vViewPosition);
  float tsLx = length(tsDx);
  float tsLy = length(tsDy);
  if (tsLx > 1e-5 && tsLy > 1e-5) {
    vec3 tsSigX = tsDx / tsLx;
    vec3 tsSigY = tsDy / tsLy;
    vec3 tsR1 = cross(tsSigY, normal);
    vec3 tsR2 = cross(normal, tsSigX);
    float tsDet = dot(tsSigX, tsR1) * faceDirection;
    if (abs(tsDet) > 1e-5) {
      vec2 tsDH = vec2(dFdx(tsBumpH), dFdy(tsBumpH)) * 0.9 * max(uRealism, tsStructBump * 0.6);
      vec3 tsGrad = sign(tsDet) * (tsDH.x * tsR1 + tsDH.y * tsR2);
      vec3 tsPerturbed = abs(tsDet) * normal - tsGrad;
      float tsPLen = length(tsPerturbed);
      if (tsPLen > 1e-5) normal = tsPerturbed / tsPLen;
    }
  }
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
// Living tissue does not self-illuminate: fade the stylised blue emissive as realism rises
totalEmissiveRadiance *= 1.0 - 0.9 * uRealism;
// Subsurface-scattering stand-in: light bleeding through thin tissue warms grazing edges
{
  vec3 tsV = vViewPosition / max(length(vViewPosition), 1e-5);
  float tsRim = pow(max(1.0 - clamp(dot(normal, tsV), 0.0, 1.0), 1e-4), 2.5);
  totalEmissiveRadiance += ${glslColor('#c2524a')} * tsRim * 0.16 * uRealism;
}
#ifdef TS_HIGHLIGHTS
for (int i = 0; i < TS_MAX_HL; i++) {
  if (i >= uHlCount) break;
  float d = distance(vTsObj, uHlPos[i].xyz);
  float r = uHlPos[i].w;
  float glow = 1.0 - smoothstep(r * 0.35, r, d);
  totalEmissiveRadiance += uHlColor[i].rgb * uHlColor[i].a * glow * glow;
}
#endif`
      );
  };

  material.customProgramCacheKey = () => opts.cacheKey;
  material.needsUpdate = true;
}
