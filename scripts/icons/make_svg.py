"""Cerebra 3D icon master: lateral brain in living-tissue tones on the app's midnight tile,
crossed by a glowing neural pathway (the app's signature). Variants: detailed / small / maskable."""
import sys

import math

def wavy(points, amp=5.0, wavelength=34.0, phase=0.0):
    """Organic meandering groove along a polyline: sinusoidal offset perpendicular to the path,
    sampled densely and emitted as a smooth Catmull-Rom → cubic Bézier path."""
    pts = []
    total = sum(math.dist(points[i], points[i + 1]) for i in range(len(points) - 1))
    s_acc = 0.0
    for i in range(len(points) - 1):
        (x0, y0), (x1, y1) = points[i], points[i + 1]
        seg = math.dist((x0, y0), (x1, y1))
        n = max(2, int(seg / 6))
        for k in range(n):
            t = k / n
            s = s_acc + seg * t
            x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            nx, ny = -(y1 - y0) / seg, (x1 - x0) / seg
            taper = math.sin(math.pi * min(1.0, max(0.0, s / total))) ** 0.5
            o = amp * taper * math.sin(2 * math.pi * s / wavelength + phase)
            pts.append((x + nx * o, y + ny * o))
        s_acc += seg
    pts.append(points[-1])
    d = f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"
    for i in range(len(pts) - 1):
        p0 = pts[i - 1] if i > 0 else pts[i]
        p1, p2 = pts[i], pts[i + 1]
        p3 = pts[i + 2] if i + 2 < len(pts) else p2
        c1 = (p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)
        c2 = (p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)
        d += f" C{c1[0]:.1f} {c1[1]:.1f} {c2[0]:.1f} {c2[1]:.1f} {p2[0]:.1f} {p2[1]:.1f}"
    return d

CEREBRUM = ("M160 300 C120 300 92 276 92 238 C92 180 140 128 200 110 C248 94 312 92 360 112 "
            "C410 132 440 180 436 236 C434 270 418 296 392 306 C366 316 336 318 312 322 "
            "C280 338 236 346 200 338 C176 332 160 318 160 300 Z")
CEREBELLUM = "M292 334 C298 302 398 296 414 330 C424 362 386 386 346 382 C312 380 288 360 292 334 Z"
BRAINSTEM = "M276 330 C286 360 294 394 300 438 C312 444 326 444 336 438 C330 398 326 362 322 328 Z"

PRIMARY_SULCI = [
    wavy([(160, 300), (220, 282), (276, 266), (316, 250), (342, 222)], amp=3.5, wavelength=60),  # Sylvian
    wavy([(270, 100), (262, 150), (252, 200), (240, 262)], amp=9, wavelength=46, phase=0.6),      # central
]
SECONDARY_SULCI = [
    wavy([(232, 106), (222, 160), (206, 228)], amp=8, wavelength=40, phase=2.0),   # precentral
    wavy([(306, 106), (296, 160), (284, 222)], amp=8, wavelength=40, phase=1.1),   # postcentral
    wavy([(212, 116), (182, 160), (156, 198)], amp=7, wavelength=36, phase=0.3),   # superior frontal
    wavy([(110, 238), (160, 226), (204, 218)], amp=7, wavelength=38, phase=1.7),   # inferior frontal
    wavy([(300, 172), (350, 166), (404, 180)], amp=7, wavelength=38, phase=0.9),   # intraparietal
    wavy([(196, 318), (262, 304), (334, 288)], amp=6, wavelength=42, phase=2.4),   # superior temporal
    wavy([(390, 138), (398, 176), (414, 214)], amp=6, wavelength=34, phase=0.2),   # parieto-occipital
    wavy([(350, 234), (390, 250), (428, 262)], amp=6, wavelength=34, phase=1.3),   # lateral occipital
    wavy([(126, 176), (156, 160), (186, 148)], amp=6, wavelength=30, phase=2.8),   # frontal
    wavy([(146, 270), (184, 258), (218, 252)], amp=5, wavelength=30, phase=0.4),   # pars triangularis
    wavy([(326, 142), (352, 122), (380, 128)], amp=5, wavelength=28, phase=1.9),   # superior parietal
    wavy([(338, 202), (370, 214), (398, 212)], amp=5, wavelength=28, phase=0.7),   # angular
]
FOLIA = [
    "M300 334 C330 320 380 318 410 332",
    "M298 346 C334 334 384 334 414 346",
    "M304 358 C338 350 384 350 410 360",
    "M316 370 C344 366 378 366 398 372",
]
PATHWAY = "M424 254 C380 214 330 236 274 226 C220 216 176 168 126 188"
NODES = [(424, 254, "#7dd3fc"), (274, 226, "#e0f2fe"), (126, 188, "#f6dca5")]


def svg(variant: str) -> str:
    small = variant == "small"
    maskable = variant == "maskable"
    # Maskable icons keep the subject inside the central ~80% safe zone and bleed the background
    scale = 0.78 if maskable else 1.0
    offset = 256 * (1 - scale)
    sulci_w = 11 if small else 6
    sulci = PRIMARY_SULCI + ([] if small else SECONDARY_SULCI)
    folia = [] if small else FOLIA
    tile = ('<rect width="512" height="512" fill="url(#bg)"/>' if maskable else
            '<rect width="512" height="512" rx="112" fill="url(#bg)"/>'
            '<rect x="10" y="10" width="492" height="492" rx="103" fill="none" stroke="#ffffff" stroke-opacity="0.10" stroke-width="3"/>')
    paths = "\n".join(
        f'      <path d="{d}" fill="none" stroke="#6b2b2c" stroke-opacity="{0.75 if small else 0.62}" stroke-width="{sulci_w}" stroke-linecap="round"/>'
        for d in sulci)
    highlights = "" if small else "\n".join(
        f'      <path d="{d}" fill="none" stroke="#ffe9df" stroke-opacity="0.22" stroke-width="3" stroke-linecap="round" transform="translate(-3 -4)"/>'
        for d in sulci)
    folia_paths = "\n".join(
        f'      <path d="{d}" fill="none" stroke="#5e2626" stroke-opacity="0.55" stroke-width="3.2" stroke-linecap="round"/>' for d in folia)
    nodes = "\n".join(
        f'    <circle cx="{x}" cy="{y}" r="{20 if small else 15}" fill="{c}" filter="url(#glow)"/>\n'
        f'    <circle cx="{x}" cy="{y}" r="{8 if small else 5.5}" fill="#ffffff"/>' for x, y, c in NODES)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <title>Cerebra 3D</title>
  <defs>
    <radialGradient id="bg" cx="50%" cy="40%" r="72%">
      <stop offset="0%" stop-color="#14223b"/>
      <stop offset="100%" stop-color="#050910"/>
    </radialGradient>
    <radialGradient id="tissue" cx="38%" cy="30%" r="80%">
      <stop offset="0%" stop-color="#f7d9cd"/>
      <stop offset="55%" stop-color="#e2a999"/>
      <stop offset="100%" stop-color="#a85f55"/>
    </radialGradient>
    <radialGradient id="cereb" cx="45%" cy="30%" r="80%">
      <stop offset="0%" stop-color="#e9b3a6"/>
      <stop offset="100%" stop-color="#8e4a44"/>
    </radialGradient>
    <linearGradient id="stem" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#c98d80"/>
      <stop offset="100%" stop-color="#8a5149"/>
    </linearGradient>
    <linearGradient id="path" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#f6dca5"/>
      <stop offset="55%" stop-color="#7dd3fc"/>
      <stop offset="100%" stop-color="#38bdf8"/>
    </linearGradient>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="{10 if small else 9}"/>
    </filter>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#000" flood-opacity="0.55"/>
    </filter>
    <clipPath id="cerebrumClip"><path d="{CEREBRUM}"/></clipPath>
    <clipPath id="cerebClip"><path d="{CEREBELLUM}"/></clipPath>
  </defs>
  {tile}
  <g transform="translate({offset} {offset + (8 if not maskable else 0)}) scale({scale})">
    <g filter="url(#shadow)">
      <path d="{BRAINSTEM}" fill="url(#stem)"/>
      <path d="{CEREBELLUM}" fill="url(#cereb)"/>
      <path d="{CEREBRUM}" fill="url(#tissue)"/>
    </g>
    <g clip-path="url(#cerebClip)">
{folia_paths}
    </g>
    <g clip-path="url(#cerebrumClip)">
      <path d="{CEREBRUM}" fill="none" stroke="#7a3631" stroke-opacity="0.35" stroke-width="18"/>
{paths}
{highlights}
    </g>
    <path d="{CEREBRUM}" fill="none" stroke="#ffe3d8" stroke-opacity="0.35" stroke-width="2"/>
    <!-- Neural pathway: occipital (vision) → thalamus → prefrontal -->
    <path d="{PATHWAY}" fill="none" stroke="#38bdf8" stroke-opacity="1" stroke-width="{28 if small else 22}" stroke-linecap="round" filter="url(#glow)"/>
    <path d="{PATHWAY}" fill="none" stroke="#7dd3fc" stroke-opacity="0.9" stroke-width="{16 if small else 12}" stroke-linecap="round" filter="url(#glow)"/>
    <path d="{PATHWAY}" fill="none" stroke="url(#path)" stroke-width="{11 if small else 7}" stroke-linecap="round"/>
{nodes}
  </g>
</svg>
'''

if __name__ == "__main__":
    print(svg(sys.argv[1] if len(sys.argv) > 1 else "detailed"))
