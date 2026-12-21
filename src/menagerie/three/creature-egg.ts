import * as THREE from 'three';
import { ELEMENTS, FAMILIES, type Genome } from '../core/types';
import type { EggRig } from './api';
import { Builder } from './creature-geo';
import { creatureUniforms, eggMaterial, LIGHT } from './creature-mat';
import { colorsOf } from './creature-parts';
import { hashStr, keyOf } from './creature-rig';

export const EGG_H = 0.72;
const EGG_R = 0.27;
/** must match the crack seam in the shader */
const SEAM = 0.47;
const ZIG = 0.035;
const SEG = 18;
const PATTERN_BY_FAMILY = [1, 2, 5, 4, 1, 2, 4, 5];

function profile(y: number): { r: number; nx: number; ny: number } {
  const th = Math.acos(Math.max(-1, Math.min(1, 1 - (2 * y) / EGG_H)));
  const s = Math.sin(th), c = Math.cos(th);
  const r = EGG_R * s * (1 + 0.12 * c);
  const dr = EGG_R * (c * (1 + 0.12 * c) - 0.12 * s * s);
  const dy = (EGG_H / 2) * s;
  const l = Math.hypot(dy, dr) || 1;
  return { r, nx: dy / l, ny: -dr / l };
}

const seamY = (i: number): number => SEAM + ZIG * (i % 2 ? -1 : 1);

function eggGeometry(base: THREE.Color, top: THREE.Color): THREE.BufferGeometry {
  const b = new Builder();
  const part = (rows: number, lo: (i: number) => number, hi: (i: number) => number, bone: number) => {
    const pos: number[] = [], nor: number[] = [], idx: number[] = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= SEG; i++) {
        const y = lo(i) + (hi(i) - lo(i)) * (j / rows);
        const a = (i / SEG - 0.5) * Math.PI * 2;
        const pr = profile(Math.max(1e-4, Math.min(EGG_H - 1e-4, y)));
        pos.push(Math.sin(a) * pr.r, y, Math.cos(a) * pr.r);
        nor.push(Math.sin(a) * pr.nx, pr.ny, Math.cos(a) * pr.nx);
      }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < SEG; i++) {
        const a = j * (SEG + 1) + i, c = a + SEG + 1;
        idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    b.add(g, new THREE.Matrix4(), base, bone, { skin: 1, gloss: 0.7 }, (l, out) => out.c.lerp(top, THREE.MathUtils.smoothstep(l.y, 0.2, 0.7) * 0.5));
  };
  part(10, () => 0, seamY, 0);
  part(6, seamY, () => EGG_H, 1);
  return b.build();
}

export function makeEgg(g: Genome): EggRig & { cap: THREE.Bone; shell: THREE.Bone; mesh: THREE.SkinnedMesh } {
  const C = colorsOf(g);
  const key = keyOf(g);
  const seed = hashStr(key);
  const base = C.elemLight.clone().lerp(C.main, 0.62);
  const geo = eggGeometry(base, C.main.clone().lerp(C.elemLight, 0.2));
  const u = creatureUniforms();
  u.uAcc.value.copy(C.elem).lerp(C.acc, 0.35);
  u.uBelly.value.copy(C.elemLight);
  u.uGlowCol.value.copy(C.glow);
  u.uGlowCol2.value.copy(C.glow2);
  const ei = ELEMENTS.indexOf(g.element);
  u.uEl.value.set(0.8, 70, 0.08, g.element === 'ember' ? 9 : ei);
  u.uPattern.value = PATTERN_BY_FAMILY[FAMILIES.indexOf(g.family)];
  u.uEgg.value = 1;
  u.uSeed.value = (seed % 89) + 0.5;
  u.uBodyC.value.set(0, EGG_H / 2, 0);
  u.uBodyR.value.set(EGG_R, EGG_H / 2, EGG_R);
  u.uFaceDir.value.set(0, 0, 0);
  const mat = eggMaterial(u);
  const shell = new THREE.Bone();
  const cap = new THREE.Bone();
  cap.position.set(0, SEAM, 0);
  shell.add(cap);
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.add(shell);
  mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([shell, cap]);
  mesh.bind(skeleton);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, EGG_H / 2, 0), 0.6);
  mesh.castShadow = true;
  const root = new THREE.Group();
  root.add(mesh);
  const ph = (seed % 100) / 16;
  return {
    root,
    cap,
    shell,
    mesh,
    update(t, _dt, crack) {
      LIGHT.uTime.value = t;
      const c = Math.max(0, Math.min(1, crack));
      u.uCrack.value = c;
      // rests, then wobble bursts that grow with the crack
      const amp = 0.015 + c * c * 0.2;
      const f = 3 + c * 9;
      const burst = c < 0.15 ? 0.4 : Math.pow(Math.max(0, Math.sin(t * (0.8 + c * 1.6) + ph)), 3);
      shell.rotation.z = Math.sin(t * f + ph) * amp * burst;
      shell.rotation.x = Math.sin(t * f * 0.7 + ph * 2) * amp * 0.5 * burst;
      shell.position.y = c > 0.75 ? Math.pow(Math.max(0, Math.sin(t * 7 + ph)), 6) * 0.04 * (c - 0.75) * 4 : 0;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      skeleton.dispose();
    },
  };
}
