import { readFileSync } from 'node:fs';
import { Matrix4, Vector3 } from 'three';
import { expect, test } from 'vitest';
import yards from '../../src/data/yards.json' with { type: 'json' };
import { fenceSections, sectionMatrix } from '../../src/world/fence.ts';
import { STATION } from '../../src/world/layout.ts';
import { modelName } from '../../src/world/models.ts';
import { BUILDING, outdoors } from '../../src/world/rooms.ts';

interface Gltf {
  nodes: { name: string; mesh: number }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[] }[];
}
const bytes = readFileSync(new URL('../../src/assets/models/yards.glb', import.meta.url));
const models = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as Gltf;

/** The space a model takes up, from its middle. */
function extent(name: string): { min: number[]; max: number[] } {
  const node = models.nodes.find((n) => n.name === name);
  expect(node, name).toBeDefined();
  const parts = models.meshes[node!.mesh]!.primitives.map((p) => models.accessors[p.attributes.POSITION]!);
  return { min: [0, 1, 2].map((a) => Math.min(...parts.map((p) => p.min[a]!))), max: [0, 1, 2].map((a) => Math.max(...parts.map((p) => p.max[a]!))) };
}

test('every machine out of doors has a model that fits the box it stands in', () => {
  const own = STATION.EQUIPMENT.filter((e) => outdoors((e.minX + e.maxX) / 2, (e.minZ + e.maxZ) / 2));
  expect(own.length).toBeGreaterThan(8);
  for (const e of own) {
    const { min, max } = extent(modelName.of(e));
    const size = [(e.maxX - e.minX) / 2, e.top - e.bottom, (e.maxZ - e.minZ) / 2];
    for (const axis of [0, 1, 2]) {
      expect(max[axis]!, e.name).toBeLessThan(size[axis]! + 0.003);
      expect(min[axis]!, e.name).toBeGreaterThan((axis === 1 ? 0 : -size[axis]!) - 0.003);
    }
  }
});

test('the box the outside walls are built round is where the map has walls', () => {
  const walls = STATION.SOLIDS.filter((s) => s.kind === 'wall');
  expect(BUILDING.minX).toBe(Math.min(...walls.map((w) => w.minX)));
  expect(BUILDING.maxX).toBe(Math.max(...walls.map((w) => w.maxX)));
  expect(BUILDING.minZ).toBe(Math.min(...walls.map((w) => w.minZ)));
  expect(BUILDING.maxZ).toBe(Math.max(...walls.map((w) => w.maxZ)));
  expect(yards.building.top).toBeGreaterThanOrEqual(STATION.WALL_HEIGHT);
});

const { sections, posts } = fenceSections();
const ends = (matrix: Matrix4) => [-0.5, 0.5].map((x) => new Vector3(x, 0, 0).applyMatrix4(matrix));

test('the fence is one section in each gap between posts, all round but the gate', () => {
  const { BOUNDS, FENCE } = STATION;
  const round = 2 * (BOUNDS.maxX - BOUNDS.minX + BOUNDS.maxZ - BOUNDS.minZ);
  expect(sections.reduce((sum, s) => sum + s.length, 0)).toBeCloseTo(round - (FENCE!.gate.maxZ - FENCE!.gate.minZ));
  for (const s of sections) {
    expect(s.length).toBeLessThanOrEqual(FENCE!.postMetres + 0.001);
    for (const end of ends(sectionMatrix(s))) {
      const atPost = posts.some((p) => Math.hypot(p.x - end.x, p.z - end.z) < 0.001);
      const atGate = Math.abs(end.x - FENCE!.gate.x) < 0.001 && [FENCE!.gate.minZ, FENCE!.gate.maxZ].some((z) => Math.abs(end.z - z) < 0.001);
      expect(atPost || atGate).toBe(true);
    }
  }
});

test('a section leans into the station about its foot, or takes up no room', () => {
  for (const s of sections) {
    const top = new Vector3(0, 2, 0).applyMatrix4(sectionMatrix(s, 0.5));
    const { BOUNDS } = STATION;
    expect(top.x).toBeGreaterThan(BOUNDS.minX - 0.001);
    expect(top.x).toBeLessThan(BOUNDS.maxX + 0.001);
    expect(top.z).toBeGreaterThan(BOUNDS.minZ - 0.001);
    expect(top.z).toBeLessThan(BOUNDS.maxZ + 0.001);
    expect(top.y).toBeLessThan(2);
    const feet = ends(sectionMatrix(s, 0.5));
    ends(sectionMatrix(s)).forEach((end, i) => expect(feet[i]!.distanceTo(end)).toBeLessThan(0.001));
    const gone = ends(sectionMatrix(s, 0, true));
    expect(gone[0]!.distanceTo(gone[1]!)).toBeLessThan(0.001);
  }
});
