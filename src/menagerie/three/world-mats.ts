import * as THREE from 'three';

/** uniforms shared by every world shader */
export interface WorldUniforms {
  uTime: { value: number };
  /** far haze colour, also the fog colour */
  uHaze: { value: THREE.Color };
  /** where the sea's sun sits (behind the island, low) */
  uSunDir: { value: THREE.Vector3 };
  /** css px → point size scale (drawing-buffer height × projection[1][1] / 2) */
  uScale: { value: number };
}

export function worldUniforms(): WorldUniforms {
  return {
    uTime: { value: 0 },
    uHaze: { value: new THREE.Color(0xf7a57a) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.16, -1).normalize() },
    uScale: { value: 800 },
  };
}

/** faceted vertex-coloured lambert with wind sway, pulsing glow and a warm rim */
export function islandMaterial(U: WorldUniforms): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aSway;
attribute float aGlow;
uniform float uTime;
varying float vGlow;
varying float vPh;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float ph = position.x * 1.7 + position.z * 1.3;
transformed.x += sin(uTime * 1.6 + ph) * aSway * 0.06;
transformed.z += cos(uTime * 1.3 + ph * 0.8) * aSway * 0.04;
vGlow = aGlow;
vPh = ph;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
varying float vGlow;
varying float vPh;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vGlow * (0.8 + 0.3 * sin(uTime * 2.1 + vPh * 2.0));`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0);
outgoingLight += vec3(1.0, 0.62, 0.42) * rim * 0.22 * (0.4 + diffuseColor.rgb);
#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'menagerie-island';
  return m;
}

const fogFn = /* glsl */ `
vec3 hazeMix(vec3 c, vec3 haze, float d) {
  return mix(c, haze, 1.0 - exp(-d * d * 0.00018));
}`;

/** sky dome: dusk gradient with a low sun */
export function skyMaterial(U: WorldUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uSunDir: U.uSunDir, uHaze: U.uHaze },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uHaze;
varying vec3 vDir;
void main() {
  float y = vDir.y;
  vec3 zen = vec3(0.16, 0.17, 0.42);
  vec3 mid = vec3(0.62, 0.42, 0.66);
  vec3 c = mix(uHaze, mid, smoothstep(0.02, 0.25, y));
  c = mix(c, zen, smoothstep(0.25, 0.8, y));
  c = mix(c, uHaze * 0.85, smoothstep(0.0, -0.3, y));
  float s = max(dot(vDir, uSunDir), 0.0);
  c += vec3(1.0, 0.6, 0.3) * pow(s, 8.0) * 0.5 + vec3(1.0, 0.85, 0.6) * pow(s, 400.0) * 2.0;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** stylized sea: layered sine swell, sunset reflection, glitter path and haze */
export function seaMaterial(U: WorldUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uSunDir: U.uSunDir, uHaze: U.uHaze, uCenter: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uHaze;
uniform vec3 uCenter;
varying vec3 vW;
${fogFn}
float h(vec2 p) {
  float t = uTime;
  return sin(p.x * 0.9 + t * 0.9) * 0.5 + sin(p.y * 1.3 - t * 1.1 + p.x * 0.4) * 0.35
    + sin((p.x + p.y) * 2.7 + t * 1.7) * 0.15 + sin((p.x - p.y * 0.6) * 5.1 - t * 2.3) * 0.07;
}
void main() {
  vec2 p = vW.xz * 0.55;
  float d = length(vW.xz - uCenter.xz);
  // far waves shrink to nothing so they never alias into streaks
  float amp = 0.2 * exp(-d * 0.06);
  float e = 0.05;
  float h0 = h(p);
  vec3 n = normalize(vec3(-(h(p + vec2(e, 0.0)) - h0) / e * amp, 1.0, -(h(p + vec2(0.0, e)) - h0) / e * amp));
  vec3 v = normalize(cameraPosition - vW);
  vec3 r = reflect(-v, n);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 deep = vec3(0.012, 0.045, 0.12);
  vec3 shallow = vec3(0.025, 0.12, 0.2);
  vec3 c = mix(deep, shallow, clamp(0.5 + 0.35 * h0 * exp(-d * 0.05), 0.0, 1.0));
  vec3 sky = mix(uHaze, vec3(0.2, 0.1, 0.3), smoothstep(0.0, 0.7, r.y));
  c = mix(c, sky, 0.06 + fres * 0.45);
  float s = max(dot(r, uSunDir), 0.0);
  float near = exp(-d * 0.04);
  c += vec3(1.0, 0.75, 0.5) * (pow(s, 60.0) * 1.2 * near + pow(s, 6.0) * 0.18);
  c += vec3(1.0, 0.9, 0.8) * smoothstep(0.7, 0.98, h0) * 0.07 * near;
  float el = normalize(vW - cameraPosition).y;
  vec3 coral = vec3(0.86, 0.3, 0.32);
  vec3 gold = vec3(1.25, 0.62, 0.24);
  vec3 hz = mix(coral, gold, smoothstep(-0.6, -0.38, el));
  // the low sun's glow off to one side of the horizon
  vec2 vd = normalize(vW.xz - cameraPosition.xz);
  float sunAz = pow(max(dot(vd, normalize(uSunDir.xz)), 0.0), 6.0);
  hz += vec3(1.0, 0.7, 0.35) * sunAz * smoothstep(-0.62, -0.4, el) * 0.9;
  hz = mix(vec3(0.3, 0.14, 0.36), hz, smoothstep(-0.74, -0.56, el));
  c = mix(c, hz, smoothstep(-0.8, -0.45, el));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** billboard cloud puffs drawn from a soft procedural lobe, lit warm on top and cool below */
export function cloudMaterial(U: WorldUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uHaze: U.uHaze, uCenter: { value: new THREE.Vector3() } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aCloud; // size, seed, drift speed, shade
uniform float uTime;
varying vec2 vUv;
varying float vShade;
varying float vSeed;
varying vec3 vW;
void main() {
  vec3 c = aCenter;
  c.x = mod(c.x + uTime * aCloud.z + 90.0, 180.0) - 90.0;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 w = c + (right * position.x * 1.6 + up * position.y) * aCloud.x;
  vW = w;
  vUv = position.xy;
  vShade = aCloud.w;
  vSeed = aCloud.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uHaze;
uniform vec3 uCenter;
varying vec2 vUv;
varying float vShade;
varying float vSeed;
varying vec3 vW;
${fogFn}
float lobe(vec2 p, vec2 c, float r) { return smoothstep(r, r * 0.9, length(p - c)); }
void main() {
  vec2 p = vUv;
  float s = vSeed * 6.283;
  float d = lobe(p, vec2(0.0, -0.1), 0.62);
  d = max(d, lobe(p, vec2(-0.5, -0.22), 0.42 + 0.08 * sin(s)));
  d = max(d, lobe(p, vec2(0.48, -0.2), 0.45 + 0.08 * cos(s * 1.3)));
  d = max(d, lobe(p, vec2(0.18 * sin(s * 2.0), 0.25), 0.45));
  d *= smoothstep(-0.42, -0.36, p.y);
  if (d < 0.01) discard;
  // two soft bands: a sunlit crown over a lavender belly
  float top = smoothstep(-0.05, 0.12, p.y + 0.12 * sin(p.x * 5.0 + s));
  vec3 lit = vec3(1.0, 0.6, 0.44);
  vec3 dark = vec3(0.34, 0.24, 0.5);
  vec3 c = mix(dark, lit, top) * vShade;
  c = hazeMix(c, uHaze, length(vW.xz - uCenter.xz) * 0.5);
  gl_FragColor = vec4(c, d * 0.92);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** tide pools and waterfalls (aKind 0 pool, 1 fall) */
export function waterMaterial(U: WorldUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec3 aWater; // kind, u, v (pool: local x, z; fall: across, along)
varying vec3 vWater;
varying vec3 vW;
void main() {
  vWater = aWater;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
uniform float uTime;
varying vec3 vWater;
varying vec3 vW;
void main() {
  float t = uTime;
  if (vWater.x < 0.5) {
    vec2 p = vWater.yz;
    float r = length(p);
    float rip = sin(r * 26.0 - t * 2.4) * 0.5 + 0.5;
    float wob = sin(p.x * 9.0 + t * 1.3) * sin(p.y * 8.0 - t * 1.1);
    vec3 deep = vec3(0.01, 0.16, 0.3);
    vec3 lite = vec3(0.08, 0.55, 0.62);
    vec3 c = mix(lite, deep, smoothstep(0.1, 0.5, r));
    c += vec3(0.9, 0.75, 0.6) * smoothstep(0.55, 1.0, wob) * 0.25;
    c += vec3(1.0) * smoothstep(0.85, 1.0, rip) * 0.08 * smoothstep(0.5, 0.2, r);
    float edge = smoothstep(0.42, 0.53, r);
    c = mix(c, vec3(0.85, 0.95, 1.0), edge * (0.45 + 0.3 * sin(t * 2.0 + atan(p.y, p.x) * 5.0)));
    gl_FragColor = vec4(c, 0.88);
  } else {
    float along = vWater.z;
    float across = vWater.y;
    float streak = sin(across * 40.0 + sin(along * 3.0) * 2.0) * 0.5 + 0.5;
    float flow = fract(along * 1.6 - t * 1.4 + streak * 0.3);
    vec3 c = mix(vec3(0.12, 0.55, 0.7), vec3(0.9, 0.97, 1.0), smoothstep(0.55, 1.0, flow) * 0.8 + streak * 0.25);
    float a = (1.0 - smoothstep(0.55, 1.0, along / 3.4)) * smoothstep(0.5, 0.35, abs(across)) * 0.85;
    gl_FragColor = vec4(c, a);
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** ghost tiles: glassy outlines tinted by biome, gold when affordable */
export function ghostMaterial(U: WorldUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
attribute vec2 aGhost; // edge 0..1 across the top (1 = rim), part 0 top / 1 side
attribute vec3 aTint;
attribute vec2 aMode; // buy 0..1, appear 0..1
uniform float uTime;
varying vec2 vGhost;
varying vec3 vTint;
varying vec2 vMode;
varying float vY;
void main() {
  vGhost = aGhost;
  vTint = aTint;
  vMode = aMode;
  vec3 p = position;
  vY = p.y;
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  w.y += sin(uTime * 1.3 + w.x * 0.7 + w.z * 0.5) * 0.03;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
uniform float uTime;
varying vec2 vGhost;
varying vec3 vTint;
varying vec2 vMode;
varying float vY;
void main() {
  float buy = vMode.x;
  vec3 gold = vec3(1.0, 0.8, 0.32);
  vec3 base = mix(vec3(0.85, 0.92, 1.0), gold, buy);
  float a;
  vec3 c;
  if (vGhost.y < 0.5) {
    float e = vGhost.x;
    float line = smoothstep(0.9, 0.955, e) * (1.0 - smoothstep(0.975, 0.995, e));
    float dash = 1.0;
    c = mix(vTint, base, 0.35) * (0.7 + 0.3 * e);
    float scan = sin(e * 18.0 - uTime * (2.0 + buy * 2.0)) * 0.5 + 0.5;
    a = 0.13 + 0.1 * e + scan * 0.05 + buy * 0.04;
    c = mix(c, base * (1.1 + buy * 0.12), line);
    a = max(a, line * (0.45 + buy * 0.15 + 0.15 * sin(uTime * 3.0)) * dash);
  } else {
    float f = clamp(-vY / 0.5, 0.0, 1.0);
    c = mix(base, vTint, 0.4);
    a = (1.0 - f) * (0.18 + buy * 0.08);
  }
  gl_FragColor = vec4(c, a * vMode.y);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** additive tile highlight: a rim line, soft fill and a short curtain of light */
export function glowMaterial(U: WorldUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
attribute vec2 aPart; // edge 0..1 / height 0..1, part 0 floor 1 curtain
attribute vec4 aGlowC; // rgb, strength
varying vec2 vPart;
varying vec4 vC;
void main() {
  vPart = aPart;
  vC = aGlowC;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform float uTime;
varying vec2 vPart;
varying vec4 vC;
void main() {
  float pulse = 0.75 + 0.25 * sin(uTime * 4.0);
  float a;
  if (vPart.y < 0.5) {
    float e = vPart.x;
    a = smoothstep(0.55, 1.0, e) * 0.35 + smoothstep(0.88, 0.97, e) * (1.0 - smoothstep(0.985, 1.0, e)) * 0.9;
  } else {
    float h = vPart.x;
    a = (1.0 - h) * (1.0 - h) * 0.55;
    a *= 0.75 + 0.25 * sin(h * 10.0 - uTime * 3.0);
  }
  // additive: convert the colour first, then scale, so faint edges stay black
  gl_FragColor = vec4(vC.rgb, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a * pulse * vC.a;
}`,
  });
}

/** gpu-animated ambient sparks: halos, embers, fireflies, twinkles, snow, mist */
export function ambientMaterial(U: WorldUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uScale: U.uScale },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
attribute vec4 aData; // kind, seed, size, alpha
attribute vec3 color;
uniform float uTime;
uniform float uScale;
varying vec3 vCol;
varying float vA;
varying float vKind;
void main() {
  float k = aData.x;
  float s = aData.y;
  float sz = aData.z;
  float a = aData.w;
  vec3 p = position;
  float t = uTime;
  if (k < 0.5) {
    a *= (0.7 + 0.3 * sin(t * 2.0 + s * 6.28)) * 0.5;
  } else if (k < 1.5) {
    float f = fract(t * 0.32 + s);
    p.y += f * 1.5;
    p.x += sin(f * 6.0 + s * 20.0) * 0.14;
    p.z += cos(f * 5.0 + s * 13.0) * 0.14;
    a *= smoothstep(0.0, 0.1, f) * (1.0 - f);
    sz *= 1.0 - f * 0.6;
  } else if (k < 2.5) {
    p += vec3(sin(t * 0.43 + s * 20.0) * 0.4, sin(t * 0.61 + s * 9.0) * 0.18, cos(t * 0.37 + s * 14.0) * 0.4);
    a *= smoothstep(0.15, 0.9, sin(t * 1.1 + s * 30.0) * 0.5 + 0.5);
  } else if (k < 3.5) {
    a *= pow(max(0.0, sin(t * 1.4 + s * 40.0)), 8.0);
  } else if (k < 4.5) {
    float f = fract(t * 0.1 + s);
    p.y += (1.0 - f) * 1.3;
    p.x += sin(t * 0.9 + s * 10.0) * 0.12;
    a *= smoothstep(0.0, 0.15, f) * smoothstep(1.0, 0.8, f);
  } else {
    float f = fract(t * 0.22 + s);
    p.y -= f * 0.8;
    p.x += (s - 0.5) * f * 1.5;
    sz *= 0.6 + f * 0.9;
    a *= sin(f * 3.14159);
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = sz * uScale / -mv.z;
  vCol = color;
  vA = a;
  vKind = k;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vCol;
varying float vA;
varying float vKind;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  float g;
  if (vKind < 0.5 || vKind > 4.5) g = exp(-d * d * 3.5) * (1.0 - smoothstep(0.8, 1.0, d));
  else if (vKind > 2.5 && vKind < 3.5) {
    float cr = max(1.0 - abs(q.x) * 14.0, 0.0) * (1.0 - abs(q.y) * 2.0) + max(1.0 - abs(q.y) * 14.0, 0.0) * (1.0 - abs(q.x) * 2.0);
    g = clamp(cr, 0.0, 1.0) + exp(-d * d * 12.0);
  } else g = exp(-d * d * 7.0) * 1.3 + exp(-d * d * 1.5) * 0.25;
  gl_FragColor = vec4(vCol, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= g * vA;
}`,
  });
}

/** tiny flapping birds circling far off; the path and flap are computed on the gpu */
export function birdMaterial(U: WorldUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uHaze: U.uHaze, uCenter: { value: new THREE.Vector3() } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec3 aBird; // index seed, wing weight, side
uniform float uTime;
uniform vec3 uCenter;
varying float vD;
void main() {
  float s = aBird.x;
  float t = uTime * (0.09 + fract(s * 7.3) * 0.04) + s * 6.283;
  // a wide loop far behind the island, never between it and the camera
  float R = 12.0 + fract(s * 3.1) * 8.0;
  vec3 c = uCenter + vec3(cos(t) * R, 2.0 + fract(s * 5.7) * 3.0 + sin(t * 3.0) * 0.5, sin(t) * 4.0 - 26.0);
  vec3 fwd = normalize(vec3(-sin(t) * R, 0.0, cos(t) * 4.0));
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  float flap = sin(uTime * 9.0 + s * 40.0);
  vec3 p = position;
  float y = p.y + abs(p.x) * flap * 0.9 * aBird.y;
  vec3 w = c + side * p.x + vec3(0.0, y, 0.0) + fwd * p.z;
  vD = length(w.xz - uCenter.xz);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uHaze;
varying float vD;
${fogFn}
void main() {
  gl_FragColor = vec4(hazeMix(vec3(0.05, 0.03, 0.07), uHaze, vD * 0.9), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}
