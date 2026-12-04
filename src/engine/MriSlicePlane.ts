import * as THREE from 'three';
import { SIMPLEX_GLSL } from './TissueShader';

export type SlicePreset = 'axial' | 'sagittal' | 'coronal' | 'oblique';
export type MriContrast = 't1' | 't2' | 'cryo';

export interface SliceState {
  enabled: boolean;
  preset: SlicePreset;
  /** Normalized slice position in [-1, 1]. */
  position: number;
  /** Oblique azimuth angle in degrees [0, 360]. */
  azimuth: number;
  /** Oblique elevation angle in degrees [-85, 85]. */
  elevation: number;
  /** Flip which side of the plane is cut away. */
  flipped: boolean;
  /** Visual contrast mode: T1-weighted MRI, T2-weighted MRI, or Visible-Human color cryosection. */
  contrast: MriContrast;
}

export const DEFAULT_SLICE_STATE: SliceState = {
  enabled: false,
  preset: 'axial',
  position: 0.04,
  azimuth: 38,
  elevation: 28,
  flipped: false,
  contrast: 't1',
};

const UP_Z = new THREE.Vector3(0, 0, 1);
const _tmpNormal = new THREE.Vector3();
const _tmpViewNormal = new THREE.Vector3();
const _tmpClipNormal = new THREE.Vector3();
const _tmpPlanePoint = new THREE.Vector3();
const _tmpPoint = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpMat3 = new THREE.Matrix3();
const _unitScale = new THREE.Vector3(1, 1, 1);

/**
 * Returns the unit normal of the cross-section plane in brain-local space, pointing
 * OUT of the kept half toward the cut-away side (so a camera placed along +normal
 * looks straight onto the MRI cross-section).
 */
export function computeSliceNormal(state: SliceState, out = new THREE.Vector3()): THREE.Vector3 {
  if (state.preset === 'axial') {
    out.set(0, 1, 0);
  } else if (state.preset === 'sagittal') {
    out.set(1, 0, 0);
  } else if (state.preset === 'coronal') {
    out.set(0, 0, 1);
  } else {
    const az = THREE.MathUtils.degToRad(state.azimuth);
    const el = THREE.MathUtils.degToRad(state.elevation);
    const cosEl = Math.cos(el);
    out.set(cosEl * Math.sin(az), Math.sin(el), cosEl * Math.cos(az)).normalize();
  }
  if (state.flipped) out.negate();
  return out;
}

/**
 * Maps normalized slider position [-1, 1] into brain-local offset along the unsigned axis normal,
 * matching the physical extent of the 3D brain along that cutting direction.
 */
export function computeSliceOffsetLocal(state: SliceState): number {
  const p = THREE.MathUtils.clamp(state.position, -1, 1);
  if (state.preset === 'axial') {
    // Brain spans y ≈ [-2.05 (medulla), +1.42 (parietal crown)], center ~ -0.18
    return -0.18 + p * 1.52;
  }
  if (state.preset === 'sagittal') {
    // Hemispheres span x ≈ [-1.52, +1.52]
    return p * 1.44;
  }
  if (state.preset === 'coronal') {
    // Frontal pole (+2.10) to Occipital pole (-2.10)
    return p * 1.98;
  }
  // Oblique: ellipsoidal directional span matching brain proportions (1.46, 1.50, 1.98)
  const n = computeSliceNormal({ ...state, flipped: false }, _tmpNormal);
  const span = Math.sqrt(
    (n.x * 1.46) * (n.x * 1.46) +
    (n.y * 1.50) * (n.y * 1.50) +
    (n.z * 1.98) * (n.z * 1.98)
  );
  return -0.14 * n.y + p * span;
}

/** Human-readable clinical millimeter readout (1 scene unit ≈ 44 mm). */
export function formatSliceMm(state: SliceState): string {
  const offset = computeSliceOffsetLocal(state);
  const mm = Math.round(offset * 44);
  const sign = mm > 0 ? '+' : '';
  if (state.preset === 'axial') return `S/I ${sign}${mm} mm`;
  if (state.preset === 'sagittal') return `L/R ${sign}${mm} mm`;
  if (state.preset === 'coronal') return `A/P ${sign}${mm} mm`;
  return `${sign}${mm} mm`;
}

const MRI_VERT = /* glsl */ `
  uniform mat4 uCapToBrain;
  varying vec3 vBrainPos;
  varying vec2 vPlaneUv;

  void main() {
    vPlaneUv = uv * 2.0 - 1.0;
    vBrainPos = (uCapToBrain * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MRI_FRAG = /* glsl */ `
  precision highp float;

  uniform int uContrast;      // 0 = T1-MRI, 1 = T2-MRI, 2 = Anatomical Cryosection
  uniform vec3 uSliceNormal;  // Brain-local unit normal pointing toward viewer

  varying vec3 vBrainPos;
  varying vec2 vPlaneUv;

  ${SIMPLEX_GLSL}

  // Smooth minimum (polynomial) for organic anatomical junctions
  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }

  float smax(float a, float b, float k) {
    return -smin(-a, -b, k);
  }

  // Approximate ellipsoid SDF (accurate and 100% NaN-safe)
  float sdEllipsoid(vec3 p, vec3 c, vec3 r) {
    vec3 q = (p - c) / r;
    float k0 = length(q);
    float k1 = length(q / r);
    return k0 * (k0 - 1.0) / max(k1, 1e-4);
  }

  // Distance to a 3D line segment (capsule core)
  float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
    vec3 pa = p - a;
    vec3 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    return length(pa - ba * h) - r;
  }

  // Elliptical capsule with independent radii
  float sdEllipCapsule(vec3 p, vec3 a, vec3 b, vec3 r) {
    vec3 pa = p - a;
    vec3 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    vec3 d = (pa - ba * h) / r;
    float k0 = length(d);
    float k1 = length(d / r);
    return k0 * (k0 - 1.0) / max(k1, 1e-4);
  }

  /**
   * Inverts createHemisphereGeometry's exact lobar envelope in 3 fast iterations.
   * Returns vec4(normalizedRadius R, lat, ny, nz) where R = 1.0 is the exact pial surface.
   */
  vec4 invertHemisphere(vec3 p) {
    float ax = abs(p.x);
    float y = p.y;
    float z = p.z;

    float nz = clamp(z / 2.12, -1.35, 1.35);
    float ny = clamp(y / 1.34, -1.35, 1.35);
    float lat = clamp((ax - 0.045) / 1.44, 0.0, 1.35);

    for (int i = 0; i < 3; i++) {
      float fT = clamp((nz - 0.20) / 0.80, 0.0, 1.0);
      float oT = clamp((-nz - 0.20) / 0.80, 0.0, 1.0);
      float xTaper = (1.0 - 0.22 * fT * fT) * (1.0 - 0.26 * oT * oT);

      float dzDome = nz + 0.22;
      float dyDome = ny - 0.72;
      float dome = exp(-(dzDome * dzDome / 0.42 + dyDome * dyDome / 0.28));

      float tempZ = (nz - 0.06) / 0.52;
      float tempY = (ny + 0.42) / 0.36;
      float tempLat = clamp((lat - 0.22) / 0.78, 0.0, 1.0);
      float tempMask = exp(-(tempZ * tempZ + tempY * tempY)) * tempLat;

      float orbLift = 0.28 * fT * max(-ny, 0.0);
      float tentLift = 0.62 * oT * max(0.05 - ny, 0.0);

      nz = (z - 0.20 * tempMask) / 2.12;
      ny = (y - (orbLift + tentLift + 0.18 * dome - 0.22 * tempMask)) / 1.34;
      float xBase = (ax - 0.08 * dome - 0.31 * tempMask) / max(xTaper, 0.45) - 0.045;
      float latLin = max(xBase / 1.44, 0.0);
      lat = latLin > 1e-4 ? pow(latLin, 1.136) : 0.0;
    }

    float R = length(vec3(lat, ny, nz));
    return vec4(R, lat, ny, nz);
  }

  /**
   * Cerebellum SDF tightly matching createCerebellumGeometry (centered at 0, -1.02, -1.22).
   */
  float sdCerebellum(vec3 p) {
    vec3 q = p - vec3(0.0, -1.02, -1.22);
    float nx = clamp(q.x / 1.15, -1.2, 1.2);
    float ny = clamp(q.y / 0.62, -1.2, 1.2);
    float nz = clamp(q.z / 0.75, -1.2, 1.2);

    float vermis = exp(-(nx * nx) / 0.042);
    float posterior = max(0.0, -nz);
    float pinch = 1.0 - vermis * (0.08 + 0.16 * posterior);

    float sy = 0.62 * pinch * (q.y > 0.0 ? 0.86 : 1.0);
    float sz = 0.75 * pinch;

    // Anterior indentation for 4th ventricle & pons
    float antNotch = exp(-(nx * nx) / 0.16) * max(0.0, nz - 0.18) * 0.30;
    vec3 adj = vec3(q.x, q.y, q.z + antNotch);

    float base = sdEllipsoid(adj, vec3(0.0), vec3(1.16, sy, sz));
    // Slight inferolateral hemisphere fullness
    float hemiBulge = exp(-((abs(nx) - 0.52) * (abs(nx) - 0.52)) / 0.12) * max(0.0, -ny) * 0.06;
    return base - hemiBulge;
  }

  /**
   * Brainstem SDF matching createBrainstemGeometry:
   * Midbrain (y ≈ -0.42..-0.82) -> bulging Pons (y ≈ -0.82..-1.46) -> tapering Medulla (y ≈ -1.46..-2.08).
   */
  float sdBrainstem(vec3 p) {
    float t = clamp((p.y + 2.10) / 1.72, 0.0, 1.0);
    float ponsEnv = exp(-((t - 0.56) * (t - 0.56)) / 0.030);
    float flareRaw = max((t - 0.66) / 0.34, 0.0);
    float topFlare = flareRaw > 1e-4 ? pow(flareRaw, 1.45) : 0.0;
    float curveZ = -0.34 - (1.0 - t) * 0.22 + ponsEnv * 0.08;

    float baseR = mix(0.19, 0.32, t);
    float rx = baseR * (1.0 + topFlare * 0.52 + ponsEnv * 0.40);
    float rz = baseR * (1.0 + topFlare * 0.24);

    vec3 q = vec3(p.x, p.y, p.z - curveZ);
    // Anterior pons belly protrusion (+Z)
    float antPons = ponsEnv * 0.22 * smoothstep(-0.08, 0.26, q.z);
    q.z -= antPons;

    // Interpeduncular fossa indent at anterior midbrain midline
    float midMask = smoothstep(0.68, 0.86, t);
    float interped = midMask * exp(-(q.x * q.x) / 0.016) * smoothstep(0.0, 0.22, q.z) * 0.11;
    // Dorsal colliculi bumps at posterior midbrain
    float colliculi = midMask * exp(-((abs(q.x) - 0.11) * (abs(q.x) - 0.11)) / 0.008) *
                      smoothstep(-0.02, -0.26, q.z) * 0.065;

    vec2 qr = vec2(q.x / rx, q.z / rz);
    float radial = (length(qr) - 1.0) * min(rx, rz) + interped - colliculi;

    // Soft top & bottom caps (blend smoothly into thalamus/diencephalon at top, cut cleanly at spinal junction)
    float yCap = max(p.y - (-0.34), (-2.08) - p.y);
    return smax(radial, yCap, 0.05);
  }

  /**
   * Sleek anatomical C-arch Corpus Callosum (Rostrum -> Genu -> Arched Body -> Bulbous Splenium).
   */
  float sdCorpusCallosum(vec3 p) {
    vec3 q = vec3(abs(p.x), p.y, p.z);
    // Slight superior arch as fibers sweep laterally into callosal radiation
    float latRise = smoothstep(0.0, 0.50, q.x) * 0.06;
    vec3 pa = vec3(q.x, q.y - latRise, q.z);

    // Continuous parabolic C-arch spine in (y, z) from posterior splenium (-0.70) to anterior genu (+0.82)
    float zc = clamp(pa.z, -0.70, 0.82);
    float zn = (zc - 0.06) / 0.78;
    float archY = 0.44 - 0.22 * (zn * zn);
    // Thickness: bulbous splenium (-0.70), sleek body (0.06), thick genu (+0.82)
    float halfThick = 0.062 + 0.036 * smoothstep(0.42, 0.82, zc) + 0.044 * smoothstep(-0.34, -0.70, zc);
    float halfWidth = 0.42 + 0.08 * smoothstep(0.25, 0.78, abs(zc));

    vec3 dVec = vec3(max(pa.x - halfWidth, 0.0), pa.y - archY, pa.z - zc);
    float dArch = length(vec3(dVec.x, dVec.y / max(halfThick, 0.04), dVec.z / 0.085)) * halfThick - halfThick;

    // Anterior Rostrum curving cleanly inferior-posteriorly beneath the genu
    float dRostrum = sdEllipCapsule(pa, vec3(0.0, 0.20, 0.79), vec3(0.0, 0.04, 0.52), vec3(0.14, 0.042, 0.065));
    return smin(dArch, dRostrum, 0.045);
  }

  /**
   * Full Ventricular System SDF (Lateral Ventricles + 3rd Ventricle + Aqueduct + 4th Ventricle).
   * Returns vec2(ventricleSDF, isSeptumPellucidumMask).
   */
  vec2 sdVentricles(vec3 p) {
    vec3 q = vec3(abs(p.x), p.y, p.z);

    // Frontal horn: classic wing flaring anterolaterally
    float dFrontHorn = sdEllipCapsule(q, vec3(0.045, 0.22, 0.22), vec3(0.21, 0.18, 0.68), vec3(0.075, 0.085, 0.095));
    // Central body beneath corpus callosum
    float dBody = sdEllipCapsule(q, vec3(0.08, 0.27, 0.24), vec3(0.21, 0.25, -0.42), vec3(0.082, 0.078, 0.09));
    // Atrium (trigone) & Occipital horn
    float dAtrium = sdEllipCapsule(q, vec3(0.22, 0.23, -0.42), vec3(0.35, 0.05, -0.86), vec3(0.085, 0.085, 0.10));
    // Temporal (inferior) horn curving beside hippocampus
    float dTempHorn = sdEllipCapsule(q, vec3(0.36, 0.02, -0.58), vec3(0.56, -0.40, 0.06), vec3(0.055, 0.048, 0.065));
    // Foramen of Monro
    float dMonro = sdCapsule(q, vec3(0.045, 0.16, 0.18), vec3(0.0, 0.06, 0.14), 0.032);

    float dLat = smin(dFrontHorn, dBody, 0.06);
    dLat = smin(dLat, dAtrium, 0.07);
    dLat = smin(dLat, dTempHorn, 0.06);
    dLat = smin(dLat, dMonro, 0.03);

    // Thin crisp Septum Pellucidum separating left & right frontal horns / anterior bodies
    float septumZone = smoothstep(0.026, 0.012, abs(p.x)) *
                       smoothstep(0.02, 0.08, p.y) * smoothstep(0.38, 0.28, p.y) *
                       smoothstep(-0.22, -0.05, p.z) * smoothstep(0.74, 0.56, p.z);
    // Carve thin septum wall back out of lateral ventricle
    dLat = max(dLat, 0.020 - abs(p.x) * (1.0 - 0.15 * (1.0 - septumZone)));

    // 3rd Ventricle: narrow midline slit between left and right thalami
    float dThird = sdEllipsoid(p, vec3(0.0, -0.04, -0.04), vec3(0.042, 0.19, 0.26));
    // Small interthalamic adhesion (massa intermedia) dot across center of 3rd ventricle
    float dAdhesion = length(p - vec3(0.0, 0.01, -0.10)) - 0.036;
    dThird = max(dThird, -dAdhesion);

    // Cerebral Aqueduct of Sylvius through dorsal midbrain
    float dAqueduct = sdCapsule(p, vec3(0.0, -0.22, -0.32), vec3(0.0, -0.88, -0.60), 0.024);

    // 4th Ventricle: diamond/tent cavity between dorsal pons & anterior cerebellum
    float dFourth = sdEllipsoid(p, vec3(0.0, -1.16, -0.71), vec3(0.15, 0.19, 0.11));

    float dAll = smin(dLat, dThird, 0.025);
    dAll = smin(dAll, dAqueduct, 0.02);
    dAll = smin(dAll, dFourth, 0.03);
    return vec2(dAll, septumZone);
  }

  /**
   * Evaluates a smooth 2-octave domain-warped 3D cortical folding potential whose zero-crossings
   * trace winding anatomical sulcal sheets (84% bilaterally symmetric + 16% natural asymmetry).
   * Returns vec2(absPrimaryFold, absSecondaryFold) in [0..1].
   */
  vec2 evalCorticalFoldField(vec3 p) {
    vec3 ps = vec3(mix(abs(p.x), p.x, 0.16), p.y, p.z);
    float w0 = tsNoise(ps * 1.38 + vec3(1.7, 3.1, -2.2));
    float w1 = tsNoise(ps * 1.38 + vec3(-4.3, 1.2, 5.4));
    vec3 q = ps * 2.35 + vec3(w0, w1, (w0 - w1) * 0.72) * 0.56;

    float f1 = tsNoise(q);
    float f2 = tsNoise(q * 1.85 + vec3(3.7, -2.9, 4.1));
    // Smooth combined zero-crossing field -> continuous winding sulcal valleys & plump gyri
    float primary = abs(f1 + 0.28 * f2);
    float secondary = abs(f2);
    return vec2(primary, secondary);
  }

  /**
   * Computes tissue color given radiological/anatomical channel weights for the selected contrast mode:
   *  - wm: white matter [0..1]
   *  - gm: cortical gray matter [0..1]
   *  - deepGm: deep gray nucleus weight & myelination tint (x = mask, y = myelinBrightness [0..1])
   *  - csf: CSF cavity/sulcus [0..1]
   *  - darkNucleus: iron/neuromelanin-rich nuclei (substantia nigra / red nucleus) [0..1]
   *  - tractBoost: dense white-matter tracts (corpus callosum, internal capsule, arbor vitae) [0..1]
   *  - fineTex: subtle biological micro-texture [-1..1]
   *  - pialRim: outer meningeal rim / falx [0..1]
   */
  vec3 mapContrastColor(
    float wm,
    float gm,
    vec2 deepGm,
    float csf,
    float darkNucleus,
    float tractBoost,
    float fineTex,
    float pialRim
  ) {
    // 0: T1-MRI (7T MPRAGE) — White Matter bright pearl, Gray Matter crisp mid-slate, CSF deep charcoal
    if (uContrast == 0) {
      float wmVal = 0.78 + 0.11 * tractBoost + fineTex * 0.026;
      float gmVal = 0.43 + fineTex * 0.020;
      // Putamen/Caudate darker (~0.43), Thalamus (~0.51), Globus Pallidus paler (~0.59)
      float dgmVal = mix(0.42, 0.60, deepGm.y) + fineTex * 0.018;
      float csfVal = 0.032 + fineTex * 0.008;

      float v = mix(gmVal, wmVal, wm);
      v = mix(v, dgmVal, deepGm.x);
      v = mix(v, 0.34, darkNucleus * 0.72);
      v = mix(v, csfVal, csf);
      // Subtle pia mater & falx cerebri vascular signal on T1
      v = mix(v, 0.54, pialRim * 0.28 * (1.0 - csf * 0.7));

      // Calibrated 7T radiological tone curve (avoids bloom clipping while keeping crisp contrast)
      float lin = v * v * 0.86 + v * 0.11;
      return vec3(lin * 0.955, lin * 0.985, lin * 1.025);
    }

    // 1: T2-MRI (7T T2-Weighted) — CSF brilliant white, Gray Matter medium-light, White Matter dark slate
    if (uContrast == 1) {
      float wmVal = 0.24 - 0.055 * tractBoost + fineTex * 0.018;
      float gmVal = 0.54 + fineTex * 0.022;
      float dgmVal = mix(0.42, 0.27, deepGm.y) + fineTex * 0.016;
      float csfVal = 0.88 + fineTex * 0.020;

      float v = mix(gmVal, wmVal, wm);
      v = mix(v, dgmVal, deepGm.x);
      // Iron/neuromelanin hypointensity in substantia nigra & red nuclei on T2
      v = mix(v, 0.11, darkNucleus * 0.88);
      v = mix(v, csfVal, csf);
      v = mix(v, 0.72, pialRim * 0.22 * (1.0 - csf));

      float lin = v * v * 0.84 + v * 0.10;
      return vec3(lin * 0.935, lin * 0.985, lin * 1.035);
    }

    // 2: Visible Human Full-Color Anatomical Cryosection
    vec3 wmCol = mix(vec3(0.75, 0.68, 0.60), vec3(0.85, 0.79, 0.70), tractBoost) + fineTex * 0.024;
    vec3 gmCol = vec3(0.47, 0.29, 0.24) + fineTex * 0.020;
    vec3 dgmCol = mix(vec3(0.43, 0.25, 0.21), vec3(0.59, 0.44, 0.36), deepGm.y) + fineTex * 0.016;
    vec3 snCol = vec3(0.13, 0.075, 0.06);
    vec3 csfCol = vec3(0.042, 0.024, 0.032);
    vec3 piaCol = vec3(0.48, 0.13, 0.12);

    vec3 col = mix(gmCol, wmCol, wm);
    col = mix(col, dgmCol, deepGm.x);
    col = mix(col, snCol, darkNucleus * 0.85);
    col = mix(col, csfCol, csf);
    col = mix(col, piaCol, pialRim * 0.36 * (1.0 - csf * 0.55));

    vec3 N = normalize(uSliceNormal);
    vec3 L = normalize(vec3(0.45, 0.72, 0.52));
    float shade = 0.84 + 0.20 * abs(dot(N, L)) + 0.025 * fineTex;
    return max(col * shade, vec3(0.01));
  }

  void main() {
    vec3 p = vBrainPos;
    float ax = abs(p.x);

    // Instant AABB early-out skips >60% of slice-quad pixels outside the brain envelope
    if (ax > 1.62 || p.y > 1.52 || p.y < -2.14 || abs(p.z) > 2.20) {
      gl_FragColor = vec4(0.0);
      return;
    }

    // 1. Evaluate major anatomical organ envelopes in brain-local space
    vec4 hemi = invertHemisphere(p);
    float R = hemi.x;
    float lat = hemi.y;
    float ny = hemi.z;
    float nz = hemi.w;

    // Outer cerebral convex hull (solid across midline so interhemispheric CSF seals cleanly)
    float dHemiOuter = (R - 1.0) * 1.42;
    // Longitudinal interhemispheric fissure (narrow midline CSF cleft between left & right hemispheres)
    float dMedial = ax - 0.026;
    float dCerebrumBase = smax(dHemiOuter, -dMedial, 0.024);

    float dCC = sdCorpusCallosum(p);
    float dCereb = p.y < -0.25 && p.z < -0.25 ? sdCerebellum(p) : 1.0;
    float dStem = p.y < -0.22 && ax < 0.75 ? sdBrainstem(p) : 1.0;

    float dPituitary = (ax < 0.20 && p.y < -0.20 && p.y > -0.75 && p.z > 0.0 && p.z < 0.45)
      ? smin(
          sdCapsule(p, vec3(0.0, -0.34, 0.18), vec3(0.0, -0.54, 0.24), 0.026),
          sdEllipsoid(p, vec3(0.0, -0.58, 0.25), vec3(0.09, 0.065, 0.085)),
          0.025
        )
      : 1.0;
    float dOpticChiasm = (ax < 0.24 && abs(p.y + 0.34) < 0.16 && abs(p.z - 0.36) < 0.18)
      ? sdEllipsoid(p, vec3(0.0, -0.34, 0.36), vec3(0.14, 0.038, 0.065))
      : 1.0;
    float dDiencephalonBridge = sdEllipsoid(p, vec3(0.0, -0.14, -0.12), vec3(0.26, 0.26, 0.34));

    // Use dHemiOuter for the outer cut silhouette so the midline interhemispheric fissure is filled
    // with crisp CSF + Falx Cerebri instead of letting the 3D medial wall peek through!
    float dCerebUnion = smin(dHemiOuter, dCC, 0.03);
    dCerebUnion = smin(dCerebUnion, dDiencephalonBridge, 0.05);
    dCerebUnion = smin(dCerebUnion, dOpticChiasm, 0.02);
    dCerebUnion = smin(dCerebUnion, dPituitary, 0.02);

    float dHindbrain = smin(dStem, dCereb, 0.045);
    float dBrain = smin(dCerebUnion, dHindbrain, 0.04);

    // Transparent outside brain silhouette
    if (dBrain > 0.008) {
      gl_FragColor = vec4(0.0);
      return;
    }

    // Determine dominant anatomical compartment
    float isCerebellum = smoothstep(0.02, -0.02, dCereb) * smoothstep(-0.02, 0.05, dCerebrumBase);
    float isBrainstem = smoothstep(0.02, -0.02, dStem) * (1.0 - isCerebellum) * smoothstep(-0.08, 0.08, dCerebrumBase);
    float isCerebrum = clamp(1.0 - isCerebellum - isBrainstem, 0.0, 1.0);

    // Subtle 7T biological tissue micro-texture & fine radiological grain
    float fineTex = tsNoise(p * 19.0) * 0.72 + (fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453) * 2.0 - 1.0) * 0.22;
    float pialRim = smoothstep(-0.035, -0.002, dBrain);

    // =========================================================================
    // A. CEREBRAL HEMISPHERES: 7T Tightly-Packed Gyri, Hairline Sulci, Cortical Ribbon & White Matter
    // =========================================================================
    float surfDepthOuter = max(0.0, -dHemiOuter);
    float surfDepthMedial = max(0.0, dMedial);

    // 1.0 when cutting ACROSS midline (Axial/Coronal/Oblique); 0.0 when slicing PARALLEL to midline (Sagittal)
    // so midline Sagittal reveals the full folded medial cortex (Cingulate, Precuneus, Cuneus, Calcarine)!
    float crossMidline = smoothstep(0.92, 0.45, abs(uSliceNormal.x));

    // Protect central midline bridge (Corpus Callosum / Diencephalon) from medial fissure
    float ccProtect = smoothstep(0.14, -0.03, dCC);
    float dienProtect = smoothstep(0.14, -0.04, dDiencephalonBridge);
    float centralProtect = clamp(max(ccProtect, dienProtect), 0.0, 1.0);

    // Interhemispheric Longitudinal Fissure CSF & Hairline Falx Cerebri (only when cutting across midline)
    float inLongFissure = smoothstep(0.034, 0.016, ax) * (1.0 - centralProtect) * crossMidline * isCerebrum;
    float falxLine = smoothstep(0.009, 0.003, ax) * inLongFissure;

    float medWallDepth = mix(surfDepthOuter, min(surfDepthOuter, surfDepthMedial), crossMidline);
    float surfDepth = mix(medWallDepth, surfDepthOuter, centralProtect);

    // 1. Organic Major Anatomical Fissures (wavy Sylvian, Central, Parieto-Occipital, Calcarine, Cingulate)
    float insulaCurveX = 0.855 - 0.14 * ((p.z - 0.14) * (p.z - 0.14)) + 0.018 * sin(p.z * 22.0 + p.y * 12.0);
    float sylWave = 0.042 * tsNoise(p * 3.4 + vec3(2.1, -1.7, 0.9));
    float ySyl = -0.10 - 0.25 * nz + max(0.0, -0.20 - nz) * 0.72 + sylWave;
    float sylZWin = smoothstep(-0.52, -0.28, nz) * smoothstep(0.68, 0.38, nz);
    float sylDistY = abs(ny - ySyl);
    // Narrow organic Sylvian slit (no straight synthetic bars!)
    float sylStemCsf = smoothstep(0.022, 0.006, sylDistY) * sylZWin * smoothstep(insulaCurveX - 0.01, insulaCurveX + 0.06, ax);
    float sylStemGm  = smoothstep(0.068, 0.022, sylDistY) * sylZWin * smoothstep(insulaCurveX - 0.03, insulaCurveX + 0.05, ax);

    // Curved Insular Cistern wrapping organically around the folded Insular Cortex
    float insWinY = smoothstep(-0.30, -0.14, p.y) * smoothstep(0.26, 0.12, p.y);
    float insWinZ = smoothstep(-0.32, -0.10, p.z) * smoothstep(0.58, 0.36, p.z);
    float insWin = insWinY * insWinZ;
    float dInsCistern = abs(ax - (insulaCurveX + 0.032));
    float insCisternCsf = smoothstep(0.018, 0.005, dInsCistern) * insWin;
    float insOpercGm    = smoothstep(0.064, 0.020, dInsCistern) * insWin;

    // Central Sulcus (Rolando), Parieto-Occipital, Calcarine, and Cingulate Sulci
    float zCen = -0.06 + (0.65 - ny) * 0.32 + 0.025 * sylWave;
    float dCen = abs(nz - zCen);
    float cenWin = smoothstep(0.08, 0.24, ny) * smoothstep(0.12, 0.34, lat) * smoothstep(0.36, 0.04, surfDepthOuter);
    float cenCsf = smoothstep(0.022, 0.006, dCen) * cenWin;
    float cenGm  = smoothstep(0.068, 0.022, dCen) * cenWin;

    float zPO = -0.62 + (0.50 - ny) * 0.18 + 0.025 * sylWave;
    float dPO = abs(nz - zPO);
    float poWin = smoothstep(-0.04, 0.20, ny) * smoothstep(0.42, 0.04, surfDepth);
    float poCsf = smoothstep(0.022, 0.006, dPO) * poWin;
    float poGm  = smoothstep(0.072, 0.024, dPO) * poWin;

    float dCalc = abs(ny - (-0.08 - 0.12 * (nz + 0.70) + 0.02 * sylWave));
    float calcWin = smoothstep(-0.40, -0.56, nz) * smoothstep(0.42, 0.06, ax);
    float calcCsf = smoothstep(0.022, 0.006, dCalc) * calcWin;
    float calcGm  = smoothstep(0.070, 0.024, dCalc) * calcWin;

    // Cingulate Sulcus curving cleanly ~0.24 above the Corpus Callosum arch!
    float cingY = 0.68 - 0.30 * ((p.z - 0.08) * (p.z - 0.08)) + 0.02 * sylWave;
    float dCing = abs(p.y - cingY);
    float cingWin = smoothstep(-0.66, -0.44, p.z) * smoothstep(1.18, 0.88, p.z) * smoothstep(0.42, 0.06, ax);
    float cingCsf = smoothstep(0.022, 0.005, dCing) * cingWin;
    float cingGm  = smoothstep(0.068, 0.022, dCing) * cingWin;

    // Callosal Sulcus (hairline CSF groove directly hugging superior edge of Corpus Callosum!)
    float callosalSulcus = smoothstep(0.032, 0.006, abs(dCC - 0.018)) * smoothstep(0.28, 0.44, p.y) * smoothstep(0.32, 0.06, ax);

    // 2. 7T Tightly-Packed Gyri, Hairline Winding CSF Sulcal Slits & Continuous 3.5 mm Cortical Gray Ribbon!
    // Deeper penetration (0.44 CSF / 0.56 GM) fills lobes with rich branching white-matter fingers & packed gyri!
    float sagBoost = (1.0 - crossMidline) * smoothstep(0.32, 0.04, ax);
    float mantleCsfDepth = mix(smoothstep(0.44, 0.05, surfDepth), 0.78, sagBoost * 0.55) * (1.0 - centralProtect * 0.94);
    float mantleGmDepth  = mix(smoothstep(0.56, 0.10, surfDepth), 0.88, sagBoost * 0.55) * (1.0 - centralProtect * 0.92);

    float foldCsf = 0.0;
    float foldGm = 0.0;
    if (isCerebrum > 0.01 && mantleGmDepth > 0.01) {
      vec2 ff = evalCorticalFoldField(p);
      // Hairline winding dark CSF sulcal slits (tightly packed gyri)
      float csfWidth = 0.072 * mantleCsfDepth;
      float csf1 = smoothstep(csfWidth + 0.020, max(csfWidth - 0.024, 0.0), ff.x) * smoothstep(0.04, 0.22, mantleCsfDepth);
      float csf2 = smoothstep(0.052 * mantleCsfDepth + 0.016, 0.0, ff.y) * smoothstep(0.30, 0.68, mantleCsfDepth) * 0.80;
      foldCsf = max(csf1, csf2);

      // Continuous uniform Cortical Gray-Matter Ribbon hugging BOTH walls + rounded fundus of every sulcus!
      float gmWidth = 0.245 * smoothstep(0.02, 0.32, mantleGmDepth);
      float gm1 = smoothstep(gmWidth + 0.038, max(gmWidth - 0.034, 0.0), ff.x) * smoothstep(0.02, 0.16, mantleGmDepth);
      float gm2 = smoothstep(0.165 * mantleGmDepth + 0.032, 0.0, ff.y) * smoothstep(0.22, 0.58, mantleGmDepth) * 0.88;
      foldGm = max(gm1, gm2);
    }

    // Outer & medial pial Cortical Gray-Matter Ribbon (~3.5-4.5 mm uniform thickness)
    float ribbonThick = 0.064 + 0.007 * fineTex;
    float outerRibbonGm = smoothstep(ribbonThick + 0.016, ribbonThick - 0.014, surfDepth);

    // Combine CSF sulci & cortical gray ribbon cleanly
    float majorCsf = max(max(sylStemCsf, insCisternCsf), max(max(cenCsf, poCsf), max(max(calcCsf, cingCsf), callosalSulcus)));
    float majorGm  = max(max(sylStemGm,  insOpercGm),    max(max(cenGm,  poGm),  max(calcGm,  cingGm)));

    float csfSulcus = clamp(max(max(foldCsf, majorCsf), inLongFissure), 0.0, 1.0) * isCerebrum;
    float corticalGm = clamp(max(max(outerRibbonGm, foldGm), majorGm), 0.0, 1.0);
    // Everywhere inside the cortical ribbon is BRIGHT LUMINOUS WHITE MATTER (Centrum Semiovale + gyral fingers)!
    float wmMask = clamp(1.0 - corticalGm, 0.0, 1.0);

    // Corona radiata / centrum semiovale subtle radial white-matter fiber anisotropy
    vec3 radDir = p / max(length(p), 1e-4);
    float radFibers = isCerebrum > 0.01 ? (tsNoise(radDir * 8.5 + p * 3.0) * 0.5 + 0.5) : 0.5;
    float tractBoost = radFibers * 0.26;

    // 3. Corpus Callosum & Fornix (brightest dense commissural white matter)
    float ccMask = smoothstep(0.020, -0.020, dCC);
    vec3 qSym = vec3(ax, p.y, p.z);
    float dFornix = smin(
      sdCapsule(qSym, vec3(0.40, -0.14, -0.58), vec3(0.055, 0.22, -0.14), 0.036),
      sdCapsule(qSym, vec3(0.055, 0.22, -0.14), vec3(0.048, -0.32, 0.08), 0.032),
      0.04
    );
    float fornixMask = smoothstep(0.018, -0.016, dFornix);
    wmMask = max(wmMask, max(ccMask, fornixMask));
    tractBoost = max(tractBoost, ccMask * 0.96 + fornixMask * 0.78);
    csfSulcus *= (1.0 - max(ccMask, fornixMask));

    // 4. Deep Gray-Matter Nuclei & Internal Capsule V-Chevron (7T Axial & Coronal signature!)
    // Thalamus: paired smooth ovoids flanking 3rd ventricle (also visible on sagittal midline wall!)
    float dThal = sdEllipsoid(qSym, vec3(0.22, 0.00, -0.18), vec3(0.175, 0.165, 0.285));
    float thalMask = smoothstep(0.022, -0.020, dThal);
    float thalLamina = thalMask * exp(-((ax - 0.21) * (ax - 0.21)) / 0.0005) * 0.25;

    // Midline Sagittal lateral-wall Thalamus (soft gray medial thalamic wall visible through 3rd ventricle cavity)
    float sagThalWall = (1.0 - crossMidline) * smoothstep(0.12, 0.02, ax) *
                        smoothstep(0.025, -0.025, sdEllipsoid(p, vec3(0.0, -0.02, -0.16), vec3(0.15, 0.18, 0.30)));

    // Caudate Nucleus (Head bulging into frontal horn + slender Body arching over thalamus)
    float dCaudHead = sdEllipsoid(qSym, vec3(0.23, 0.09, 0.60), vec3(0.105, 0.165, 0.215));
    float dCaudBody = sdEllipCapsule(qSym, vec3(0.24, 0.23, 0.44), vec3(0.28, 0.27, -0.34), vec3(0.052, 0.058, 0.07));
    float dNAc = sdEllipsoid(qSym, vec3(0.24, -0.10, 0.54), vec3(0.095, 0.085, 0.125));
    float dCaud = smin(smin(dCaudHead, dCaudBody, 0.04), dNAc, 0.04);
    float caudMask = smoothstep(0.020, -0.018, dCaud);

    // Putamen (outer convex darker-gray lentiform shell) & Globus Pallidus (inner paler triangular wedge)
    vec3 pPut = qSym - vec3(0.61, 0.00, 0.14);
    pPut.x += 0.14 * (pPut.z * pPut.z);
    float dPutamen = sdEllipsoid(pPut, vec3(0.0), vec3(0.125, 0.215, 0.335));
    float putMask = smoothstep(0.020, -0.018, dPutamen);

    float dGP = sdEllipsoid(qSym, vec3(0.46, -0.02, 0.13), vec3(0.098, 0.150, 0.205));
    float gpMask = smoothstep(0.018, -0.016, dGP) * (1.0 - putMask * 0.78);

    // Claustrum: curved hair-thin gray-matter lamina between External Capsule and Extreme Capsule
    float claustrumX = insulaCurveX - 0.085;
    float dClaustrum = abs(ax - claustrumX) - 0.011;
    float claustrumWin = smoothstep(-0.24, -0.08, p.y) * smoothstep(0.22, 0.08, p.y) *
                         smoothstep(-0.22, 0.0, p.z) * smoothstep(0.50, 0.30, p.z);
    float claustrumMask = smoothstep(0.014, -0.005, dClaustrum) * claustrumWin;

    // Folded Insular Cortex lining the medial wall of the curved Sylvian/Insular cistern
    float dInsula = abs(ax - (insulaCurveX - 0.015)) - 0.024;
    float insulaMask = smoothstep(0.016, -0.010, dInsula) * insWin;

    // Hippocampus (Ammon's horn spiral in medial temporal lobe) & Amygdala
    float dHippo = sdEllipCapsule(qSym, vec3(0.52, -0.45, -0.02), vec3(0.42, -0.20, -0.60), vec3(0.095, 0.075, 0.11));
    float hippoMask = smoothstep(0.020, -0.018, dHippo);
    float hippoSpiral = hippoMask * smoothstep(0.65, 0.96, sin((ax - 0.48) * 44.0 + (p.y + 0.36) * 34.0)) * 0.35;

    float dAmyg = sdEllipsoid(qSym, vec3(0.49, -0.45, 0.23), vec3(0.125, 0.115, 0.135));
    float amygMask = smoothstep(0.020, -0.018, dAmyg);

    // Hypothalamus & Mammillary Bodies
    float dHypo = sdEllipsoid(qSym, vec3(0.09, -0.26, 0.12), vec3(0.09, 0.11, 0.16));
    float dMamm = length(qSym - vec3(0.055, -0.34, 0.04)) - 0.048;
    float hypoMask = smoothstep(0.020, -0.018, smin(dHypo, dMamm, 0.03));

    // Combine Deep Gray-Matter Mask & Myelination Brightness (Putamen/Caudate darker, Thalamus mid, GP paler)
    float deepMask = 0.0;
    float deepMyelin = 0.12;
    deepMask = max(deepMask, caudMask);
    deepMask = max(deepMask, putMask);
    deepMask = max(deepMask, claustrumMask * 0.85);
    deepMask = max(deepMask, insulaMask);
    deepMask = max(deepMask, hippoMask);
    deepMask = max(deepMask, amygMask);
    deepMask = max(deepMask, hypoMask * 0.9);
    float effThal = max(thalMask, sagThalWall);
    if (effThal > 0.01) {
      deepMyelin = mix(deepMyelin, 0.44 + thalLamina, effThal);
      deepMask = max(deepMask, effThal);
    }
    if (gpMask > 0.01) {
      deepMyelin = mix(deepMyelin, 0.78, gpMask);
      deepMask = max(deepMask, gpMask);
    }
    deepMyelin = mix(deepMyelin, 0.56, hippoSpiral);

    // Bright Internal Capsule V-chevron cleanly between Thalamus/Caudate & Putamen/GP!
    float icZone = smoothstep(0.16, 0.30, ax) * smoothstep(0.56, 0.38, ax) *
                   smoothstep(-0.34, -0.10, p.y) * smoothstep(0.32, 0.10, p.y) *
                   smoothstep(-0.48, -0.20, p.z) * smoothstep(0.68, 0.38, p.z) *
                   (1.0 - deepMask);
    tractBoost = max(tractBoost, icZone * 0.92);
    wmMask = max(wmMask, icZone);

    // Keep deep nuclei & internal capsule free from accidental cortical sulcal noise
    float subcortZone = smoothstep(0.84, 0.62, ax) * smoothstep(-0.56, -0.34, p.y) * smoothstep(0.36, 0.18, p.y) *
                        smoothstep(-0.68, -0.44, p.z) * smoothstep(0.84, 0.58, p.z);
    csfSulcus *= (1.0 - max(subcortZone * (1.0 - inLongFissure), deepMask * 0.92));

    // 5. Ventricular System (crisp CSF cavities overriding tissue!)
    vec2 vent = sdVentricles(p);
    float csfVent = smoothstep(0.015, -0.015, vent.x);
    // On midline sagittal, also show the subtle dark pocket directly beneath the Corpus Callosum arch
    float sagUnderCC = (1.0 - crossMidline) * smoothstep(0.10, 0.02, ax) *
                       smoothstep(0.03, -0.02, sdEllipsoid(p, vec3(0.0, 0.24, 0.16), vec3(0.12, 0.11, 0.42))) *
                       (1.0 - ccMask) * (1.0 - fornixMask);
    csfVent = max(csfVent, sagUnderCC * 0.72);
    float septumMem = vent.y * smoothstep(0.020, 0.008, abs(p.x)) * (1.0 - smoothstep(0.06, -0.02, dCC)) * crossMidline;

    // =========================================================================
    // B. CEREBELLUM: Iconic "Arbor Vitae" Branching White-Matter Tree & Fine Folia!
    // =========================================================================
    float cerebWm = 0.0;
    float cerebCsf = 0.0;
    float cerebDeep = 0.0;
    if (isCerebellum > 0.01) {
      vec3 qc = p - vec3(0.0, -1.02, -1.22);
      vec3 hilum = p - vec3(0.0, -1.04, -0.92);
      float hDist = length(vec3(hilum.x * 0.55, hilum.y * 1.15, hilum.z * 0.95));
      float fanAngle = atan(hilum.y, -hilum.z);

      float mainBranches = 0.5 + 0.5 * cos(fanAngle * 7.0 + 0.35 * tsNoise(qc * 3.8));
      float subBranches = 0.5 + 0.5 * cos(fanAngle * 24.0 + hDist * 10.5 + 0.55 * tsNoise(qc * 5.6));
      float polar = atan(qc.y + 0.05, length(vec2(qc.x * 0.72, qc.z + 0.12)));
      float fineFolia = 0.5 + 0.5 * sin(polar * 58.0 + tsNoise(qc * 4.2) * 1.4);

      float depthInCereb = max(0.0, -dCereb);
      // Slender branching Arbor Vitae white-matter tree enveloped by crisp gray cerebellar cortex!
      float coreTree = smoothstep(0.20, 0.06, hDist);
      float primaryArm = smoothstep(0.68, 0.92, mainBranches) * smoothstep(0.08, 0.24, depthInCereb) * smoothstep(0.66, 0.18, hDist);
      float secondaryArm = smoothstep(0.74, 0.95, subBranches) * smoothstep(0.05, 0.15, depthInCereb);
      cerebWm = clamp(max(coreTree, max(primaryArm * 0.96, secondaryArm * 0.78)), 0.0, 1.0);

      // Hairline dark CSF cerebellar fissures & folial clefts
      float outerFolialZone = smoothstep(0.26, 0.02, depthInCereb);
      float mainFissure = smoothstep(0.86, 0.985, 1.0 - mainBranches) * smoothstep(0.36, 0.04, depthInCereb);
      float fineFissure = smoothstep(0.84, 0.985, 1.0 - fineFolia) * outerFolialZone;
      cerebCsf = clamp(max(mainFissure * 0.90, fineFissure * 0.70), 0.0, 1.0);
      cerebWm *= (1.0 - cerebCsf);

      vec3 qDent = vec3(ax - 0.32, p.y + 1.04, p.z + 1.05);
      float dentWave = 0.015 * sin(atan(qDent.y, qDent.z) * 7.0);
      float dDentRing = abs(length(qDent * vec3(1.1, 1.3, 1.0)) - (0.095 + dentWave)) - 0.018;
      cerebDeep = smoothstep(0.014, -0.010, dDentRing) * smoothstep(-0.08, 0.02, qDent.z);
    }

    // =========================================================================
    // C. BRAINSTEM: Midbrain (Substantia Nigra, Red Nuclei, Peduncles), Pons & Medulla
    // =========================================================================
    float stemWm = 0.58;
    float stemDarkNuc = 0.0;
    float stemDeep = 0.0;
    float stemTract = 0.0;
    if (isBrainstem > 0.01) {
      float t = clamp((p.y + 2.10) / 1.72, 0.0, 1.0);
      float ponsEnv = exp(-((t - 0.56) * (t - 0.56)) / 0.030);
      float curveZ = -0.34 - (1.0 - t) * 0.22 + ponsEnv * 0.08;
      vec3 qb = vec3(ax, p.y, p.z - curveZ);

      float midWin = smoothstep(0.66, 0.78, t);
      float dPeduncle = sdEllipsoid(qb, vec3(0.24, -0.58, 0.14), vec3(0.14, 0.18, 0.11));
      float pedMask = smoothstep(0.025, -0.02, dPeduncle) * midWin;
      float dSN = sdEllipsoid(qb, vec3(0.19, -0.59, 0.03), vec3(0.12, 0.14, 0.042));
      float snMask = smoothstep(0.020, -0.016, dSN) * midWin;
      float dRed = sdEllipsoid(qb, vec3(0.105, -0.56, -0.06), vec3(0.068, 0.095, 0.068));
      float redMask = smoothstep(0.018, -0.015, dRed) * midWin;

      float ponsStripes = 0.5 + 0.5 * sin(p.y * 58.0 + tsNoise(p * 8.0) * 1.2);
      float antPonsZone = ponsEnv * smoothstep(-0.08, 0.16, qb.z);

      float medWin = smoothstep(0.42, 0.30, t);
      float dPyr = sdEllipsoid(qb, vec3(0.075, -1.72, 0.13), vec3(0.065, 0.26, 0.065));
      float pyrMask = smoothstep(0.02, -0.015, dPyr) * medWin;
      float dOlive = sdEllipsoid(qb, vec3(0.15, -1.66, 0.04), vec3(0.052, 0.13, 0.058));
      float oliveMask = smoothstep(0.018, -0.015, dOlive) * medWin;

      stemWm = 0.52 + 0.32 * pedMask + 0.28 * antPonsZone * (0.45 + 0.55 * ponsStripes) + 0.34 * pyrMask;
      stemWm = clamp(stemWm, 0.0, 1.0);
      stemTract = clamp(pedMask * 0.8 + antPonsZone * 0.6 + pyrMask * 0.75, 0.0, 1.0);
      stemDarkNuc = clamp(max(snMask, redMask * 0.72), 0.0, 1.0);
      stemDeep = clamp(oliveMask * 0.85, 0.0, 1.0);
    }

    // =========================================================================
    // D. BLEND COMPARTMENTS & MAP TO CLINICAL T1 / T2 / ANATOMICAL CRYO CONTRAST
    // =========================================================================
    float finalWm = wmMask * isCerebrum + cerebWm * isCerebellum + stemWm * isBrainstem;
    float finalCsf = clamp(max(csfSulcus * isCerebrum + cerebCsf * isCerebellum, csfVent), 0.0, 1.0);
    // Keep thin septum pellucidum membrane crisp inside frontal horns
    finalCsf *= (1.0 - septumMem * 0.88);
    finalWm = mix(finalWm, 0.68, septumMem * 0.85);
    // Hairline Falx Cerebri dividing the midline CSF fissure cleanly
    finalCsf *= (1.0 - falxLine * 0.55);

    float finalDeepMask = clamp(deepMask * isCerebrum + cerebDeep * isCerebellum + stemDeep * isBrainstem, 0.0, 1.0);
    finalDeepMask *= (1.0 - finalCsf);
    float finalDeepMyelin = mix(deepMyelin, 0.38, isCerebellum + isBrainstem);
    float finalTract = clamp(tractBoost * isCerebrum + cerebWm * 0.82 * isCerebellum + stemTract * isBrainstem, 0.0, 1.0);
    float finalDarkNuc = stemDarkNuc * isBrainstem * (1.0 - finalCsf);

    vec3 col = mapContrastColor(
      clamp(finalWm, 0.0, 1.0),
      1.0 - clamp(finalWm, 0.0, 1.0),
      vec2(finalDeepMask, finalDeepMyelin),
      finalCsf,
      finalDarkNuc,
      finalTract,
      fineTex,
      max(pialRim, falxLine * 0.85)
    );

    // Subtle crisp outer cut-edge definition line so sliced 3D shell meets MRI cap cleanly
    float edgeHighlight = smoothstep(-0.018, -0.002, dBrain);
    vec3 rimTint = uContrast == 2 ? vec3(0.45, 0.22, 0.20) : vec3(0.42, 0.56, 0.68);
    col = mix(col, rimTint, edgeHighlight * 0.16);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Subtle surgical-grade plane reticle ring around the brain indicating cut plane orientation
const FRAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAME_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uAccent;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    float r = length(vUv);
    // Outer thin medical-grade calibration ring at r ≈ 0.86 (outside brain silhouette)
    float ringDist = abs(r - 0.86);
    float ring = smoothstep(0.0075, 0.0018, ringDist);

    // Subtle degree tick marks every 15 degrees around the ring
    float ang = atan(vUv.y, vUv.x);
    float tick15 = abs(fract(ang / 0.26179938 + 0.5) - 0.5) * 0.26179938 * r;
    float majorTick = abs(fract(ang / 1.5707963 + 0.5) - 0.5) * 1.5707963 * r;
    float tickBand = smoothstep(0.835, 0.840, r) * smoothstep(0.892, 0.886, r);
    float majorBand = smoothstep(0.815, 0.820, r) * smoothstep(0.910, 0.904, r);
    float ticks = smoothstep(0.0045, 0.0012, tick15) * tickBand * 0.55 +
                  smoothstep(0.0065, 0.0018, majorTick) * majorBand * 0.95;

    // Very faint glass plane sheen inside ring (kept ultra-subtle so it never fogs the 3D brain)
    float planeWash = smoothstep(0.865, 0.845, r) * 0.032;

    float alpha = (ring * 0.52 + ticks * 0.55 + planeWash) * uOpacity;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uAccent, alpha);
  }
`;

const CAP_DISPLAY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CAP_DISPLAY_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uSliceTex;
  varying vec2 vUv;
  void main() {
    vec4 tex = texture2D(uSliceTex, vUv);
    if (tex.a < 0.5) discard;
    gl_FragColor = vec4(tex.rgb, 1.0);
  }
`;

export class MriSlicePlane {
  public readonly root = new THREE.Group();
  public readonly capMesh: THREE.Mesh;
  public readonly frameMesh: THREE.Mesh;

  private readonly capDisplayMat: THREE.ShaderMaterial;
  private readonly bakeMat: THREE.ShaderMaterial;
  private readonly bakeScene = new THREE.Scene();
  private readonly bakeCam = new THREE.OrthographicCamera(-2.8, 2.8, 2.8, -2.8, -1, 1);
  private readonly bakeQuad: THREE.Mesh;
  private readonly frameMat: THREE.ShaderMaterial;
  private readonly capToBrain = new THREE.Matrix4();
  private sliceRT: THREE.WebGLRenderTarget | null = null;
  private lastBakedKey = '';

  constructor() {
    this.root.name = 'MriCrossSection';
    this.root.visible = false;

    this.bakeMat = new THREE.ShaderMaterial({
      uniforms: {
        uCapToBrain: { value: this.capToBrain },
        uContrast: { value: 0 },
        uSliceNormal: { value: new THREE.Vector3(0, 1, 0) },
      },
      vertexShader: MRI_VERT,
      fragmentShader: MRI_FRAG,
      transparent: false,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6, 1, 1), this.bakeMat);
    this.bakeScene.add(this.bakeQuad);

    const capGeo = new THREE.PlaneGeometry(5.6, 5.6, 1, 1);
    this.capDisplayMat = new THREE.ShaderMaterial({
      uniforms: {
        uSliceTex: { value: null },
      },
      vertexShader: CAP_DISPLAY_VERT,
      fragmentShader: CAP_DISPLAY_FRAG,
      transparent: false,
      depthTest: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    this.capMesh = new THREE.Mesh(capGeo, this.capDisplayMat);
    this.capMesh.name = 'MriSliceCap';
    this.capMesh.frustumCulled = false;

    const frameGeo = new THREE.PlaneGeometry(5.8, 5.8, 1, 1);
    this.frameMat = new THREE.ShaderMaterial({
      uniforms: {
        uAccent: { value: new THREE.Color('#7dd3fc') },
        uOpacity: { value: 0.72 },
      },
      vertexShader: FRAME_VERT,
      fragmentShader: FRAME_FRAG,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.frameMesh = new THREE.Mesh(frameGeo, this.frameMat);
    this.frameMesh.name = 'MriSliceFrame';
    this.frameMesh.renderOrder = 25;
    this.frameMesh.frustumCulled = false;

    this.root.add(this.capMesh, this.frameMesh);
  }

  private ensureRenderTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    if (this.sliceRT) return this.sliceRT;
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const size = coarse ? 768 : 1024;
    const halfFloat =
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float'));
    this.sliceRT = new THREE.WebGLRenderTarget(size, size, {
      type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.capDisplayMat.uniforms.uSliceTex.value = this.sliceRT.texture;
    return this.sliceRT;
  }

  /**
   * Synchronizes the MRI cross-section mesh transform, cached slice texture (re-baked ONLY
   * when slice parameters actually change), and the world-space clipping plane.
   */
  public update(
    state: SliceState,
    brainMatrixWorld: THREE.Matrix4,
    clipPlaneOut: THREE.Plane,
    renderer: THREE.WebGLRenderer
  ): void {
    this.root.visible = state.enabled;
    if (!state.enabled) return;

    // Unsigned normal defines slider direction; viewNormal points from kept half toward cut-away side
    const unsignedNormal = computeSliceNormal({ ...state, flipped: false }, _tmpNormal);
    const localOffset = computeSliceOffsetLocal(state);
    _tmpViewNormal.copy(unsignedNormal);
    if (state.flipped) _tmpViewNormal.negate();

    // Place the cross-section plane in brain-local space, nudged 0.002 along viewNormal to prevent
    // any Z-fighting with clipped interior mesh edges while staying seamlessly flush with the outer cortex.
    const capPos = _tmpPoint.copy(unsignedNormal).multiplyScalar(localOffset).addScaledVector(_tmpViewNormal, 0.002);
    _tmpQuat.setFromUnitVectors(UP_Z, _tmpViewNormal);

    this.root.position.copy(capPos);
    this.root.quaternion.copy(_tmpQuat);
    this.root.updateMatrix();

    // Exact local transform from capMesh vertices to brainRoot local coordinates
    this.capToBrain.compose(capPos, _tmpQuat, _unitScale);
    this.bakeMat.uniforms.uContrast.value = state.contrast === 't1' ? 0 : state.contrast === 't2' ? 1 : 2;
    this.bakeMat.uniforms.uSliceNormal.value.copy(_tmpViewNormal);

    // Re-bake the 1024×1024 MRI cross-section texture ONLY when slice parameters change!
    const stateKey = `${state.preset}|${state.position.toFixed(3)}|${state.azimuth.toFixed(1)}|${state.elevation.toFixed(1)}|${state.flipped ? 1 : 0}|${state.contrast}`;
    if (stateKey !== this.lastBakedKey) {
      const rt = this.ensureRenderTarget(renderer);
      const prevTarget = renderer.getRenderTarget();
      const prevClip = renderer.localClippingEnabled;
      const prevAutoClear = renderer.autoClear;
      renderer.localClippingEnabled = false;
      renderer.autoClear = true;
      renderer.setRenderTarget(rt);
      renderer.render(this.bakeScene, this.bakeCam);
      renderer.setRenderTarget(prevTarget);
      renderer.localClippingEnabled = prevClip;
      renderer.autoClear = prevAutoClear;
      this.lastBakedKey = stateKey;
    }

    // Accent ring color harmonizes with the chosen diagnostic contrast mode
    if (state.contrast === 't1') this.frameMat.uniforms.uAccent.value.set('#7dd3fc');
    else if (state.contrast === 't2') this.frameMat.uniforms.uAccent.value.set('#bae6fd');
    else this.frameMat.uniforms.uAccent.value.set('#f0c896');

    // Compute exact synced world-space clipping plane:
    // Three.js keeps points where dot(worldP, clipNormal) + clipConstant >= 0.
    // We want to KEEP the side behind viewNormal -> clipNormalLocal = -viewNormal!
    _tmpClipNormal.copy(_tmpViewNormal).negate();
    _tmpPlanePoint.copy(unsignedNormal).multiplyScalar(localOffset);

    const worldPoint = _tmpPlanePoint.applyMatrix4(brainMatrixWorld);
    const worldNormal = _tmpClipNormal.applyMatrix3(_tmpMat3.getNormalMatrix(brainMatrixWorld)).normalize();
    clipPlaneOut.setFromNormalAndCoplanarPoint(worldNormal, worldPoint);
  }

  public dispose(): void {
    this.sliceRT?.dispose();
    this.bakeQuad.geometry.dispose();
    this.bakeMat.dispose();
    this.capMesh.geometry.dispose();
    this.capDisplayMat.dispose();
    this.frameMesh.geometry.dispose();
    this.frameMat.dispose();
  }
}
