import { expect, test } from 'vitest';
import doors from '../../src/data/doors.json' with { type: 'json' };
import turbine from '../../src/data/turbine-hall.json' with { type: 'json' };
import { ARM, GRIP, HUB_UP } from '../../src/world/breakers.ts';
import { PLATE_LETTERS } from '../../src/world/textures.ts';
import { apart } from './rects.ts';

// The same rules as art/doors.py, on the table itself.
interface Rect {
  name: string;
  kind: string;
  left: number;
  foot: number;
  right: number;
  top: number;
}
type Plan = { w: number; h: number; items: Record<string, (string | number)[]> };

const plans = doors.doors as unknown as Record<string, Plan>;
const { gap, edge, signToLamp, onTheEdge } = doors.rules;
const rounding = 1e-4;

const rects = (plan: Plan): Rect[] =>
  Object.entries(plan.items).map(([name, [kind, x, y, w, h]]) => ({
    name,
    kind: kind as string,
    left: (x as number) - (w as number) / 2,
    foot: (y as number) - (h as number) / 2,
    right: (x as number) + (w as number) / 2,
    top: (y as number) + (h as number) / 2,
  }));

function faults({ w, h }: Plan, all: Rect[]): string[] {
  const found: string[] = [];
  all.forEach((a, i) => {
    const margin = Math.min(a.left, a.foot, w - a.right, h - a.top);
    if (!onTheEdge.includes(a.kind) && margin < edge - rounding) found.push(`${a.name} is near the edge`);
    for (const b of all.slice(i + 1)) {
      const space = apart([a.left, a.foot, a.right - a.left, a.top - a.foot], [b.left, b.foot, b.right - b.left, b.top - b.foot]);
      const needs = [a.kind, b.kind].sort().join() === 'lamps,sign' ? signToLamp : gap;
      if (space < needs - rounding) found.push(`${a.name} and ${b.name} are too close`);
    }
    if (a.kind !== 'name') return;
    for (const b of all) {
      if (b !== a && !onTheEdge.includes(b.kind) && b.top > a.foot - gap + rounding) found.push(`${b.name} is in the band of the name plate`);
    }
  });
  return found;
}

test('nothing on any door overlaps, crowds another or runs to the edge', () => {
  expect(Object.keys(plans).length).toBeGreaterThan(20);
  for (const [kind, plan] of Object.entries(plans)) expect(faults(plan, rects(plan)), kind).toEqual([]);
});

test('the door rules find a clash', () => {
  const plan: Plan = { w: 0.5, h: 0.5, items: { name: ['name', 0.25, 0.4, 0.3, 0.1], meter: ['meter', 0.25, 0.3, 0.2, 0.2], sign: ['sign', 0.06, 0.12, 0.1, 0.1], lamps: ['lamps', 0.2, 0.12, 0.04, 0.04] } };
  expect(faults(plan, rects(plan))).toEqual([
    'name and meter are too close',
    'meter is in the band of the name plate',
    'sign is near the edge',
    'sign and lamps are too close',
  ]);
});

test('the handle the game draws on a breaker stays on the plate the table gives it, up and tripped', () => {
  const plate = rects(plans['switchgear breaker middle']!).find((r) => r.name === 'handle')!;
  // The door's foot is this far up, and the hub is in the middle of the plate.
  const hub = HUB_UP - 0.63;
  const middle = (plate.left + plate.right) / 2;
  expect(middle).toBeCloseTo(plans['switchgear breaker middle']!.w / 2, 5);
  // The grip ends a little past the arm.
  const reach = ARM.long + 0.01;
  expect(GRIP.long).toBeLessThan(ARM.long);
  expect(hub + reach).toBeLessThanOrEqual(plate.top + rounding);
  expect(hub - ARM.wide / 2).toBeGreaterThanOrEqual(plate.foot);
  expect(reach).toBeLessThanOrEqual(plate.right - middle + rounding);
});

test('the dial the game turns at the generator breaker is where the table puts the meter', () => {
  const [, , y, wide] = plans['generator breaker meters']!.items.match as [string, number, number, number];
  expect(turbine.matchDial.height).toBeCloseTo(1.23 + y, 3);
  // A meter's case is a little wider than its face.
  expect(turbine.matchDial.radius).toBeCloseTo(wide / 2 / 1.12, 3);
});

/** How tall a capital is on a plate, in metres, taking a letter to be 0.58 as wide as it is high. */
function capitals(words: string, wide: number, tall: number): number {
  const lines = words.split('|');
  const across = (64 * wide) / tall;
  const room = across - Math.min(52, across * 0.18);
  return Math.min(...lines.map((line, i) => (Math.min(PLATE_LETTERS[lines.length - 1]![i]!, room / (line.length * 0.58)) / 64) * tall * 0.72));
}

test('every plate on a door has room for the longest name it will carry', () => {
  // The American terms the plates change to later (docs/SIGNAGE.md).
  const longest: [door: string, item: string, words: string][] = [
    ['switchgear breaker top', 'name', 'Motor control center|MCC1'],
    ['switchgear supply top', 'name', 'Station service transformer|Supply from T2'],
    ['switchgear drawer', 'name', 'Lights and receptacles'],
    ['motor cabinet unit 3', 'name', 'Circulating|water pump A'],
    ['motor cabinet unit 4', 'name', 'Welding|receptacles'],
    ['motor cabinet main', 'name', 'Motor control|center|MCC1 · 480 V'],
    ['motor cabinet end, left', 'name', 'Motor control|center|MCC1'],
    ['transfer switch', 'sourceA', 'Station service|transformer'],
    ['battery panel', 'label0', 'Emergency|lights'],
    ['battery switch', 'name', 'Battery|disconnect'],
  ];
  for (const [door, item, words] of longest) {
    const [, , , wide, tall] = plans[door]!.items[item] as [string, number, number, number, number];
    // The battery switch is a small box, and its plate the smallest there is.
    expect(capitals(words, wide, tall), `${door}: ${words}`).toBeGreaterThan(door === 'battery switch' ? 0.012 : 0.015);
  }
});
