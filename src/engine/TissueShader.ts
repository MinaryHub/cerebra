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
float tsWetMask = 0.0;    // 0..1 wetness boost (vessels + CSF sulcal meniscus)
float tsCrownVal = 0.7;
{
  #ifdef USE_COLOR
  float tsCrown = clamp((vColor.r - ${opts.crownMin.toFixed(3)}) / ${(opts.crownMax - opts.crownMin).toFixed(3)}, 0.0, 1.0);
  #else
  float tsCrown = 0.7;
  #endif
  tsCrownVal = tsCrown;
  vec3 p = vTsObj;

  // Fine organic pial micro-relief even in translucent view (subtle tactile gyral depth)
  float microPia = (tsNoise(p * 34.0) * 0.55 + tsNoise(p * 78.0) * 0.30 + tsNoise(p * 145.0) * 0.15);
  tsBumpH = microPia * 0.14;
  tsStructBump = 0.24;

  if (uRealism > 0.001) {
    // Rich living-tissue albedo: warm pale ivory-rose gyral crowns, deep oxygenated crimson-umber sulci
    float ao = smoothstep(0.0, 1.0, tsCrown);
    float aoCurve = pow(max(ao, 0.0001), 0.74);
    vec3 midWall = mix(${glslColor(opts.sulcusColor)}, ${glslColor(opts.gyrusColor)}, 0.52) * vec3(1.04, 0.88, 0.86);
    vec3 tissue = aoCurve < 0.48
      ? mix(${glslColor(opts.sulcusColor)}, midWall, aoCurve / 0.48)
      : mix(midWall, ${glslColor(opts.gyrusColor)}, (aoCurve - 0.48) / 0.52);

    // Organic cellular pia mater mottling & subtle regional perfusion warmth
    float mottle = tsNoise(p * 10.5) * 0.5 + tsNoise(p * 26.0) * 0.28 + tsNoise(p * 54.0) * 0.14;
    tissue *= 1.0 + mottle * 0.085;
    float perfPatch = smoothstep(0.18, 0.82, tsNoise(p * 1.7 + 1.4) * 0.5 + 0.5);
    tissue = mix(tissue, tissue * vec3(1.06, 0.90, 0.89), perfPatch * 0.42);

    // Translucent pearlescent arachnoid mater veil glistening lightly over sulcal valleys (CSF film)
    float arachnoidBand = smoothstep(0.06, 0.34, ao) * (1.0 - smoothstep(0.36, 0.68, ao));
    float arachnoidWeb = smoothstep(0.15, 0.75, tsNoise(p * 6.5 - 2.3) * 0.5 + 0.5);
    float arachnoid = arachnoidBand * (0.45 + 0.55 * arachnoidWeb);
    tissue = mix(tissue, ${glslColor('#eadfd8')}, arachnoid * 0.24);
    tsWetMask = max(tsWetMask, arachnoid * 0.65);

    #ifdef TS_VESSELS
    // 1. Major superficial cortical veins (deep deoxygenated burgundy-plum, concentrated along sulci)
    vec3 qv = p * 1.42 + 0.48 * vec3(tsNoise(p * 1.05 + 7.1), tsNoise(p * 1.05 - 3.7), tsNoise(p * 1.05 + 2.9));
    float veinRidge = 1.0 - abs(tsNoise(qv));
    float veinMask = smoothstep(0.02, 0.42, tsNoise(p * 0.82 + 5.3));
    float veinW = 0.895 + 0.042 * tsNoise(p * 3.0 + 2.2);
    float bigVein = smoothstep(veinW, veinW + 0.068, veinRidge) * veinMask;

    // 2. Oxygenated pial arteries (crimson branching filaments meandering across gyral crowns & into sulci)
    vec3 qa = p * 2.15 + 0.42 * vec3(tsNoise(p * 1.6 - 4.2), tsNoise(p * 1.6 + 6.3), tsNoise(p * 1.6 - 1.9));
    float artRidge = 1.0 - abs(tsNoise(qa));
    float artMask = smoothstep(0.12, 0.54, tsNoise(p * 1.15 - 6.7));
    float artBranch = smoothstep(0.915, 0.975, artRidge) * artMask;

    // 3. Fine capillary pia web (micro-perfusion network visible up close)
    vec3 qc = p * 4.4 + 0.28 * vec3(tsNoise(p * 3.1 - 1.3), tsNoise(p * 3.1 + 8.8), tsNoise(p * 3.1 + 4.1));
    float capMask = smoothstep(0.24, 0.66, tsNoise(p * 1.85 - 9.1));
    float capillary = smoothstep(0.925, 0.982, 1.0 - abs(tsNoise(qc))) * capMask;

    float sulcBias = 0.55 + 0.45 * (1.0 - ao);
    tissue = mix(tissue, ${glslColor('#3a1834')}, bigVein * 0.86 * sulcBias);
    tissue = mix(tissue, ${glslColor('#8e1b29')}, artBranch * 0.72 * (0.65 + 0.35 * ao));
    tissue = mix(tissue, ${glslColor('#9d3240')}, capillary * 0.34 * sulcBias);

    // Physically raise vessels in the height field & mark them wet/glossy
    tsBumpH += bigVein * 1.45 + artBranch * 0.92 + capillary * 0.42;
    tsWetMask = max(tsWetMask, clamp(bigVein * 1.1 + artBranch * 0.95 + capillary * 0.4, 0.0, 1.0));
    #endif

    diffuseColor.rgb = mix(diffuseColor.rgb, tissue, uRealism);
  }

  #ifdef TS_FOLIA
  {
    // Cerebellar folia: thin transverse leaves (polar angle from a vertical axis), separated by
    // narrow fissures; gentle noise makes them waver and occasionally branch like real folia
    vec3 fd = p - TS_FOLIA;
    float fpol = acos(clamp(fd.y / max(length(vec3(fd.x * 0.7, fd.y, fd.z)), 1e-4), -1.0, 1.0));
    float fw = sin(fpol * 96.0 + tsNoise(p * 2.3) * 1.85);
    float crease = smoothstep(0.42, 0.98, -fw);
    diffuseColor.rgb *= 1.0 - crease * 0.54;
    tsBumpH += (0.5 + 0.5 * fw) * 0.48;
    tsStructBump = 1.0;
  }
  #endif
  #ifdef TS_PONS
  {
    // Transverse pontine fibres wrapping the front of the pons
    float band = smoothstep(TS_PONS.x, TS_PONS.x + 0.06, p.y) * (1.0 - smoothstep(TS_PONS.y - 0.06, TS_PONS.y, p.y));
    float fib = sin(p.y * 175.0 + tsNoise(p * 7.2) * 0.85);
    diffuseColor.rgb *= 1.0 - band * smoothstep(0.3, 1.0, -fib) * 0.16;
    tsBumpH += band * (0.5 + 0.5 * fib) * 0.16;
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
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
if (uRealism > 0.001) {
  // Wet living tissue roughness variation: glossy vessels & CSF film, moist satin gyri, matte deep sulcal floors
  float sulcMatte = (1.0 - smoothstep(0.05, 0.55, tsCrownVal)) * 0.24;
  float microRough = tsNoise(vTsObj * 24.0) * 0.07;
  float livingRough = clamp(roughnessFactor + sulcMatte + microRough - tsWetMask * 0.28, 0.16, 0.82);
  roughnessFactor = mix(roughnessFactor, livingRough, uRealism);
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
      float bumpGain = mix(tsStructBump * 0.45, 1.05, uRealism);
      vec2 tsDH = vec2(dFdx(tsBumpH), dFdy(tsBumpH)) * bumpGain;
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
totalEmissiveRadiance *= 1.0 - 0.92 * uRealism;
// Subsurface scattering (SSS): warm oxygenated blood glow bleeding through thin gyral crowns & grazing silhouettes
{
  vec3 tsV = vViewPosition / max(length(vViewPosition), 1e-5);
  float tsNdotV = clamp(dot(normal, tsV), 0.0, 1.0);
  float tsRim = pow(max(1.0 - tsNdotV, 1e-4), 2.3);
  float tsCrownWarm = smoothstep(0.35, 0.95, tsCrownVal) * (0.28 + 0.72 * tsRim);
  totalEmissiveRadiance += ${glslColor('#c9453e')} * (tsRim * 0.18 + tsCrownWarm * 0.065) * uRealism;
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
