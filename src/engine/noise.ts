/**
 * Deterministic 3D gradient noise & ridged multifractal utilities
 * Used to sculpt anatomically authentic cortical gyri (ridges) and sulci (grooves).
 */

const PERM = new Uint8Array(512);
const GRAD3 = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

// Deterministic seeded permutation table (no flickering between reloads)
(function initPerm() {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let seed = 133742;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) {
    PERM[i] = p[i & 255];
  }
})();

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + t * (b - a);
}

function grad(hash: number, x: number, y: number, z: number): number {
  const g = GRAD3[hash % 12];
  return g[0] * x + g[1] * y + g[2] * z;
}

export function noise3D(x: number, y: number, z: number): number {
  const X = Math.floor(x) & 255;
  const Y = Math.floor(y) & 255;
  const Z = Math.floor(z) & 255;

  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const zf = z - Math.floor(z);

  const u = fade(xf);
  const v = fade(yf);
  const w = fade(zf);

  const A = PERM[X] + Y;
  const AA = PERM[A] + Z;
  const AB = PERM[A + 1] + Z;
  const B = PERM[X + 1] + Y;
  const BA = PERM[B] + Z;
  const BB = PERM[B + 1] + Z;

  return lerp(
    lerp(
      lerp(grad(PERM[AA], xf, yf, zf), grad(PERM[BA], xf - 1, yf, zf), u),
      lerp(grad(PERM[AB], xf, yf - 1, zf), grad(PERM[BB], xf - 1, yf - 1, zf), u),
      v
    ),
    lerp(
      lerp(grad(PERM[AA + 1], xf, yf, zf - 1), grad(PERM[BA + 1], xf - 1, yf, zf - 1), u),
      lerp(grad(PERM[AB + 1], xf, yf - 1, zf - 1), grad(PERM[BB + 1], xf - 1, yf - 1, zf - 1), u),
      v
    ),
    w
  );
}

/**
 * Approximate distance (in noise-domain units) from p to the zero-contour of noise3D at
 * frequency f, via the first-order estimate |n| / |∇n|. Zero-contours of smooth noise are
 * long meandering curves — exactly the topology of cortical sulci.
 */
function contourDistance(x: number, y: number, z: number, f: number, ox: number, oy: number, oz: number): number {
  const e = 0.012;
  const px = x * f + ox;
  const py = y * f + oy;
  const pz = z * f + oz;
  const n = noise3D(px, py, pz);
  const gx = (noise3D(px + e, py, pz) - n) / e;
  const gy = (noise3D(px, py + e, pz) - n) / e;
  const gz = (noise3D(px, py, pz + e) - n) / e;
  const g = Math.sqrt(gx * gx + gy * gy + gz * gz) * f; // gradient w.r.t. unscaled coords
  // Soft floor on the gradient (instead of a hard clamp) avoids kinks → no ledge artefacts
  return Math.abs(n) / Math.sqrt(g * g + 0.3 * 0.3);
}

/**
 * Domain-warped cortical folding: returns 0 at a sulcal floor and 1 on a gyral crown.
 *
 * Sulci are the union of two meandering contour networks (primary + finer secondary).
 * The surface height is a rounded profile of the distance to the nearest sulcus, saturating
 * at the gyral half-width — so gyri come out as continuous ridges of near-constant width
 * (like real ~1 cm gyri) separated by narrow, sharp sulci, rather than random lumps and pits.
 */
export function corticalFold(x: number, y: number, z: number): number {
  // Organic meandering domain warp
  const wx = x + 0.38 * noise3D(x * 0.95 + 3.1, y * 0.95 - 1.7, z * 0.95 + 0.8);
  const wy = y + 0.38 * noise3D(x * 0.95 - 4.2, y * 0.95 + 2.4, z * 0.95 - 2.1);
  const wz = z + 0.38 * noise3D(x * 0.95 + 1.4, y * 0.95 + 3.9, z * 0.95 + 4.3);

  const d1 = contourDistance(wx, wy, wz, 1.7, 0, 0, 0);
  // Secondary network only splits gyri that grew too wide
  const d2 = contourDistance(wx, wy, wz, 2.5, 11.3, -7.1, 5.7) * 1.3;
  // Smooth minimum: no creases where the sulcal networks meet
  const smin = (a: number, b: number, k: number) => {
    const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
    return b * (1 - h) + a * h - k * h * (1 - h);
  };
  const d = smin(d1, d2, 0.06);

  const halfWidth = 0.13;
  const t = Math.max(0, Math.min(1, d / halfWidth));
  // Rounded (sausage-like) gyral cross-section with a gentle dome so wide gyri stay convex.
  // The geometry keeps valleys smooth enough for the mesh resolution; the thin-crevice look of
  // real sulci comes from shading (see the crevice term in createHemisphereGeometry).
  const wall = Math.sin(t * Math.PI * 0.5);
  const dome = Math.sin(Math.min(1, d / (halfWidth * 2.2)) * Math.PI * 0.5);
  return wall * 0.72 + dome * 0.28;
}
