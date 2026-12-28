import { expect, test } from 'vitest';
import light from '../../src/data/light.json' with { type: 'json' };
import map from '../../src/data/map.json' with { type: 'json' };
import { STATION } from '../../src/world/layout.ts';
import { coldPlant, type Plant, readPlant, runningPlant, startMachine, stepPlant } from '../../src/sim/plant.ts';
import { TICKS_PER_SECOND } from '../../src/sim/world.ts';
import { blackOut } from '../../src/ui/testPlant.ts';
import { emergencyLamp } from '../../src/world/emergency.ts';
import { fadeLamps, lampsFor, lightParts, shadowBox } from '../../src/world/light.ts';

const UP = { x: 0, y: 1, z: 0 };
const lamp = { x: 0, y: 3, z: 0 };

test('light falls off away from a lamp', () => {
  const lit = lightParts([lamp], []);
  const under = lit({ x: 0, y: 0, z: 0 }, UP);
  const off = lit({ x: 4, y: 0, z: 0 }, UP);
  const beyond = lit({ x: 40, y: 0, z: 0 }, UP);
  expect(under.glow).toBeGreaterThan(off.glow);
  expect(off.glow).toBeGreaterThan(0);
  // Out there is only the sky.
  expect(beyond).toMatchObject({ glow: 0, sky: under.sky });
  expect(beyond.sky).toBeGreaterThan(0);
});

test('a wall stops lamp light', () => {
  const wall = { minX: 1, maxX: 2, minZ: -5, maxZ: 5, top: 11 };
  expect(lightParts([lamp], [wall])({ x: 4, y: 0, z: 0 }, UP)).toEqual(lightParts([], [])({ x: 4, y: 0, z: 0 }, UP));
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
    expect(lightParts([source], [shadow])(at, normal), shape).toEqual(lightParts([source], [])(at, normal));
  }
});

test('a machine drawn in detail is not shaded by its own box, but still shades what is behind it', () => {
  const box = { minX: 2, maxX: 4, minZ: -1, maxZ: 1, bottom: 0, top: 2 };
  const west = { x: -1, y: 0, z: 0 };
  // On a panel set a little way into the space the machine takes up.
  const panel = { x: 2.2, y: 1, z: 0 };
  expect(lightParts([lamp], [box])(panel, west).glow).toBe(0);
  expect(lightParts([lamp], [box])(panel, west, true).glow).toBe(lightParts([lamp], [])(panel, west).glow);
  expect(lightParts([lamp], [box])({ x: 4.5, y: 0.5, z: 0 }, west, true).glow).toBe(0);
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

/** The plant after so many seconds. */
function after(p: Plant, seconds: number): Plant {
  for (let i = 0; i < seconds * TICKS_PER_SECOND; i++) p = stepPlant(p);
  return p;
}
const lampsOf = (p: Plant) => lampsFor(readPlant(p));

test('the station lamps need the station’s supply, and the emergency lamps only light without it', () => {
  expect(lampsOf(runningPlant(0.6))).toEqual({ station: 1, emergency: 0 });
  // The backup generator is enough.
  expect(lampsOf(startMachine(coldPlant(), 'backupGenerator'))).toEqual({ station: 1, emergency: 0 });
  const dark = after(blackOut(runningPlant(0.6)), 1);
  expect(lampsOf(dark)).toEqual({ station: 0, emergency: 1 });
  expect(lampsOf(after(startMachine(dark, 'backupGenerator'), 1))).toEqual({ station: 1, emergency: 0 });
});

test('the emergency lamps last minutes, then fade, then go out', () => {
  const dark = blackOut(runningPlant(0.6));
  expect(lampsOf(after(dark, 180)).emergency).toBe(1);
  const levels = [265, 280, 295, 301].map((seconds) => lampsOf(after(dark, seconds)).emergency);
  levels.slice(1).forEach((level, i) => expect(level).toBeLessThan(levels[i]!));
  expect(levels[0]).toBeLessThan(1);
  expect(levels.at(-1)).toBe(0);
});

test('lamps fade over a moment, and settle', () => {
  let now = { station: 1, emergency: 0 };
  now = fadeLamps(now, { station: 0, emergency: 1 }, light.fadeSeconds / 2);
  expect(now.station).toBeCloseTo(0.5);
  expect(now.emergency).toBeCloseTo(0.5);
  for (let i = 0; i < 60; i++) now = fadeLamps(now, { station: 0, emergency: 1 }, 1 / 60);
  expect(now).toEqual({ station: 0, emergency: 1 });
});

const { EMERGENCY_LAMPS, SOLIDS, WALL_HEIGHT, DECKS, DECK_THICKNESS, EQUIPMENT } = STATION;

test('every emergency lamp is on a wall, a ceiling or a post, clear of all else', () => {
  for (const lamp of EMERGENCY_LAMPS) {
    const name = `${lamp.x}, ${lamp.y}, ${lamp.z}`;
    const { body, glass } = emergencyLamp({ ...lamp, post: undefined });
    for (const shape of [body, glass]) shape.computeBoundingBox();
    const box = body.boundingBox!.union(glass.boundingBox!);
    const behind = { x: lamp.x - lamp.out.x * 0.06, y: lamp.y - lamp.out.y * 0.06, z: lamp.z - lamp.out.z * 0.06 };
    const holds = [
      ...SOLIDS.filter((s) => s.kind === 'wall').map((s) => ({ ...s, bottom: s.bottom ?? 0, top: s.top ?? WALL_HEIGHT })),
      ...DECKS.map((d) => ({ ...d, bottom: d.top! - DECK_THICKNESS, top: d.top! })),
    ].filter((s) => behind.x > s.minX && behind.x < s.maxX && behind.y > s.bottom && behind.y < s.top && behind.z > s.minZ && behind.z < s.maxZ);
    // A post stands on a floor, or carries on up from a sign's.
    const stands = STATION.SIGNS.some((s) => s.post !== undefined && s.y === lamp.post && s.x === lamp.x && s.z === lamp.z);
    expect(lamp.post === undefined ? holds.length > 0 : stands, name).toBe(true);

    // How far the box round it is from a point.
    const away = (p: { x: number; y: number; z: number }) =>
      Math.hypot(Math.max(0, box.min.x - p.x, p.x - box.max.x), Math.max(0, box.min.y - p.y, p.y - box.max.y), Math.max(0, box.min.z - p.z, p.z - box.max.z));
    for (const { points, radius } of STATION.PIPES) {
      points.slice(1).forEach((to, i) => {
        const from = points[i]!;
        for (let part = 0; part <= 1; part += 0.01) {
          const at = { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, z: from.z + (to.z - from.z) * part };
          expect(away(at), `${name} and a pipe`).toBeGreaterThan(radius + 0.05);
        }
      });
    }
    const meets = (r: { minX: number; maxX: number; minZ: number; maxZ: number; bottom?: number; top?: number }) =>
      box.max.x > r.minX && box.min.x < r.maxX && box.max.z > r.minZ && box.min.z < r.maxZ && box.max.y > (r.bottom ?? 0) && box.min.y < (r.top ?? WALL_HEIGHT);
    for (const e of EQUIPMENT) expect(meets(e), `${name} and ${e.name}`).toBe(false);
    for (const s of STATION.SIGNS) expect(Math.abs(s.y - lamp.y) > 0.4 || Math.hypot(s.x - lamp.x, s.z - lamp.z) > 1.6, `${name} and ${s.text}`).toBe(true);
    for (const l of STATION.LAMPS) expect(away(l), `${name} and a lamp`).toBeGreaterThan(0.4);
    // Over everybody's heads.
    const under = DECKS.filter((d) => lamp.x > d.minX - 1 && lamp.x < d.maxX + 1 && lamp.z > d.minZ - 1 && lamp.z < d.maxZ + 1 && d.top! < lamp.y);
    expect(box.min.y - Math.max(0, ...under.map((d) => d.top!)), name).toBeGreaterThan(2.2);
  }
});
