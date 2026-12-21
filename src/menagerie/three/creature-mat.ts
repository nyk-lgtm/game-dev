import * as THREE from 'three';

/** lighting every creature material reads; world/showcase may retint it (world space) */
export const LIGHT = {
  uLightDir: { value: new THREE.Vector3(0.62, 0.66, 0.42).normalize() },
  uKey: { value: new THREE.Color(1.1, 1.0, 0.86) },
  uShadow: { value: new THREE.Color(0.56, 0.52, 0.74) },
  uSky: { value: new THREE.Color(0.2, 0.22, 0.3) },
  uGround: { value: new THREE.Color(0.16, 0.12, 0.08) },
  uRim: { value: new THREE.Color(1.0, 0.95, 0.9) },
  uRimK: { value: 0.55 },
  uTime: { value: 0 },
};

export interface LightPreset {
  dir: THREE.Vector3;
  key: THREE.Color;
  shadow: THREE.Color;
  sky: THREE.Color;
  ground: THREE.Color;
  rim: THREE.Color;
  rimK: number;
}

export function saveLight(): LightPreset {
  return {
    dir: LIGHT.uLightDir.value.clone(),
    key: LIGHT.uKey.value.clone(),
    shadow: LIGHT.uShadow.value.clone(),
    sky: LIGHT.uSky.value.clone(),
    ground: LIGHT.uGround.value.clone(),
    rim: LIGHT.uRim.value.clone(),
    rimK: LIGHT.uRimK.value,
  };
}

export function applyLight(p: LightPreset): void {
  LIGHT.uLightDir.value.copy(p.dir).normalize();
  LIGHT.uKey.value.copy(p.key);
  LIGHT.uShadow.value.copy(p.shadow);
  LIGHT.uSky.value.copy(p.sky);
  LIGHT.uGround.value.copy(p.ground);
  LIGHT.uRim.value.copy(p.rim);
  LIGHT.uRimK.value = p.rimK;
}

export const STUDIO: LightPreset = {
  dir: new THREE.Vector3(0.55, 0.75, 0.6).normalize(),
  key: new THREE.Color(1.12, 1.06, 0.98),
  shadow: new THREE.Color(0.6, 0.55, 0.8),
  sky: new THREE.Color(0.24, 0.24, 0.32),
  ground: new THREE.Color(0.18, 0.14, 0.12),
  rim: new THREE.Color(1.0, 0.92, 1.0),
  rimK: 0.75,
};

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>
attribute vec3 aCol;
attribute vec4 aMat;
varying vec3 vCol;
varying vec4 vMat;
varying vec3 vObj;
varying vec3 vObjN;
varying vec3 vN;
varying vec3 vW;
void main() {
  vCol = aCol;
  vMat = aMat;
  vObj = position;
  vObjN = normal;
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * objectNormal);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uLightDir, uKey, uShadow, uSky, uGround, uRim;
uniform float uRimK, uTime;
uniform vec3 uAcc, uBelly, uGlowCol, uGlowCol2;
uniform vec4 uEl;        // spec, sharpness, softness, element id
uniform float uPattern, uMark, uPatGlow, uShimmer, uAlpha, uSeed;
uniform vec3 uBodyC, uBodyR, uFaceDir;
uniform float uEgg, uCrack;
varying vec3 vCol;
varying vec4 vMat;
varying vec3 vObj;
varying vec3 vObjN;
varying vec3 vN;
varying vec3 vW;

float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 hash33(vec3 p) { return vec3(hash3(p), hash3(p + 17.31), hash3(p + 41.7)); }

// distance to the nearest jittered cell point; edge = gap to the second nearest
vec2 cells(vec3 p, float jit) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = g + 0.5 + (hash33(i + g + uSeed) - 0.5) * jit - f;
    float d = dot(o, o);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(sqrt(d1), sqrt(d2) - sqrt(d1));
}

float aastep(float e, float x) { float w = fwidth(x) * 0.75 + 1e-4; return smoothstep(e - w, e + w, x); }

float star4(vec2 p, float r) {
  p = abs(p);
  return (p.x * p.y * 6.0 + max(p.x, p.y)) - r;
}

vec3 hueShift(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}

void main() {
  vec3 base = vCol;
  float skin = vMat.x;
  float glow = vMat.y;
  vec3 emit = vec3(0.0);
  vec3 on = normalize(vObjN);
  vec3 rel = (vObj - uBodyC) / uBodyR;
  // keep coats off the face
  float faceAway = 1.0 - smoothstep(0.45, 0.8, dot(normalize(vObj - uBodyC), uFaceDir));
  if (skin > 0.75) {
    float m = 0.0;
    vec3 pc = uAcc;
    int pat = int(uPattern + 0.5);
    if (pat == 0) {
      float b = dot(on, normalize(vec3(0.0, -0.75, 0.66)));
      m = aastep(0.25, b + 0.08 * sin(vObj.x * 30.0)) ;
      pc = uBelly;
    } else if (pat == 1) {
      vec2 c = cells(vObj * 7.5, 0.8);
      float r = 0.2 + 0.12 * hash3(floor(vObj * 7.5) + 3.0);
      m = (1.0 - aastep(r, c.x)) * smoothstep(-0.55, -0.15, on.y) * faceAway;
    } else if (pat == 2) {
      float s = sin(vObj.z * 26.0 + sin(vObj.x * 9.0 + vObj.y * 6.0) * 1.1);
      float w = mix(0.95, 0.35, smoothstep(-0.3, 0.9, on.y));
      m = aastep(w, s) * smoothstep(-0.35, 0.05, on.y) * faceAway;
    } else if (pat == 3) {
      float t = on.y * 0.8 + rel.y * 0.4 - rel.z * 0.15;
      m = smoothstep(0.05, 0.75, t);
      pc = mix(uAcc, uAcc * 0.8, 0.0);
      m *= faceAway * 0.95;
    } else if (pat == 4) {
      vec2 c = cells(vObj * 22.0, 0.9);
      float keep = step(0.45, hash3(floor(vObj * 22.0) + 7.0));
      m = (1.0 - aastep(0.16, c.x)) * keep * smoothstep(-0.1, 0.3, on.y);
      pc = mix(uBelly, vec3(1.0), 0.3);
    } else {
      float s = sin(rel.z * 9.4 + 1.2);
      m = aastep(0.35, s) * faceAway;
    }
    base = mix(base, pc, m);
    emit += pc * m * uPatGlow * (0.6 + 0.4 * sin(uTime * 2.2));

    int mk = int(uMark + 0.5);
    float mg = 0.0;
    if (mk == 1) {
      vec3 q = vObj * 6.0;
      vec3 ci = floor(q);
      vec3 o = fract(q) - 0.5 - (hash33(ci + 9.0) - 0.5) * 0.4;
      vec3 t1 = normalize(cross(on, vec3(0.0, 0.0, 1.0) + 1e-3));
      vec3 t2 = cross(on, t1);
      float d = star4(vec2(dot(o, t1), dot(o, t2)), 0.12 + 0.06 * hash3(ci));
      mg = (1.0 - aastep(0.0, d)) * step(0.62, hash3(ci + 2.0)) * smoothstep(0.0, 0.4, on.y) * faceAway;
    } else if (mk == 2) {
      vec2 p = vec2(vObj.z - uBodyC.z, vObj.y - uBodyC.y) / (min(uBodyR.y, uBodyR.z) * 0.7);
      float side = smoothstep(0.35, 0.6, abs(on.x));
      float ring = abs(length(p) - 0.62);
      vec2 a = abs(p);
      float tri = max(a.x * 0.866 + p.y * 0.5, -p.y) - 0.3;
      mg = (1.0 - aastep(0.06, ring) + 1.0 - aastep(0.05, abs(tri))) * side;
    } else if (mk == 3) {
      float c = fract((vObj.z * 1.0 - abs(vObj.x) * 0.9) * 7.0);
      mg = (1.0 - aastep(0.16, abs(c - 0.5))) * smoothstep(0.35, 0.7, on.y) * faceAway;
    }
    mg = clamp(mg, 0.0, 1.0);
    base = mix(base, mix(uGlowCol, vec3(1.0), 0.45), mg);
    emit += uGlowCol * mg * (0.55 + 0.3 * sin(uTime * 3.0 + vObj.x * 6.0));

    int el = int(uEl.w + 0.5);
    if (el == 1) {
      // ember: glowing cracks on the back
      vec2 c = cells(vObj * 9.0, 0.9);
      float k = (1.0 - aastep(0.06, c.y)) * smoothstep(0.1, 0.7, on.y) * faceAway;
      float pulse = 0.65 + 0.35 * sin(uTime * 2.6 + vObj.z * 8.0);
      base = mix(base, uGlowCol, k * 0.85);
      emit += uGlowCol * k * pulse * 0.9;
    }
  }

  if (uEgg > 0.5) {
    float ang = atan(vObj.x, vObj.z);
    float u = (ang / 6.2831853 + 0.5) * 18.0;
    float zig = abs(fract(u * 0.5) * 2.0 - 1.0);
    float seamY = 0.47 + 0.035 * (2.0 * zig - 1.0);
    float reveal = step(abs(ang) / 3.14159, uCrack * 1.25 - 0.05);
    float line = (1.0 - aastep(0.006 + 0.004 * uCrack, abs(vObj.y - seamY))) * reveal;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float a0 = -2.4 + fi * 1.55 + uSeed * 0.3;
      float da = ang - a0;
      float yy = seamY - vObj.y;
      float wig = 0.03 * sin(yy * 60.0 + fi);
      float br = (1.0 - aastep(0.009, abs(da * 0.35 - wig))) * step(0.0, yy) * step(yy, 0.08 + 0.12 * uCrack);
      line += br * step(0.35 + fi * 0.15, uCrack);
    }
    line = clamp(line, 0.0, 1.0);
    base = mix(base, vec3(0.18, 0.12, 0.2), line);
    emit += uGlowCol * line * (0.4 + 1.6 * uCrack * uCrack) * (0.75 + 0.25 * sin(uTime * 9.0));
    if (!gl_FrontFacing) { base = mix(uBelly, vec3(1.0), 0.5); }
  }

  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vW);
  vec3 L = normalize(uLightDir);
  float ndl = dot(N, L);
  float soft = uEl.z + vMat.w * 0.35;
  float lit = smoothstep(-0.12 - soft, 0.28 + soft * 0.5, ndl);
  vec3 shadowC = base * uShadow;
  // warm bleed at the terminator: cheap subsurface
  float term = (1.0 - abs(ndl * 1.6 - 0.15));
  shadowC += base * vec3(0.32, 0.1, 0.06) * clamp(term, 0.0, 1.0) * 0.55;
  vec3 col = mix(shadowC, base * uKey, lit);
  // less fill on the lit side keeps the form readable at icon size
  col += base * mix(uGround, uSky, N.y * 0.5 + 0.5) * mix(0.55, 0.28, lit);

  float ndv = max(dot(N, V), 0.0);
  vec3 H = normalize(L + V);
  float gloss = vMat.z;
  float sp = pow(max(dot(N, H), 0.0), uEl.y * (0.4 + gloss));
  sp = smoothstep(0.3, 0.75, sp) * uEl.x * gloss;
  col += uKey * sp * 0.55;

  float fr = pow(1.0 - ndv, 3.0);
  float rimSide = 0.35 + 0.65 * smoothstep(-0.6, 0.4, -dot(N, L) * 0.5 + 0.3);
  col += uRim * fr * uRimK * rimSide * (0.6 + vMat.w * 0.6) * mix(vec3(1.0), base * 1.6 + 0.2, 0.35);

  if (int(uEl.w + 0.5) == 3) {
    vec3 gq = floor(vObj * 70.0);
    float tw = step(0.985, hash3(gq)) * (0.5 + 0.5 * sin(uTime * 4.0 + hash3(gq + 1.0) * 30.0));
    col += vec3(1.2) * tw * smoothstep(0.1, 0.6, ndl) * step(0.5, skin);
  }

  if (uShimmer > 0.5) {
    float band = sin(dot(vW, vec3(2.0, 3.0, 1.0)) * 2.4 - uTime * 2.2);
    float sweep = smoothstep(0.82, 1.0, band);
    vec3 irid = 0.5 + 0.5 * cos(6.2831 * (fr * 1.3 + vObj.y * 1.5 + uTime * 0.15) + vec3(0.0, 2.1, 4.2));
    if (uShimmer > 2.5) col += irid * (fr * 0.55 + sweep * 0.2) * step(0.2, skin);
    else if (uShimmer > 1.5) col += uGlowCol2 * (sweep * 0.32 + fr * 0.18) * step(0.2, skin);
    else col += vec3(1.0) * sweep * 0.14 * step(0.2, skin);
  }

  col = mix(col, base * 1.15 + emit * 0.2, glow * 0.85);
  col += emit;
  float a = 1.0;
  if (uAlpha < 0.99) a = clamp(uAlpha + fr * 0.55 + sp * 0.5, 0.0, 1.0);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface CreatureUniforms {
  [k: string]: THREE.IUniform;
  uAcc: { value: THREE.Color };
  uBelly: { value: THREE.Color };
  uGlowCol: { value: THREE.Color };
  uGlowCol2: { value: THREE.Color };
  uEl: { value: THREE.Vector4 };
  uPattern: { value: number };
  uMark: { value: number };
  uPatGlow: { value: number };
  uShimmer: { value: number };
  uAlpha: { value: number };
  uSeed: { value: number };
  uBodyC: { value: THREE.Vector3 };
  uBodyR: { value: THREE.Vector3 };
  uFaceDir: { value: THREE.Vector3 };
  uEgg: { value: number };
  uCrack: { value: number };
}

export function creatureUniforms(): CreatureUniforms {
  return {
    uAcc: { value: new THREE.Color() },
    uBelly: { value: new THREE.Color() },
    uGlowCol: { value: new THREE.Color() },
    uGlowCol2: { value: new THREE.Color() },
    uEl: { value: new THREE.Vector4(0.6, 60, 0.1, 0) },
    uPattern: { value: 0 },
    uMark: { value: 0 },
    uPatGlow: { value: 0 },
    uShimmer: { value: 0 },
    uAlpha: { value: 1 },
    uSeed: { value: 0 },
    uBodyC: { value: new THREE.Vector3(0, 0.4, 0) },
    uBodyR: { value: new THREE.Vector3(0.3, 0.3, 0.3) },
    uFaceDir: { value: new THREE.Vector3(0, 0, 1) },
    uEgg: { value: 0 },
    uCrack: { value: 0 },
  };
}

/** the opaque and the translucent creature materials sharing one set of uniforms */
export function creatureMaterials(u: CreatureUniforms): [THREE.ShaderMaterial, THREE.ShaderMaterial] {
  const uniforms = { ...THREE.UniformsLib.fog, ...LIGHT, ...u };
  const opaque = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, fog: true, side: THREE.FrontSide, toneMapped: false });
  const glassU = { ...uniforms, uAlpha: { value: 0.45 } };
  const glass = new THREE.ShaderMaterial({
    uniforms: glassU,
    vertexShader: VERT,
    fragmentShader: FRAG,
    fog: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  return [opaque, glass];
}

export function eggMaterial(u: CreatureUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsLib.fog, ...LIGHT, ...u },
    vertexShader: VERT,
    fragmentShader: FRAG,
    fog: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

// ---------------------------------------------------------------- particles

const FX_VERT = /* glsl */ `
uniform float uPx, uOrtho;
attribute float aSize;
attribute vec4 aColor;
attribute float aShape;
varying vec4 vColor;
varying float vShape;
void main() {
  vColor = aColor;
  vShape = aShape;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPx / (uOrtho > 0.5 ? 1.0 : max(0.05, -mv.z));
}
`;

const FX_FRAG = /* glsl */ `
varying vec4 vColor;
varying float vShape;
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  p.y = -p.y;
  int s = int(vShape + 0.5);
  float a = 0.0;
  float add = 1.0;
  vec3 c = vColor.rgb;
  if (s == 0) {
    a = pow(max(0.0, 1.0 - length(p)), 2.0);
  } else if (s == 1) {
    vec2 q = abs(p);
    float st = max(0.0, 1.0 - (q.x * q.y * 14.0 + (q.x + q.y) * 0.9));
    a = pow(st, 1.5) + pow(max(0.0, 1.0 - length(p) * 2.6), 2.0);
  } else if (s == 2) {
    vec2 q = p * 1.15;
    q.y += 0.25;
    q.y -= sqrt(abs(q.x)) * 0.55;
    float d = length(q) - 0.7;
    a = 1.0 - smoothstep(-0.06, 0.06, d);
    add = 0.0;
    c = mix(c, vec3(1.0), smoothstep(0.25, -0.1, length(p - vec2(-0.3, 0.3)) - 0.05) * 0.8);
  } else if (s == 3) {
    float d = min(min(seg(p, vec2(-0.5, 0.5), vec2(0.5, 0.5)), seg(p, vec2(0.5, 0.5), vec2(-0.5, -0.5))), seg(p, vec2(-0.5, -0.5), vec2(0.5, -0.5)));
    a = 1.0 - smoothstep(0.1, 0.2, d);
    add = 0.0;
  } else if (s == 4) {
    float r = length(vec2(p.x, p.y * 3.2));
    a = (1.0 - smoothstep(0.0, 0.12, abs(r - 0.8))) + 0.5 * pow(max(0.0, 1.0 - abs(r - 0.8) * 3.0), 3.0);
  } else if (s == 5) {
    float r = length(p);
    a = (1.0 - smoothstep(0.08, 0.16, abs(r - 0.78))) * 0.9 + (1.0 - smoothstep(0.0, 0.22, length(p - vec2(-0.32, 0.32)))) ;
    add = 0.4;
  } else {
    float r = length(p);
    a = 1.0 - smoothstep(0.75, 1.0, r);
    add = 0.0;
    c *= 0.8 + 0.4 * (1.0 - r);
  }
  a *= vColor.a;
  if (a < 0.003) discard;
  // premultiplied: add = 1 is pure additive glow, 0 is an ordinary sticker
  gl_FragColor = vec4(c * a, a * (1.0 - add));
}
`;

export const FX_UNIFORMS = { uPx: { value: 600 }, uOrtho: { value: 0 } };

let fxMat: THREE.ShaderMaterial | null = null;
export function fxMaterial(): THREE.ShaderMaterial {
  if (!fxMat)
    fxMat = new THREE.ShaderMaterial({
      uniforms: FX_UNIFORMS,
      vertexShader: FX_VERT,
      fragmentShader: FX_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      premultipliedAlpha: true,
    });
  return fxMat;
}

export const SHAPE = { glow: 0, sparkle: 1, heart: 2, z: 3, halo: 4, bubble: 5, disc: 6 } as const;
