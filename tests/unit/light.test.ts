import { expect, test } from 'vitest';
import light from '../../src/data/light.json' with { type: 'json' };
import map from '../../src/data/map.json' with { type: 'json' };
import { STATION } from '../../src/world/layout.ts';
import { lighting, shadowBox } from '../../src/world/light.ts';

const UP = { x: 0, y: 1, z: 0 };
const bright = (c: readonly number[]) => c[0]! + c[1]! + c[2]!;
const lamp = { x: 0, y: 3, z: 0 };

test('light falls off away from a lamp', () => {
  const lit = lighting([lamp], []);
  const under = bright(lit({ x: 0, y: 0, z: 0 }, UP));
  const off = bright(lit({ x: 4, y: 0, z: 0 }, UP));
  const beyond = bright(lit({ x: 40, y: 0, z: 0 }, UP));
  expect(under).toBeGreaterThan(off);
  expect(off).toBeGreaterThan(beyond);
  expect(beyond).toBeGreaterThan(0);
});

test('a wall stops lamp light', () => {
  const wall = { minX: 1, maxX: 2, minZ: -5, maxZ: 5, top: 11 };
  const dark = bright(lighting([], [])({ x: 4, y: 0, z: 0 }, UP));
  expect(bright(lighting([lamp], [wall])({ x: 4, y: 0, z: 0 }, UP))).toBe(dark);
});

test('a round machine does not stand in its own light', () => {
  for (const shape of ['round', 'lieX', 'lieZ']) {
    const box = { minX: 2, maxX: 4, minZ: -1, maxZ: 1, bottom: 0, top: 2, shape };
    const shadow = shadowBox(box)!;
    // A point on the curved side nearest the lamp, part way round.
    const slant = Math.SQRT1_2;
    const at = shape === 'lieZ' ? { x: 3 - slant, y: 1 + slant, z: 0 } : shape === 'lieX' ? { x: 3, y: 1 + slant, z: -slant } : { x: 3 - slant, y: 1, z: -slant };
    const normal = shape === 'lieZ' ? { x: -slant, y: slant, z: 0 } : shape === 'lieX' ? { x: 0, y: slant, z: -slant } : { x: -slant, y: 0, z: -slant };
    const source = shape === 'lieX' ? { x: 3, y: 3, z: -3 } : { x: 0, y: 3, z: shape === 'round' ? -3 : 0 };
    expect(lighting([source], [shadow])(at, normal), shape).toEqual(lighting([source], [])(at, normal));
  }
});

test('every area has a lamp within reach of its floor', () => {
  for (const area of map.areas) {
    const near = STATION.LAMPS.some((l) => {
      const x = Math.max(area.x, Math.min(area.x + area.w, l.x));
      const z = Math.max(area.z, Math.min(area.z + area.d, l.z));
      return l.y > area.height && Math.hypot(l.x - x, l.y - area.height, l.z - z) < light.lamp.reach * 0.6;
    });
    expect(near, area.name).toBe(true);
  }
});

test('no lamp is buried in a wall, a deck or a machine', () => {
  for (const l of STATION.LAMPS) {
    const inside = STATION.SOLIDS.some(
      (s) => l.x > s.minX && l.x < s.maxX && l.z > s.minZ && l.z < s.maxZ && l.y > (s.bottom ?? 0) && l.y < (s.top ?? STATION.WALL_HEIGHT),
    );
    const decked = STATION.DECKS.some(
      (d) => l.x > d.minX && l.x < d.maxX && l.z > d.minZ && l.z < d.maxZ && l.y <= d.top! && l.y >= d.top! - STATION.DECK_THICKNESS,
    );
    expect(inside || decked, `${l.x}, ${l.y}, ${l.z}`).toBe(false);
  }
});
