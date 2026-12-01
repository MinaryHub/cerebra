import * as THREE from 'three';
import { corticalFold, noise3D } from './noise';

export interface SubcorticalMeshes {
  thalamus: THREE.Group;
  hippocampus: THREE.Group;
  amygdala: THREE.Group;
  nac: THREE.Group;
  hypothalamus: THREE.Group;
  acc: THREE.Group;
  insula: THREE.Group;
  corpusCallosum: THREE.Mesh;
}

/**
 * Generates an anatomically sculpted cerebral hemisphere (side = -1 for Left, +1 for Right)
 * with realistic lobar proportions, Sylvian fissure, central sulcus, temporal lobe bulge,
 * flat medial wall along the longitudinal fissure, and domain-warped cortical gyri/sulci.
 */
const sat = (v: number) => Math.max(0, Math.min(1, v));

/** Muted textbook lobe palette: frontal / parietal / temporal / occipital. */
export const LOBE_COLORS = {
  frontal: new THREE.Color('#5d86e8'),
  parietal: new THREE.Color('#e3b84f'),
  temporal: new THREE.Color('#4fb886'),
  occipital: new THREE.Color('#d8667c'),
} as const;

export function createHemisphereGeometry(side: -1 | 1, widthSegments = 288, heightSegments = 216): THREE.BufferGeometry {
  // Dense tessellation so narrow sulci read as real grooves rather than soft dents.
  // (A coarse copy of the same surface is used as an invisible ray-picking proxy.)
  const geo = new THREE.SphereGeometry(1, widthSegments, heightSegments);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const lobeColors = new Float32Array(count * 3);
  const depths = new Float32Array(count);
  const carves = new Float32Array(count);

  const v = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;

    // Medial/lateral parameter relative to this hemisphere
    // lat > 0 is lateral convexity; lat < 0 is medial wall facing midline
    const lat = nx * side;

    // 1. Base asymmetric human brain envelope
    // Map unit sphere -> hemisphere shape
    let x = nx;
    let y = ny;
    let z = nz;

    // Flatten medial wall cleanly against longitudinal fissure
    if (lat < 0) {
      // Compress medial side tightly toward midline (x ≈ 0.045 * side)
      const medialFactor = Math.pow(1 + lat, 0.55); // smooth transition near crown/base
      x = side * (0.042 + 0.16 * (1 - medialFactor) * (1 - Math.abs(lat)));
      // Slight arch recess on inferior medial wall for corpus callosum & brainstem
      if (ny < 0.15 && Math.abs(nz) < 0.58) {
        const arch = Math.exp(-((nz * nz) / 0.24 + ((ny + 0.18) * (ny + 0.18)) / 0.16));
        x += side * arch * 0.14;
      }
    } else {
      // Lateral convexity sculpted by lobe
      x = side * (0.045 + Math.pow(lat, 0.88) * 1.44);
    }

    // Anterior-posterior elongation (+Z frontal, -Z occipital)
    z = nz * 2.12;

    // Superior-inferior height (+Y parietal dome, -Y orbital/temporal base)
    y = ny * 1.34;

    // 2. Lobar sculpting
    // Frontal pole tapering slightly inward and curving downward over orbits
    if (nz > 0.2) {
      const fT = (nz - 0.2) / 0.8;
      x *= 1.0 - 0.22 * fT * fT;
      if (ny < 0) {
        // Concave orbital surface beneath frontal lobe
        y += 0.28 * fT * Math.abs(ny);
      }
    }

    // Occipital pole tapering posteriorly and lifting upward ventrally for cerebellum
    if (nz < -0.2) {
      const oT = (-nz - 0.2) / 0.8;
      x *= 1.0 - 0.26 * oT * oT;
      if (ny < 0.05) {
        // Tentorial notch: lift underside of occipital lobe so cerebellum nests underneath
        const tent = Math.max(0, 0.05 - ny);
        y += 0.62 * oT * tent;
      }
    }

    // Parietal superior-posterior crown fullness
    const parietalDome = Math.exp(-((nz + 0.22) * (nz + 0.22) / 0.42 + (ny - 0.72) * (ny - 0.72) / 0.28));
    y += parietalDome * 0.18;
    if (lat > 0) x += side * parietalDome * 0.08;

    // 3. Temporal Lobe (distinct ventrolateral lobe protruding outward & forward)
    const tempZ = (nz - 0.06) / 0.52;
    const tempY = (ny + 0.42) / 0.36;
    const tempLat = Math.max(0, (lat - 0.22) / 0.78);
    const temporalMask = Math.exp(-(tempZ * tempZ + tempY * tempY)) * tempLat;
    x += side * temporalMask * 0.31;
    y -= temporalMask * 0.22;
    z += temporalMask * 0.2; // temporal pole juts forward under the frontal operculum

    // 4. Anatomical Major Fissures & Sulci
    // Sylvian (Lateral) Fissure: angled diagonal cleft separating frontal/parietal from temporal lobe
    let sylvianIndent = 0;
    if (lat > 0.25 && nz > -0.55 && nz < 0.7) {
      // Deep, open anteriorly (stem between temporal pole and frontal lobe), then the
      // posterior ascending ramus curves up into the parietal lobe
      const yLine = -0.10 - 0.26 * nz + Math.max(0, -0.2 - nz) * 1.1;
      const width = 0.1 + 0.05 * Math.max(0, nz - 0.2);
      const dSyl = (ny - yLine) / width;
      const zT = Math.max(0, Math.min(1, (nz + 0.55) / 1.25));
      const zWindow = Math.pow(Math.sin(zT * Math.PI), 0.6) * (0.75 + 0.25 * zT);
      sylvianIndent = Math.exp(-dSyl * dSyl) * zWindow * Math.min(1, (lat - 0.25) / 0.35);
    }

    // Central Sulcus (Rolando): separates Motor (M1) and Somatosensory (S1) cortices
    let centralIndent = 0;
    if (lat > 0.15 && ny > 0.05) {
      const zLine = -0.06 + (0.65 - ny) * 0.32;
      const dCen = (nz - zLine) / 0.08;
      const yWindow = Math.sin(Math.max(0, Math.min(1, (ny - 0.05) / 0.9)) * Math.PI);
      centralIndent = Math.exp(-dCen * dCen) * yWindow * Math.min(1, (lat - 0.15) / 0.45);
    }

    // Parieto-occipital groove
    let poIndent = 0;
    if (ny > 0.0) {
      const zPO = -0.62 + (0.5 - ny) * 0.18;
      const dPO = (nz - zPO) / 0.09;
      poIndent = Math.exp(-dPO * dPO) * Math.max(0, ny) * 0.55;
    }

    // 4b. Gyral orientation field. Real gyri are not isotropic blobs: frontal and temporal gyri
    // run antero-posteriorly, the pre/postcentral gyri run dorso-ventrally along the central sulcus.
    const zCen = -0.06 + (0.65 - ny) * 0.32;
    const ySyl = -0.10 - 0.26 * nz;
    const zPOl = -0.62 + (0.5 - ny) * 0.18;
    const wTemporal = sat((ySyl - ny) / 0.12) * sat((nz + 0.6) / 0.2);
    const wCentral = Math.exp(-(((nz - zCen) / 0.17) ** 2)) * sat((ny - ySyl) / 0.15);
    const wFrontal = sat((nz - zCen - 0.1) / 0.2) * (1 - wTemporal);
    const sy = 1 + 0.35 * wFrontal + 0.22 * wTemporal - 0.25 * wCentral;
    const sz = 1 - 0.25 * wFrontal - 0.16 * wTemporal + 0.45 * wCentral;

    // 4c. Named secondary sulci on the lateral convexity (shallower than the primary fissures)
    let secondaryIndent = 0;
    if (lat > 0.28) {
      const latW = sat((lat - 0.28) / 0.3);
      const groove = (d: number, width: number) => Math.exp(-((d / width) ** 2));
      // Superior temporal sulcus — parallel to and below the Sylvian fissure
      secondaryIndent += groove(ny - (ySyl - 0.25), 0.06) * wTemporal * sat((0.6 - nz) / 0.3);
      // Superior & inferior frontal sulci — horizontal grooves splitting the frontal gyri
      secondaryIndent += groove(ny - (0.56 - 0.12 * nz), 0.055) * wFrontal * 0.9;
      secondaryIndent += groove(ny - (0.16 - 0.18 * nz), 0.055) * wFrontal * 0.8;
      // Precentral & postcentral sulci — bracketing the motor and sensory strips
      const strip = sat((ny - ySyl - 0.05) / 0.15);
      secondaryIndent += groove(nz - (zCen + 0.15), 0.045) * strip * 0.85;
      secondaryIndent += groove(nz - (zCen - 0.14), 0.045) * strip * 0.75;
      // Intraparietal sulcus — between the superior and inferior parietal lobules
      const parietalZone = sat((zCen - 0.14 - nz) / 0.1) * sat((nz - zPOl) / 0.12);
      secondaryIndent += groove(ny - (0.46 + 0.12 * nz), 0.05) * parietalZone * 0.85;
      secondaryIndent *= latW;
    }

    // 5. Realistic Gyri & Sulci Convolution via Smooth Domain-Warped 3D Folding
    const foldVal = corticalFold(
      x * 1.05 + side * 0.17,
      y * 1.05 * sy,
      z * 1.05 * sz
    );
    const medialDamp = lat < 0.04 ? 0.28 : 1.0;

    const sulcusCarve =
      (foldVal - 0.7) * 0.15 * medialDamp -
      sylvianIndent * 0.24 -
      centralIndent * 0.07 -
      poIndent * 0.05 -
      secondaryIndent * 0.045;

    // Carving is applied in a second pass along the true normal of this base shape
    carves[i] = sulcusCarve;
    pos.setXYZ(i, x, y, z);

    // Encode anatomical curvature / ambient occlusion in vertex color
    const depth = Math.max(
      0,
      Math.min(1, foldVal - sylvianIndent * 0.75 - centralIndent * 0.45 - secondaryIndent * 0.4 - poIndent * 0.3)
    );
    depths[i] = depth;

    // Lobe membership (boundaries follow the fissures above)
    const lobe =
      nz < zPOl
        ? LOBE_COLORS.occipital
        : ny < ySyl && nz > -0.6
          ? LOBE_COLORS.temporal
          : nz > zCen
            ? LOBE_COLORS.frontal
            : LOBE_COLORS.parietal;
    lobeColors[i * 3] = lobe.r;
    lobeColors[i * 3 + 1] = lobe.g;
    lobeColors[i * 3 + 2] = lobe.b;
  }

  // Pass 2: displace along the base surface normal (an approximate radial direction sheared
  // the sulcal walls into plate-like ledges). Normals are welded across the sphere seam so
  // duplicate seam vertices move identically and no crack opens.
  const canon = weldMap(geo);
  // A distance field creases where a point is equidistant from two sulci (the gyral crest);
  // two rounds of mesh smoothing on the displacement round those crests off.
  const smoothCarves = smoothScalar(geo, canon, carves, 2);
  carves.set(smoothCarves);
  depths.set(smoothScalar(geo, canon, depths, 1));
  geo.computeVertexNormals();
  weldNormals(geo, canon);
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < count; i++) {
    const c = carves[i] * (nrm.getX(i) * side < 0 ? 0.6 : 1); // shallower on the medial wall
    let x = pos.getX(i) + nrm.getX(i) * c;
    const y = pos.getY(i) + nrm.getY(i) * c;
    const z = pos.getZ(i) + nrm.getZ(i) * c;
    // Keep hemispheres cleanly separated across the longitudinal fissure
    if (side === 1 && x < 0.028) x = 0.028;
    if (side === -1 && x > -0.028) x = -0.028;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  weldNormals(geo, canon);

  // Baked cavity occlusion from the actual mesh: crevices, fissures and the gaps between lobes
  // darken in proportion to how deeply they are recessed (not just where the fold noise says).
  const cavity = computeCavity(geo, 5);
  for (let i = 0; i < count; i++) {
    const ao = Math.max(0.25, Math.min(1, 1 - cavity[i] * 1.6));
    // Crevice shading: sqrt keeps crowns and walls bright and confines the darkness to a thin
    // line at the sulcal floor — how tightly packed gyri look on a real brain.
    const depth = Math.sqrt(depths[i]) * ao;
    colors[i * 3] = 0.18 + depth * 0.72;
    colors[i * 3 + 1] = 0.24 + depth * 0.7;
    colors[i * 3 + 2] = 0.34 + depth * 0.62;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('lobeColor', new THREE.BufferAttribute(lobeColors, 3));
  return geo;
}

/**
 * Per-vertex concavity ("cavity map") of an indexed mesh: the umbrella-Laplacian (mean of the
 * neighbours minus the vertex) projected on the normal and normalised by local edge length.
 * Positive = recessed. Seam / pole duplicates are welded by position so the seam leaves no line.
 * `blur` rounds of neighbour averaging widen fine crevice values into soft occlusion.
 */
/** Canonical vertex id per vertex: duplicates sharing a position (sphere seam / poles) map to one. */
function weldMap(geo: THREE.BufferGeometry): Int32Array {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const canon = new Int32Array(n);
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    const c = seen.get(key);
    if (c === undefined) {
      seen.set(key, i);
      canon[i] = i;
    } else {
      canon[i] = c;
    }
  }
  return canon;
}

/** Average the normals of welded duplicates so seam vertices shade and displace identically. */
function weldNormals(geo: THREE.BufferGeometry, canon: Int32Array): void {
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const n = nor.count;
  const acc = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = canon[i];
    acc[c * 3] += nor.getX(i);
    acc[c * 3 + 1] += nor.getY(i);
    acc[c * 3 + 2] += nor.getZ(i);
  }
  for (let i = 0; i < n; i++) {
    const c = canon[i];
    const x = acc[c * 3];
    const y = acc[c * 3 + 1];
    const z = acc[c * 3 + 2];
    const l = Math.hypot(x, y, z) || 1;
    nor.setXYZ(i, x / l, y / l, z / l);
  }
  nor.needsUpdate = true;
}

/** Neighbour-average a per-vertex scalar over the mesh `iterations` times (seam-welded). */
function smoothScalar(geo: THREE.BufferGeometry, canon: Int32Array, values: Float32Array, iterations: number): Float32Array {
  const idx = geo.index!.array;
  const n = values.length;
  let cur = values;
  for (let it = 0; it < iterations; it++) {
    const acc = new Float32Array(n);
    const num = new Float32Array(n);
    for (let t = 0; t < idx.length; t += 3) {
      const a = canon[idx[t]];
      const b = canon[idx[t + 1]];
      const c = canon[idx[t + 2]];
      acc[a] += cur[b] + cur[c];
      acc[b] += cur[a] + cur[c];
      acc[c] += cur[a] + cur[b];
      num[a] += 2;
      num[b] += 2;
      num[c] += 2;
    }
    const next = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = canon[i];
      // Half self, half neighbours: keeps sulci in place while removing kinks
      next[i] = num[k] > 0 ? cur[k] * 0.5 + (acc[k] / num[k]) * 0.5 : cur[i];
    }
    cur = next;
  }
  return cur;
}

function computeCavity(geo: THREE.BufferGeometry, blur: number): Float32Array {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const index = geo.index!;
  const n = pos.count;
  const canon = weldMap(geo);

  const sum = new Float32Array(n * 3);
  const cnt = new Float32Array(n);
  const edge = new Float32Array(n);
  const idx = index.array;
  const addPair = (a: number, b: number) => {
    const dx = pos.getX(b) - pos.getX(a);
    const dy = pos.getY(b) - pos.getY(a);
    const dz = pos.getZ(b) - pos.getZ(a);
    sum[a * 3] += dx;
    sum[a * 3 + 1] += dy;
    sum[a * 3 + 2] += dz;
    edge[a] += Math.sqrt(dx * dx + dy * dy + dz * dz);
    cnt[a] += 1;
  };
  for (let t = 0; t < idx.length; t += 3) {
    const a = canon[idx[t]];
    const b = canon[idx[t + 1]];
    const c = canon[idx[t + 2]];
    if (a === b || b === c || a === c) continue; // degenerate pole triangles
    addPair(a, b);
    addPair(a, c);
    addPair(b, a);
    addPair(b, c);
    addPair(c, a);
    addPair(c, b);
  }

  let cav = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = canon[i];
    if (cnt[k] === 0) continue;
    const lx = sum[k * 3] / cnt[k];
    const ly = sum[k * 3 + 1] / cnt[k];
    const lz = sum[k * 3 + 2] / cnt[k];
    const meanEdge = edge[k] / cnt[k];
    const d = lx * nor.getX(i) + ly * nor.getY(i) + lz * nor.getZ(i);
    cav[i] = Math.max(0, d / Math.max(meanEdge, 1e-5));
  }

  // Neighbour blur (on canonical ids) so occlusion fades smoothly up the sulcal walls
  for (let it = 0; it < blur; it++) {
    const acc = new Float32Array(n);
    const num = new Float32Array(n);
    for (let t = 0; t < idx.length; t += 3) {
      const tri = [canon[idx[t]], canon[idx[t + 1]], canon[idx[t + 2]]];
      for (const a of tri) {
        for (const b of tri) {
          acc[a] += cav[b];
          num[a] += 1;
        }
      }
    }
    const next = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = canon[i];
      next[i] = num[k] > 0 ? acc[k] / num[k] : cav[i];
    }
    cav = next;
  }
  return cav;
}

/**
 * Generates an anatomically sculpted Cerebellum (two hemispheres + vermis + fine horizontal folia).
 */
/**
 * Object-space centre of the cerebellar folia field. Folia follow the polar angle from a
 * vertical axis through this point, so they run as parallel transverse lines from behind and
 * from the side; the unavoidable convergence points sit on the top (under the occipital lobe)
 * and the underside, where they are hidden.
 */
export const CEREBELLUM_FOLIA_CENTER: [number, number, number] = [0, -0.05 - 1.02, -0.1 - 1.22];

export function createCerebellumGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 192, 160);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;

    // Two hemispheres joined by a narrow vermis, with the posterior cerebellar notch at the midline
    const vermis = Math.exp(-(nx * nx) / 0.035);
    const posterior = Math.max(0, -nz);
    const pinch = 1.0 - vermis * (0.14 + 0.24 * posterior);

    let x = nx * 1.12;
    let y = ny * 0.58 * pinch;
    let z = nz * 0.7 * pinch;

    // Hemispheres bulge inferolaterally (tonsils / biventral lobules)
    const hemi = Math.exp(-((Math.abs(nx) - 0.55) ** 2) / 0.12);
    y -= hemi * Math.max(0, -ny) * 0.07;

    // Flatter, sloping superior (tentorial) surface
    if (ny > 0) {
      y *= 0.8;
      z += ny * 0.06;
    }

    // Anterior indentation where the cerebellum wraps around the pons
    if (nz > 0.2) {
      const notch = Math.exp(-(nx * nx) / 0.16) * (nz - 0.2);
      z -= notch * 0.35;
    }

    // Lobules: bands of constant polar angle from a vertical axis (same field as the fine folia
    // drawn per-pixel in the shader) — transverse, parallel bands on the visible surfaces.
    const warp = 0.25 * noise3D(x * 2.5, y * 2.5, z * 2.5);
    const dxl = x * 0.7;
    const dyl = y + 0.05;
    const dzl = z + 0.1;
    const polar = Math.acos(Math.max(-1, Math.min(1, dyl / (Math.hypot(dxl, dyl, dzl) || 1))));
    const lob = 0.5 + 0.5 * Math.sin(polar * 22 + warp);
    const fissure = Math.pow(1 - lob, 6);
    // Deep horizontal fissure running around the lateral circumference
    const horiz =
      Math.exp(-(((y + 0.02) / 0.035) ** 2)) *
      sat((Math.abs(nx) - 0.25) / 0.35) *
      sat((0.25 - nz) / 0.4);
    const disp = (lob - 0.5) * 0.014 - fissure * 0.018 - horiz * 0.05;

    const dir = new THREE.Vector3(x, y, z).normalize();
    x += dir.x * disp;
    y += dir.y * disp;
    z += dir.z * disp;

    // Position nestled beneath the occipital lobes
    pos.setXYZ(i, x, y - 1.02, z - 1.22);

    const shade = 0.42 + 0.28 * lob * (1 - fissure * 0.4) - horiz * 0.2;
    colors[i * 3] = shade * 0.88;
    colors[i * 3 + 1] = shade * 0.92;
    colors[i * 3 + 2] = shade * 1.0;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an organic Brainstem (Midbrain -> anterior bulging Pons -> tapering Medulla).
 */
export function createBrainstemGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.32, 0.19, 1.72, 72, 72, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // t = 0 at bottom (medulla), t = 1 at top (midbrain)
    const t = (v.y + 0.86) / 1.72;
    let x = v.x;
    let y = v.y;
    let z = v.z;

    // Midbrain widens into cerebral peduncles at the top
    const topFlare = Math.pow(Math.max(0, t - 0.65) / 0.35, 1.5);
    x *= 1.0 + topFlare * 0.52;
    z *= 1.0 + topFlare * 0.25;

    // Characteristic anterior bulge of the Pons around t ≈ 0.58
    const ponsEnv = Math.exp(-Math.pow((t - 0.56) / 0.18, 2));
    if (z > -0.05) {
      z += ponsEnv * 0.22 * Math.max(0, (z + 0.05) / 0.35);
    }
    x *= 1.0 + ponsEnv * 0.38;

    // Medulla surface anatomy: anterior median fissure, the paired pyramids beside it,
    // and the olives bulging further laterally (angle measured from the anterior midline)
    const med = sat((0.44 - t) / 0.12);
    if (med > 0) {
      const theta = Math.atan2(x, z);
      const at = Math.abs(theta);
      const r0 = Math.hypot(x, z) || 1;
      const pyramid = Math.exp(-(((at - 0.24) / 0.12) ** 2)) * 0.03;
      const fissure = Math.exp(-((theta / 0.06) ** 2)) * 0.022;
      const olive = Math.exp(-(((at - 0.78) / 0.17) ** 2) - ((t - 0.27) / 0.08) ** 2) * 0.05;
      const k = 1 + ((pyramid - fissure) * med + olive) / r0;
      x *= k;
      z *= k;
    }

    // Subtle organic curve backward as brainstem descends into spinal cord
    const curveZ = -0.34 - (1 - t) * 0.22 + ponsEnv * 0.08;
    const fineNoise = noise3D(x * 5, y * 4, z * 5) * 0.015;

    pos.setXYZ(i, x + fineNoise, y - 1.24, z + curveZ + fineNoise);

    const shade = 0.45 + 0.35 * ponsEnv + 0.15 * t;
    colors[i * 3] = shade * 0.85;
    colors[i * 3 + 1] = shade * 0.90;
    colors[i * 3 + 2] = shade * 0.98;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates the C-shaped Corpus Callosum white-matter bridge spanning the midline.
 */
export function createCorpusCallosumGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.02, 0.72),  // Rostrum
    new THREE.Vector3(0, 0.22, 0.86),   // Genu (anterior bend)
    new THREE.Vector3(0, 0.42, 0.34),   // Anterior Body
    new THREE.Vector3(0, 0.40, -0.26),  // Posterior Body
    new THREE.Vector3(0, 0.18, -0.78),  // Splenium (posterior bulb)
  ]);

  const tube = new THREE.TubeGeometry(curve, 48, 0.12, 16, false);
  // Stretch transversely along X so it spans across both hemispheres like a bridge
  tube.scale(3.4, 1.0, 1.0);
  tube.computeVertexNormals();
  return tube;
}

/**
 * Creates all anatomically positioned deep subcortical & limbic structures
 * (Thalamus, Hippocampus + Fornix, Amygdala, Nucleus Accumbens, Hypothalamus, ACC, Insula).
 */
export function createSubcorticalStructures(): {
  root: THREE.Group;
  structures: SubcorticalMeshes;
  regionMeshes: Map<string, THREE.Mesh[]>;
} {
  const root = new THREE.Group();
  root.name = 'SubcorticalLimbicSystem';
  const regionMeshes = new Map<string, THREE.Mesh[]>();

  const register = (id: string, mesh: THREE.Mesh) => {
    mesh.userData.regionId = id;
    const arr = regionMeshes.get(id) ?? [];
    arr.push(mesh);
    regionMeshes.set(id, arr);
  };

  const makeOrgMat = (hex: string, opacity = 0.36) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      emissive: new THREE.Color(hex),
      emissiveIntensity: 0.18,
      roughness: 0.25,
      metalness: 0.06,
      transparent: true,
      opacity,
      depthWrite: false,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
    });

  // 1. Corpus Callosum (delicate pearlescent white-matter arch)
  const ccMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#cbd5e1'),
    emissive: new THREE.Color('#475569'),
    emissiveIntensity: 0.14,
    roughness: 0.38,
    metalness: 0.05,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const corpusCallosum = new THREE.Mesh(createCorpusCallosumGeometry(), ccMat);
  corpusCallosum.scale.set(0.82, 0.86, 0.94);
  corpusCallosum.name = 'CorpusCallosum';
  root.add(corpusCallosum);

  // 2. Thalamus (paired ovoid central hubs)
  const thalamus = new THREE.Group();
  const thalGeo = new THREE.SphereGeometry(0.19, 32, 24);
  thalGeo.scale(0.82, 0.78, 1.38);
  for (const side of [-1, 1] as const) {
    const m = new THREE.Mesh(thalGeo, makeOrgMat('#7dd3fc', 0.34));
    m.position.set(side * 0.25, 0.02, -0.15);
    m.rotation.y = side * -0.12;
    register('thalamus', m);
    thalamus.add(m);
  }
  root.add(thalamus);

  // 3. Hippocampus + Fornix (paired seahorse-like curved C-arcs!)
  const hippocampus = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const hipCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.56, -0.49, 0.06),
      new THREE.Vector3(side * 0.58, -0.44, -0.34),
      new THREE.Vector3(side * 0.46, -0.16, -0.64),
      new THREE.Vector3(side * 0.24, 0.22, -0.46),
      new THREE.Vector3(side * 0.11, 0.28, 0.04),
      new THREE.Vector3(side * 0.12, -0.14, 0.26),
    ]);
    const hipGeo = new THREE.TubeGeometry(hipCurve, 44, 0.064, 14, false);
    const p = hipGeo.attributes.position as THREE.BufferAttribute;
    const center = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const segIdx = Math.floor(i / 15);
      const u = segIdx / 44;
      hipCurve.getPointAt(Math.min(1, u), center);
      const scale = u < 0.45 ? 1.22 : 0.58 + 0.42 * (1 - (u - 0.45) / 0.55);
      const vx = center.x + (p.getX(i) - center.x) * scale;
      const vy = center.y + (p.getY(i) - center.y) * scale;
      const vz = center.z + (p.getZ(i) - center.z) * scale;
      p.setXYZ(i, vx, vy, vz);
    }
    hipGeo.computeVertexNormals();
    const m = new THREE.Mesh(hipGeo, makeOrgMat('#34d399', 0.36));
    register('hippocampus', m);
    hippocampus.add(m);
  }
  root.add(hippocampus);

  // 4. Amygdala (paired almond-shaped nuclei right in front of hippocampus)
  const amygdala = new THREE.Group();
  const amygGeo = new THREE.SphereGeometry(0.12, 24, 20);
  amygGeo.scale(0.92, 0.86, 1.15);
  for (const side of [-1, 1] as const) {
    const m = new THREE.Mesh(amygGeo, makeOrgMat('#f97316', 0.38));
    m.position.set(side * 0.54, -0.48, 0.22);
    register('amygdala', m);
    amygdala.add(m);
  }
  root.add(amygdala);

  // 5. Nucleus Accumbens (paired ventral striatal reward pearls)
  const nac = new THREE.Group();
  const nacGeo = new THREE.SphereGeometry(0.11, 24, 20);
  nacGeo.scale(0.95, 0.85, 1.22);
  for (const side of [-1, 1] as const) {
    const m = new THREE.Mesh(nacGeo, makeOrgMat('#facc15', 0.38));
    m.position.set(side * 0.24, -0.22, 0.68);
    register('nac', m);
    nac.add(m);
  }
  root.add(nac);

  // 6. Hypothalamus (midline autonomic hub beneath thalamus)
  const hypothalamus = new THREE.Group();
  const hypoGeo = new THREE.SphereGeometry(0.115, 24, 20);
  hypoGeo.scale(1.05, 0.85, 1.0);
  const hypoMesh = new THREE.Mesh(hypoGeo, makeOrgMat('#f43f5e', 0.38));
  hypoMesh.position.set(0, -0.45, 0.16);
  register('hypothalamus', hypoMesh);
  hypothalamus.add(hypoMesh);
  root.add(hypothalamus);

  // 7. Anterior Cingulate Cortex ribbons (curving right above corpus callosum)
  const acc = new THREE.Group();
  for (const side of [-1, 1] as const) {
    const accCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.15, -0.04, 0.90),
      new THREE.Vector3(side * 0.15, 0.34, 1.00),
      new THREE.Vector3(side * 0.15, 0.60, 0.54),
      new THREE.Vector3(side * 0.15, 0.62, -0.02),
    ]);
    const accGeo = new THREE.TubeGeometry(accCurve, 32, 0.056, 12, false);
    const m = new THREE.Mesh(accGeo, makeOrgMat('#fb7185', 0.28));
    register('acc', m);
    acc.add(m);
  }
  root.add(acc);

  // 8. Insula (paired deep lobes tucked inside Sylvian fissure)
  const insula = new THREE.Group();
  const insGeo = new THREE.SphereGeometry(0.20, 24, 20);
  insGeo.scale(0.42, 0.82, 1.32);
  for (const side of [-1, 1] as const) {
    const m = new THREE.Mesh(insGeo, makeOrgMat('#38bdf8', 0.24));
    m.position.set(side * 0.94, -0.04, 0.24);
    m.rotation.z = side * 0.16;
    register('insula', m);
    insula.add(m);
  }
  root.add(insula);

  return {
    root,
    structures: {
      thalamus,
      hippocampus,
      amygdala,
      nac,
      hypothalamus,
      acc,
      insula,
      corpusCallosum,
    },
    regionMeshes,
  };
}

/* =========================================================
   Eyes & Optic Apparatus
   ========================================================= */

/** Eyeball radius & centres in brain units (1 unit ≈ 4 cm: a 2.4 cm globe, 6.3 cm apart). */
export const EYE_RADIUS = 0.29;
// Tucked beneath the orbital surface of the frontal lobes, cornea near the frontal-pole plane
export const EYE_CENTER: [number, number, number] = [0.68, -0.8, 1.86];
const CHIASM: [number, number, number] = [0, -0.6, 0.5];
const LGN: [number, number, number] = [0.28, 0.02, -0.14];

export interface VisualApparatus {
  root: THREE.Group;
  /** Sclera meshes (pickable, userData.regionId = 'eye'). */
  eyeMeshes: THREE.Mesh[];
  materials: {
    sclera: THREE.MeshPhysicalMaterial;
    iris: THREE.MeshPhysicalMaterial;
    cornea: THREE.MeshPhysicalMaterial;
    nerve: THREE.MeshPhysicalMaterial;
  };
}

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Sclera texture in sphere UV space (top row = front pole): white globe, limbus, fine vessels. */
function createScleraTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#f6f1ec');
  g.addColorStop(0.45, '#f1e6de');
  g.addColorStop(1, '#e2c3b8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Limbal shadow ring just outside the iris
  const limbus = ctx.createLinearGradient(0, h * 0.14, 0, h * 0.24);
  limbus.addColorStop(0, 'rgba(120,120,135,0.35)');
  limbus.addColorStop(1, 'rgba(120,120,135,0)');
  ctx.fillStyle = limbus;
  ctx.fillRect(0, h * 0.14, w, h * 0.1);
  // Conjunctival vessels: wandering red threads converging toward the limbus
  const rand = seeded(7331);
  for (let i = 0; i < 26; i++) {
    let x = rand() * w;
    let y = h * (0.42 + rand() * 0.3);
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = 14 + Math.floor(rand() * 10);
    for (let k = 0; k < steps && y > h * 0.2; k++) {
      x += (rand() - 0.5) * 14;
      y -= 4 + rand() * 6;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${150 + rand() * 40},${30 + rand() * 30},${35 + rand() * 25},${0.22 + rand() * 0.25})`;
    ctx.lineWidth = 0.6 + rand() * 1.3;
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Iris texture in polar-unwrapped form (x = angle, y = radius from pupil centre). */
function createIrisTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const rand = seeded(4242);
  // Radial fibre strength per angular column (smoothed random walk → stromal streaks)
  const fibre = new Float32Array(w);
  let acc = 0;
  for (let x = 0; x < w; x++) {
    acc = acc * 0.6 + (rand() - 0.5);
    fibre[x] = acc;
  }
  const inner = [176, 118, 58]; // amber collarette
  const outer = [92, 62, 38]; // brown stroma
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1); // 0 = pupil centre, 1 = limbus
    for (let x = 0; x < w; x++) {
      let r: number, gr: number, b: number;
      if (t < 0.34) {
        r = gr = b = 8; // pupil
      } else {
        const k = Math.min(1, (t - 0.34) / 0.6);
        r = inner[0] + (outer[0] - inner[0]) * k;
        gr = inner[1] + (outer[1] - inner[1]) * k;
        b = inner[2] + (outer[2] - inner[2]) * k;
        const streak = 1 + fibre[x] * 0.28 + Math.sin(x * 0.9 + t * 6) * 0.05;
        const collarette = 1 + 0.25 * Math.exp(-(((t - 0.52) / 0.05) ** 2));
        const pupilRuff = t < 0.38 ? 0.45 : 1;
        const limbal = t > 0.86 ? 1 - (t - 0.86) * 4.5 : 1;
        const m = streak * collarette * pupilRuff * Math.max(0.25, limbal);
        r *= m;
        gr *= m;
        b *= m;
      }
      const i = (y * w + x) * 4;
      img.data[i] = Math.min(255, r);
      img.data[i + 1] = Math.min(255, gr);
      img.data[i + 2] = Math.min(255, b);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Sphere (or cap) whose pole faces +Z, so UV row 0 of a texture sits at the front pole. */
function frontPoleSphere(r: number, wSeg: number, hSeg: number, thetaLength = Math.PI): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(r, wSeg, hSeg, 0, Math.PI * 2, 0, thetaLength);
  geo.rotateX(Math.PI / 2);
  return geo;
}

/**
 * Both eyeballs (sclera, iris + pupil, corneal dome) and the optic apparatus:
 * optic nerves → optic chiasm (partial decussation) → optic tracts → lateral geniculate nucleus.
 */
export function createVisualApparatus(): VisualApparatus {
  const root = new THREE.Group();
  root.name = 'VisualApparatus';

  const sclera = new THREE.MeshPhysicalMaterial({
    map: createScleraTexture(),
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    emissive: new THREE.Color('#000000'),
    emissiveIntensity: 0,
    transparent: true,
  });
  const iris = new THREE.MeshPhysicalMaterial({
    map: createIrisTexture(),
    roughness: 0.55,
    transparent: true,
  });
  const cornea = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.02,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const nerve = new THREE.MeshPhysicalMaterial({
    color: '#eadfcf',
    roughness: 0.48,
    clearcoat: 0.35,
    sheen: 0.3,
    sheenColor: new THREE.Color('#fff4e8'),
    emissiveIntensity: 0,
    transparent: true,
  });

  const R = EYE_RADIUS;
  const scleraGeo = frontPoleSphere(R, 64, 48);
  const irisGeo = frontPoleSphere(R * 1.004, 64, 16, 0.5);
  // Corneal dome: smaller sphere cap whose rim meets the globe at the limbus and bulges forward
  const corneaGeo = frontPoleSphere(R * 0.66, 48, 12, 0.92);
  corneaGeo.translate(0, 0, R * 0.478);

  const eyeMeshes: THREE.Mesh[] = [];
  for (const side of [-1, 1] as const) {
    const eye = new THREE.Group();
    eye.position.set(EYE_CENTER[0] * side, EYE_CENTER[1], EYE_CENTER[2]);
    // Slight outward divergence of the resting gaze
    eye.rotation.y = side * 0.06;

    const s = new THREE.Mesh(scleraGeo, sclera);
    s.userData.regionId = 'eye';
    s.renderOrder = 1;
    const ir = new THREE.Mesh(irisGeo, iris);
    ir.renderOrder = 1;
    const co = new THREE.Mesh(corneaGeo, cornea);
    co.renderOrder = 5;
    eye.add(s, ir, co);
    root.add(eye);
    eyeMeshes.push(s);

    // Optic nerve: back of the globe → chiasm
    const eyeC = new THREE.Vector3(EYE_CENTER[0] * side, EYE_CENTER[1], EYE_CENTER[2]);
    const toChiasm = new THREE.Vector3(...CHIASM).sub(eyeC).normalize();
    const nerveStart = eyeC.clone().addScaledVector(toChiasm, R * 0.92);
    const nerveCurve = new THREE.CatmullRomCurve3([
      nerveStart,
      new THREE.Vector3(side * 0.38, -0.71, 1.2),
      new THREE.Vector3(side * 0.14, -0.62, 0.66),
      new THREE.Vector3(side * 0.03, -0.6, 0.5),
    ]);
    const nerveMesh = new THREE.Mesh(new THREE.TubeGeometry(nerveCurve, 40, 0.042, 12, false), nerve);
    nerveMesh.renderOrder = 1;
    root.add(nerveMesh);

    // Optic tract: chiasm → wraps posterolaterally around the cerebral peduncle → LGN
    const tractCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.03, -0.6, 0.48),
      new THREE.Vector3(side * 0.2, -0.56, 0.26),
      new THREE.Vector3(side * 0.33, -0.38, 0.04),
      new THREE.Vector3(LGN[0] * side, LGN[1], LGN[2]),
    ]);
    const tractMesh = new THREE.Mesh(new THREE.TubeGeometry(tractCurve, 40, 0.034, 10, false), nerve);
    tractMesh.renderOrder = 1;
    root.add(tractMesh);
  }

  // Optic chiasm: flattened X-shaped crossing plate
  const chiasmGeo = new THREE.SphereGeometry(1, 24, 12);
  chiasmGeo.scale(0.12, 0.035, 0.075);
  const chiasm = new THREE.Mesh(chiasmGeo, nerve);
  chiasm.position.set(...CHIASM);
  chiasm.renderOrder = 1;
  root.add(chiasm);

  return { root, eyeMeshes, materials: { sclera, iris, cornea, nerve } };
}

/**
 * Vertebral arteries → basilar artery along the anterior pons → posterior cerebral arteries.
 * The path is sampled from the actual anterior surface of the brainstem mesh so the vessels
 * lie on it. Shown in the realistic tissue view.
 */
export function createBrainstemArteries(stem: THREE.BufferGeometry): { root: THREE.Group; material: THREE.MeshPhysicalMaterial } {
  const pos = stem.attributes.position as THREE.BufferAttribute;
  // Front-most z of the midline strip, per height
  const frontZ = (y: number, xc = 0): number => {
    let best = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) - y) < 0.03 && Math.abs(pos.getX(i) - xc) < 0.035) best = Math.max(best, pos.getZ(i));
    }
    return Number.isFinite(best) ? best : -0.2;
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: '#9c2530',
    roughness: 0.35,
    clearcoat: 0.8,
    clearcoatRoughness: 0.2,
    transparent: true,
    opacity: 0,
  });
  const root = new THREE.Group();
  root.name = 'BrainstemArteries';
  const tube = (pts: THREE.Vector3[], r: number) => {
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, r, 10, false), material);
    m.renderOrder = 2;
    root.add(m);
  };

  // Basilar artery: pontomedullary junction → top of the pons
  const basilar: THREE.Vector3[] = [];
  for (let y = -1.44; y <= -0.84; y += 0.06) basilar.push(new THREE.Vector3(0, y, frontZ(y) + 0.03));
  tube(basilar, 0.035);
  const top = basilar[basilar.length - 1];
  const bottom = basilar[0];

  for (const side of [-1, 1]) {
    // Vertebral arteries converge from the lateral medulla
    const vert: THREE.Vector3[] = [];
    for (let k = 0; k <= 5; k++) {
      const s = k / 5;
      const y = -1.98 + s * (bottom.y + 0.02 + 1.98);
      const x = side * (0.15 * (1 - s) + 0.012);
      vert.push(new THREE.Vector3(x, y, frontZ(y, x) + 0.025));
    }
    tube(vert, 0.028);
    // Posterior cerebral arteries wrap posterolaterally around the midbrain
    tube(
      [
        top.clone(),
        new THREE.Vector3(side * 0.16, top.y + 0.05, top.z - 0.02),
        new THREE.Vector3(side * 0.34, top.y + 0.08, top.z - 0.16),
        new THREE.Vector3(side * 0.42, top.y + 0.1, top.z - 0.42),
      ],
      0.024
    );
  }
  return { root, material };
}
