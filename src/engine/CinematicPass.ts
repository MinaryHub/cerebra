import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Final full-screen finish (after tone mapping): subtle lens chromatic aberration toward the
 * edges, a soft vignette, very light film grain and a gentle colour grade — cool, slightly
 * lifted shadows and warm highlights. One texture pass; cheap on any GPU.
 */
export function createCinematicPass(): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uAberration: { value: 0.0022 },
      uVignette: { value: 0.22 },
      uGrain: { value: 0.018 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform vec2 uResolution;
      uniform float uAberration;
      uniform float uVignette;
      uniform float uGrain;
      varying vec2 vUv;
      void main() {
        vec2 c = vUv - 0.5;
        float r2 = dot(c, c);
        // Lens-like chromatic aberration, growing toward the frame edges
        vec2 off = c * uAberration * (0.4 + r2 * 3.0);
        vec3 col = vec3(
          texture2D(tDiffuse, vUv + off).r,
          texture2D(tDiffuse, vUv).g,
          texture2D(tDiffuse, vUv - off).b
        );
        // Grade: cool lifted shadows, warm highlights
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, col * vec3(0.93, 1.0, 1.08), (1.0 - l) * 0.3);
        col += vec3(0.006, 0.010, 0.018) * (1.0 - l);
        col = mix(col, col * vec3(1.05, 1.0, 0.95), smoothstep(0.55, 1.0, l) * 0.35);
        // Soft vignette
        col *= 1.0 - uVignette * smoothstep(0.08, 0.5, r2);
        // Film grain
        float n = fract(sin(dot(vUv * uResolution + fract(uTime) * 97.0, vec2(12.9898, 78.233))) * 43758.5453);
        col += (n - 0.5) * uGrain;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
