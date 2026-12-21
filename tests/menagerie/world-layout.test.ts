import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { makeTiles } from '../../src/menagerie/core/island';
import { cameraPos, frameCamera, hash01, hexToWorld, inHex, seeded, worldToHex } from '../../src/menagerie/three/world-layout';

describe('hex ↔ world', () => {
  it('round-trips every island tile and keeps neighbours √3 apart', () => {
    const tiles = makeTiles(5, 'moss');
    for (const t of tiles) {
      const { x, z } = hexToWorld(t.q, t.r);
      expect(worldToHex(x + 0.3, z - 0.2)).toEqual({ q: t.q, r: t.r });
      const n = hexToWorld(t.q + 1, t.r);
      expect(Math.hypot(n.x - x, n.z - z)).toBeCloseTo(Math.sqrt(3));
    }
  });

  it('inHex accepts the centre and corners, rejects points past the edge', () => {
    expect(inHex(0, 0, 0, 0, 1)).toBe(true);
    expect(inHex(0.99, 0, 0, 0, 1)).toBe(true);
    expect(inHex(0, 0.86, 0, 0, 1)).toBe(true);
    expect(inHex(0, 0.9, 0, 0, 1)).toBe(false);
    expect(inHex(0.8, 0.5, 0, 0, 1)).toBe(false);
  });

  it('seeded scenery is stable', () => {
    const a = seeded(42), b = seeded(42);
    for (let i = 0; i < 5; i++) expect(a()).toBe(b());
    expect(hash01(3, 4, 5)).toBe(hash01(3, 4, 5));
    expect(hash01(3, 4, 5)).not.toBe(hash01(4, 3, 5));
  });
});

describe('frameCamera', () => {
  const tilt = (40 * Math.PI) / 180;
  const opts = { tilt, fov: 30, w: 390, h: 844, top: 110, bottom: 190, side: 8 };

  function project(pts: number[], f: ReturnType<typeof frameCamera>) {
    const cam = new THREE.PerspectiveCamera(opts.fov, opts.w / opts.h, 0.1, 1000);
    const p = cameraPos(f, tilt);
    cam.position.set(p.x, p.y, p.z);
    cam.rotation.set(-tilt, 0, 0);
    cam.updateMatrixWorld();
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < pts.length; i += 3) {
      const v = new THREE.Vector3(pts[i], pts[i + 1], pts[i + 2]).project(cam);
      out.push({ x: ((v.x + 1) / 2) * opts.w, y: ((1 - v.y) / 2) * opts.h });
    }
    return out;
  }

  it('fits every point inside the free rect and touches its limiting edge', () => {
    const pts: number[] = [];
    for (const t of makeTiles(9, 'tide')) {
      const { x, z } = hexToWorld(t.q, t.r);
      for (let k = 0; k < 6; k++) pts.push(x + Math.cos((k * Math.PI) / 3), 0, z + Math.sin((k * Math.PI) / 3));
      pts.push(x, -0.5, z);
    }
    const f = frameCamera(pts, opts);
    const s = project(pts, f);
    const minX = Math.min(...s.map((p) => p.x)), maxX = Math.max(...s.map((p) => p.x));
    const minY = Math.min(...s.map((p) => p.y)), maxY = Math.max(...s.map((p) => p.y));
    expect(minX).toBeGreaterThanOrEqual(opts.side - 0.5);
    expect(maxX).toBeLessThanOrEqual(opts.w - opts.side + 0.5);
    expect(minY).toBeGreaterThanOrEqual(opts.top - 0.5);
    expect(maxY).toBeLessThanOrEqual(opts.h - opts.bottom + 0.5);
    // a wide island in portrait is limited by the sides, and centred between them
    expect(Math.min(minX - opts.side, opts.w - opts.side - maxX)).toBeLessThan(1);
    expect(Math.abs(minX - opts.side - (opts.w - opts.side - maxX))).toBeLessThan(1);
    expect(Math.abs(minY - opts.top - (opts.h - opts.bottom - maxY))).toBeLessThan(1);
  });

  it('pulls back as the island grows', () => {
    const ring = (n: number) => {
      const pts: number[] = [];
      for (let q = -n; q <= n; q++)
        for (let r = -n; r <= n; r++) {
          if (Math.abs(q + r) > n) continue;
          const { x, z } = hexToWorld(q, r);
          pts.push(x, 0, z);
        }
      return pts;
    };
    expect(frameCamera(ring(3), opts).w).toBeGreaterThan(frameCamera(ring(1), opts).w);
  });
});
