// Diffuse interreflection. The ground extends outside the frame, so solve that
// bounce in world space. Short-range bounce between moving surfaces uses the
// existing normal/depth pass, in linear HDR before the lens and display curve.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { PITCH } from './physics.js';

/** Shared daylight uniforms. Irradiance is divided by pi for Lambert reflection. */
export function groundLight() {
  return {
    horizontalLight: { value: new THREE.Color() },
    clay: { value: new THREE.Color() },
    stripSize: { value: new THREE.Vector2(PITCH.halfWidth, PITCH.length / 2 + PITCH.crease) },
  };
}

/** Integrate the visible fractions of clay, square and grass under a surface.
 * A higher receiver sees a wider patch. Only the up-facing sky is in the
 * diffuse environment, apart from a dim horizon for reflections. */
export function addGroundBounce(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
    #include <common>
    uniform vec3 horizontalLight, clay;
    uniform vec2 stripSize;
    float coverage(vec2 p, vec2 halfSize, float h) {
      // Soft rectangular footprint, fading to zero far above a finite patch.
      vec2 span = (halfSize - p) / h;
      vec2 other = (halfSize + p) / h;
      vec2 f = 0.5 * (span * inversesqrt(1.0 + span * span) + other * inversesqrt(1.0 + other * other));
      return f.x * f.y;
    }
  `).replace('#include <lights_fragment_end>', `
    #include <lights_fragment_end>
    vec3 nWorld = inverseTransformDirection(normal, viewMatrix);
    vec3 at = cameraPosition - vViewPosition * mat3(viewMatrix);
    float h = max(0.05, at.y);
    vec2 patchCentre = abs(at.xz + nWorld.xz * h * 0.8);
    vec3 grass = vec3(0.081, 0.181, 0.035);
    vec3 bounce = mix(grass, vec3(0.175, 0.244, 0.083), coverage(patchCentre, vec2(13.725, 13.5), h));
    bounce = mix(bounce, clay, coverage(patchCentre, stripSize, h));
    // Under the roof, the seating and concourse obscure the grass below.
    float stand = smoothstep(68.0, 86.0, length(at.xz));
    bounce = mix(bounce, vec3(0.13, 0.14, 0.15), stand);
    float viewFactor = clamp(0.5 - 0.5 * nWorld.y, 0.0, 1.0);
    reflectedLight.indirectDiffuse += material.diffuseColor * horizontalLight * bounce * viewFactor;
  `);
}

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tDiffuse, tDepth, tNormal;
  uniform mat4 unproject;
  uniform vec2 texel;
  uniform bool high;
  uniform float focus;

  vec3 positionAt(vec2 uv) {
    vec4 v = unproject * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.);
    return v.xyz / v.w;
  }
  vec3 normalAt(vec2 uv) {
    return texture2D(tNormal, uv).xyz * 2.0 - 1.0;
  }

  // Virtual disk lights distributed on a spiral. Estimate the solid angle
  // each subtends at the receiver, rejecting backfaces, occluded paths and
  // large depth discontinuities. No history buffer to smear a fast delivery.
  vec3 gather(vec3 p, vec3 n) {
    float radius = min(0.62, -p.z * 0.07);
    vec2 scale = 0.5 * radius / (-p.z * vec2(unproject[0][0], unproject[1][1]));
    vec2 dir = vec2(1.0, 0.0);
    vec3 flux = vec3(0.);
    const float count = 16.;
    for (int i = 0; i < 16; ++i) {
      float u = (float(i) + 0.5) / count;
      vec2 sampleUv = vUv + scale * dir * u;
      dir = mat2(-0.73737, 0.67549, -0.67549, -0.73737) * dir;
      if (any(lessThan(sampleUv, vec2(0.))) || any(greaterThan(sampleUv, vec2(1.)))) continue;
      vec3 d = positionAt(sampleUv) - p;
      float d2 = dot(d, d);
      if (d2 > radius * radius || dot(d, n) <= 0.002) continue;
      vec3 l = d * inversesqrt(max(d2, 1e-7));
      float facing = max(0., dot(n, l)) * max(0., dot(normalAt(sampleUv), -l));
      if (facing < 0.01) continue;
      vec3 mid = positionAt((vUv + sampleUv) * 0.5);
      if (mid.z > p.z + d.z * 0.5 + 0.035) continue;
      float area = 2.0 * u * radius * radius / count;
      float weight = facing * area / (d2 + area) * (1.0 - d2 / (radius * radius));
      flux += min(vec3(1.2), texture2D(tDiffuse, sampleUv).rgb) * weight;
    }
    return flux;
  }

  // Let the background fall out of focus on close-ups. Reject foreground
  // taps when blurring the boundary behind the seam or players.
  vec3 defocus(vec3 c, float depth) {
    float blur = smoothstep(0.2, 1.84, (depth - focus) / focus) * (1.0 - smoothstep(6., 12., focus));
    if (blur < 0.01) return c;
    vec2 dir = vec2(1., 0.);
    float weight = 1.;
    for (int i = 1; i <= 16; i++) {
      vec2 q = vUv + texel * dir * sqrt(float(i)) * 1.65 * blur;
      dir = mat2(-0.73737, 0.67549, -0.67549, -0.73737) * dir;
      if (-positionAt(q).z > focus * 1.18) {
        c += texture2D(tDiffuse, q).rgb;
        weight += 1.;
      }
    }
    return c / weight;
  }
  void main() {
    vec4 c = texture2D(tDiffuse, vUv);
    if (high) {
      vec3 p = positionAt(vUv);
      if (focus > 0.0 && -p.z > focus * 1.2) {
        c.rgb = defocus(c.rgb, -p.z);
      } else if (-p.z < 80.) {
        // Bound the estimated reflectance so emissive pixels don't amplify light.
        vec3 albedo = min(vec3(0.9), sqrt(max(c.rgb, vec3(0.0))));
        c.rgb += albedo * gather(p, normalAt(vUv));
      }
    }
    vec2 q = vUv - 0.5;
    c.rgb *= 1.0 - 0.18 * smoothstep(0.23, 1.0, dot(q, q) * 2.0);
    gl_FragColor = c;
  }
`;

/** Composite near-field screen-space GI, ball camera focus and lens falloff. */
export function lensPass(camera, ao) {
  const uniforms = {
    tDiffuse: { value: null },
    tDepth: { value: ao.depthTexture },
    tNormal: { value: ao.normalTexture },
    unproject: { value: camera.projectionMatrixInverse },
    high: { value: true },
    focus: { value: 0 },
    texel: { value: new THREE.Vector2() },
  };
  const pass = new ShaderPass(new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false }));
  pass.setSize = (w, h) => uniforms.texel.value.set(1 / w, 1 / h);
  return pass;
}
