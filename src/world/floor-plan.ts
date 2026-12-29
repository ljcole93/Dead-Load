// The floor plan that ?overhead shows: the whole map from straight above, in
// flat gray shapes, evenly lit. It is for checking the layout, and is built only
// when it is asked for.
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import jobs from '../data/jobs.json' with { type: 'json' };
import light from '../data/light.json' with { type: 'json' };
import pipeData from '../data/pipes.json' with { type: 'json' };
import player from '../data/player.json' with { type: 'json' };
import turbineHall from '../data/turbine-hall.json' with { type: 'json' };
import { type Rect, topAt } from './collision.ts';
import { STATION, VALVE_DEPTH, VALVE_WIDTH } from './layout.ts';
import { ductLengths, fitted, pipeColor, pipeLengths, pipeSides } from './pipes.ts';
import { BULB, BULB_SIZE, COLORS, FLOOR, LINES, type Post, SKY, flats, parts, railing, slab, standing } from './shapes.ts';
import type { View } from './view.ts';

const GROUND = 0x4b4f41;
// Bare ground drawn past the fence, so the site doesn't end in mid air.
const BEYOND = 40;
// Each level is cut this far over its floor.
const CUT = 2.6;
// How tall each drawn step is, as near as the rise divides.
const STEP_RISE = 0.2;
// The matching dial's face and needle.
const DIAL_FACE = 0x9d9b90;
const NEEDLE = 0x151513;
// A lamp that is out is nearly black.
const BULB_OUT = 0.02;
// The lines on edges are drawn as bright everywhere, so they fade with the lamps.
const LINES_OUT = 0.3;
const { BOUNDS, CELL, CONCRETE, DECK_THICKNESS, DECKS, DOORS, DUCTS, EQUIPMENT, FENCE, LAMPS, PIPES, ROOFS, SOLIDS, STAIRS, START, VALVE, WALL_HEIGHT } = STATION;
const WIDTH = BOUNDS.maxX - BOUNDS.minX;
const DEPTH = BOUNDS.maxZ - BOUNDS.minZ;

/** Lines on the floor between cells, which make movement easy to judge. */
function floorLines(): BufferGeometry {
  const points: number[] = [];
  const y = 0.005;
  for (let x = BOUNDS.minX; x <= BOUNDS.maxX; x += CELL) {
    for (let z = BOUNDS.minZ; z < BOUNDS.maxZ; z += CELL) points.push(x, y, z, x, y, z + CELL);
  }
  for (let z = BOUNDS.minZ; z <= BOUNDS.maxZ; z += CELL) {
    for (let x = BOUNDS.minX; x < BOUNDS.maxX; x += CELL) points.push(x, y, z, x + CELL, y, z);
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
}

/** Drawn steps. The feet follow a smooth slope through the middle of them. */
function steps(stair: (typeof STAIRS)[number]): BufferGeometry[] {
  const { along, from, to } = stair.ramp;
  const count = Math.ceil(Math.abs(to - from) / STEP_RISE);
  const [min, max] = along === 'x' ? [stair.minX, stair.maxX] : [stair.minZ, stair.maxZ];
  return Array.from({ length: count }, (_, i) => {
    const a = min + ((max - min) * i) / count;
    const b = min + ((max - min) * (i + 1)) / count;
    const step = along === 'x' ? { ...stair, minX: a, maxX: b } : { ...stair, minZ: a, maxZ: b };
    const middle = topAt(stair, (step.minX + step.maxX) / 2, (step.minZ + step.maxZ) / 2);
    return slab(step, stair.bottom ?? 0, middle);
  });
}

/**
 * A handwheel facing along z, centred on its own axle so it can be spun. One
 * spoke is longer than the rim, which makes the turning easy to read.
 */
function handwheel(): BufferGeometry {
  const radius = VALVE_WIDTH / 2 - 0.03;
  return mergeGeometries([
    new TorusGeometry(radius, 0.03, 8, 24),
    new BoxGeometry(radius * 2, 0.04, 0.04),
    new BoxGeometry(0.04, radius * 2, 0.04),
    new BoxGeometry(0.09, 0.09, 0.09).translate(0, radius, 0),
  ]);
}

/** Posts and wires round the edge of the ground, open enough to see through. */
function fencing(fence: NonNullable<typeof FENCE>, posts: Post[]): BufferGeometry[] {
  const { height, postMetres, gate } = fence;
  const { minX, maxX, minZ, maxZ } = BOUNDS;
  const runs = [
    ['x', minZ, minX, maxX],
    ['x', maxZ, minX, maxX],
    ['z', minX, minZ, maxZ],
    ['z', maxX, minZ, gate.minZ],
    ['z', maxX, gate.maxZ, maxZ],
  ] as const;
  return runs.flatMap(([along, at, from, to]) => {
    const spot = (a: number): [number, number] => (along === 'x' ? [a, at] : [at, a]);
    const count = Math.ceil((to - from) / postMetres);
    for (let i = 0; i <= count; i++) {
      const [x, z] = spot(from + ((to - from) * i) / count);
      posts.push({ x, z, bottom: 0, top: height, thick: 0.12 });
    }
    return [0.25, 0.5, 0.75, 1].map((part) => {
      const [x, z] = spot((from + to) / 2);
      const wire = along === 'x' ? new BoxGeometry(to - from, 0.03, 0.03, parts(to - from)) : new BoxGeometry(0.03, 0.03, to - from, 1, 1, parts(to - from));
      return wire.translate(x, height * part - 0.05, z);
    });
  });
}

/** A barred gate between two tall posts. */
function gateway(fence: NonNullable<typeof FENCE>, posts: Post[]): BufferGeometry[] {
  const { height, gate } = fence;
  const length = gate.maxZ - gate.minZ;
  const bars = Math.round(length / 0.25);
  const post = (z: number, top: number, thick: number) => posts.push({ x: gate.x, z, bottom: 0, top, thick });
  post(gate.minZ, height + 1, 0.35);
  post(gate.maxZ, height + 1, 0.35);
  for (let i = 1; i < bars; i++) post(gate.minZ + (length * i) / bars, height, 0.05);
  return [0.15, 1].map((part) =>
    new BoxGeometry(0.08, 0.1, length, 1, 1, parts(length)).translate(gate.x, height * part - 0.05, gate.minZ + length / 2),
  );
}

/** A machine as a plain shape filling its space. */
function machine(e: (typeof EQUIPMENT)[number], top: number): BufferGeometry {
  if (e.shape === 'box') return slab(e, e.bottom, top);
  const rings = parts(e.shape === 'lieX' ? e.maxX - e.minX : e.shape === 'lieZ' ? e.maxZ - e.minZ : top - e.bottom);
  const shape = e.shape === 'heap' ? new ConeGeometry(0.5, 1, 12, rings) : new CylinderGeometry(0.5, 0.5, 1, 14, rings);
  if (e.shape === 'lieX') shape.rotateZ(Math.PI / 2);
  if (e.shape === 'lieZ') shape.rotateX(Math.PI / 2);
  shape.scale(e.maxX - e.minX, top - e.bottom, e.maxZ - e.minZ);
  return shape.translate((e.minX + e.maxX) / 2, (e.bottom + top) / 2, (e.minZ + e.maxZ) / 2);
}

/** A pipe in lengths, or a belt in straight runs. */
function pipework(pipe: (typeof PIPES)[number]): BufferGeometry[] {
  if (!pipe.belt) return pipeLengths(pipe.points, pipe.radius, pipeSides(pipe.radius), light.surfaceMetres);
  const up = new Vector3(0, 1, 0);
  return pipe.points.slice(1).map((end, i) => {
    const start = pipe.points[i]!;
    const run = new Vector3(end.x - start.x, end.y - start.y, end.z - start.z);
    // A little long at each end, to close the corners.
    const shape = new CylinderGeometry(pipe.radius, pipe.radius, run.length() + pipe.radius, 4, parts(run.length()));
    shape.applyQuaternion(new Quaternion().setFromUnitVectors(up, run.normalize()));
    return shape.translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
  });
}

/** A valve that is only for show: a body on its pipe, and what works it in front. */
function showValve(v: (typeof PIPES)[number]['valves'][number]): { body: BufferGeometry; wheel: BufferGeometry | undefined } {
  const { half, wide, out, rim } = pipeData.fittings.kinds[v.kind];
  const where = fitted(v, v.along!, v.faces, v.size);
  const neck = (radius: number, long: number) => new CylinderGeometry(radius, radius, long, 8).rotateZ(Math.PI / 2).translate(long / 2, 0, 0);
  if (v.kind === 'damper') {
    const plate = new BoxGeometry(0.03, half * 2, wide * 2).translate(0.015, 0, 0);
    return { body: plate.applyMatrix4(where), wheel: mergeGeometries([neck(0.02, out), new BoxGeometry(0.02, rim, 0.04).translate(out - 0.01, rim / 2, 0)]).applyMatrix4(where) };
  }
  const covered = v.kind === 'check' || v.kind === 'limiter' || v.kind === 'trap';
  const body = mergeGeometries([new CylinderGeometry(wide, wide, half * 2, 8), covered ? neck(rim * 0.9, out) : neck(0.05, out * 0.66)]).applyMatrix4(where);
  if (covered) return { body, wheel: undefined };
  if (v.kind === 'automatic') return { body, wheel: neck(rim, 0.09).translate(out - 0.09, 0, 0).applyMatrix4(where) };
  if (v.kind === 'cock') return { body, wheel: new BoxGeometry(0.02, rim, 0.03).translate(out - 0.02, rim / 2, 0).applyMatrix4(where) };
  const thick = 0.02;
  const wheel = mergeGeometries([
    new TorusGeometry(rim - thick, thick, 4, 12).rotateY(Math.PI / 2).translate(out - 0.04, 0, 0),
    new BoxGeometry(0.02, rim * 1.8, 0.025).translate(out - 0.04, 0, 0),
    neck(0.016, out),
  ]);
  return { body, wheel: wheel.applyMatrix4(where) };
}

/** Looks straight down at the map at a level's height, leaving out whatever is above head height there. */
export function createFloorPlan(canvas: HTMLCanvasElement, level: number): View {
  const cut = level + CUT;
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  const scene = new Scene();
  scene.background = new Color(SKY);
  const solid = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const edge = new LineBasicMaterial({ color: LINES, toneMapped: false });

  /** Colors a shape. What faces up is a little brighter than what stands. */
  function bake(shape: BufferGeometry, color: number | Color): BufferGeometry {
    const own = new Color(color);
    const normal = shape.getAttribute('normal');
    const colors = Array.from({ length: normal.count }, (_, i) => {
      const bright = 0.8 + 0.2 * normal.getY(i);
      return [own.r * bright, own.g * bright, own.b * bright];
    });
    return shape.setAttribute('color', new Float32BufferAttribute(colors.flat(), 3));
  }

  // Everything that never moves is drawn at once.
  const still: BufferGeometry[] = [];
  const outlines: BufferGeometry[] = [];
  function keep(kind: string | Color, outline: boolean, ...shapes: BufferGeometry[]): void {
    for (const shape of shapes) {
      if (outline) outlines.push(new EdgesGeometry(shape));
      still.push(bake(shape, typeof kind === 'string' ? (COLORS[kind] ?? COLORS['box']!) : kind));
    }
  }
  /** Something that moves, or that is kept on its own. */
  function add(shape: BufferGeometry, color: number, outline = false): Mesh {
    const mesh = new Mesh(bake(shape, color), solid);
    if (outline) mesh.add(new LineSegments(new EdgesGeometry(shape), edge));
    scene.add(mesh);
    return mesh;
  }

  for (const shape of flats(BOUNDS, -0.02)) still.push(bake(shape, GROUND));
  const far = { minX: BOUNDS.minX - BEYOND, maxX: BOUNDS.maxX + BEYOND, minZ: BOUNDS.minZ - BEYOND, maxZ: BOUNDS.maxZ + BEYOND };
  for (const side of [
    { ...far, maxZ: BOUNDS.minZ },
    { ...far, minZ: BOUNDS.maxZ },
    { ...BOUNDS, minX: far.minX, maxX: BOUNDS.minX },
    { ...BOUNDS, minX: BOUNDS.maxX, maxX: far.maxX },
  ]) {
    const flat = new PlaneGeometry(side.maxX - side.minX, side.maxZ - side.minZ).rotateX(-Math.PI / 2);
    add(flat.translate((side.minX + side.maxX) / 2, -0.02, (side.minZ + side.maxZ) / 2), GROUND);
  }
  // Concrete under the buildings.
  for (const floor of CONCRETE) for (const shape of flats(floor, 0)) still.push(bake(shape, FLOOR));
  scene.add(new LineSegments(floorLines(), edge));

  for (const block of SOLIDS) {
    if (block.kind === 'stair' || block.kind === 'rail' || block.kind === 'valve' || block.kind === 'pipe' || block.kind === 'fence' || block.kind === 'equipment') continue;
    const bottom = block.bottom ?? 0;
    // The wall over a doorway would hide the way through.
    if (bottom >= level + 2) continue;
    keep(block.kind, true, slab(block, bottom, Math.min(cut, block.top ?? WALL_HEIGHT)));
  }
  for (const deck of DECKS) {
    const top = deck.top ?? 0;
    if (top < cut) keep('deck', true, slab(deck, top - DECK_THICKNESS, top));
  }
  for (const roof of ROOFS) if (WALL_HEIGHT < cut) keep('roof', true, slab(roof, WALL_HEIGHT, WALL_HEIGHT + DECK_THICKNESS));
  for (const stair of STAIRS) if ((stair.base ?? 0) < cut - 1) keep('stair', true, ...steps(stair));
  for (const e of EQUIPMENT) {
    if (e.bottom >= cut || (e.high && e.bottom >= level + 2)) continue;
    keep(e.shape === 'box' ? 'equipment' : 'steel', true, machine(e, Math.min(cut, e.top)));
  }
  // The plan shows the pipes over a level too, up to the next one.
  const onPlan = (shape: BufferGeometry) => {
    shape.computeBoundingBox();
    return shape.boundingBox!.max.y > level && shape.boundingBox!.min.y < level + WALL_HEIGHT / 3;
  };
  for (const pipe of [...PIPES, ...DUCTS]) {
    // Belts would hide what is under them.
    if ('belt' in pipe && pipe.belt) continue;
    const color = pipeColor(pipe.carries);
    keep(color, 'rings' in pipe, ...('rings' in pipe ? ductLengths(pipe, light.surfaceMetres) : pipework(pipe)).filter(onPlan));
    for (const v of pipe.valves) {
      const { body, wheel } = showValve(v);
      if (!onPlan(body)) continue;
      keep(color, false, body);
      // One that turns by hand has a wheel of its own, further down.
      if (wheel && v.name === undefined) keep('chained', false, wheel);
    }
  }

  const uprights = { rail: [] as Post[], fence: [] as Post[], gate: [] as Post[] };
  const rails: (Rect & { base?: number })[] = SOLIDS.filter((s) => s.kind === 'rail' && (s.bottom ?? 0) < cut - 1);
  for (const rail of rails) keep('rail', false, ...railing(rail, uprights.rail));
  if (FENCE) {
    keep('fence', false, ...fencing(FENCE, uprights.fence));
    keep('gate', false, ...gateway(FENCE, uprights.gate));
  }
  scene.add(new Mesh(mergeGeometries(still), solid), new LineSegments(mergeGeometries(outlines), edge));
  const paintwork = new MeshBasicMaterial({ toneMapped: false });
  for (const [kind, posts] of Object.entries(uprights)) {
    if (posts.length > 0) scene.add(standing(posts, new Color(COLORS[kind]).multiplyScalar(0.8), paintwork));
  }

  // The lamps themselves, which glow whatever the brightness.
  const bulb = new MeshBasicMaterial({ color: BULB, toneMapped: false });
  const bulbs = LAMPS.filter((l) => l.y >= level && l.y < cut + 2);
  const size = new Matrix4().makeScale(...BULB_SIZE);
  const glowing = new InstancedMesh(new BoxGeometry(1, 1, 1), bulb, bulbs.length);
  bulbs.forEach(({ x, z }, i) => glowing.setMatrixAt(i, size.setPosition(x, level + 0.1, z)));
  scene.add(glowing);

  const leaves = DOORS.map((door) => (door.bottom >= cut ? undefined : add(slab(door, door.bottom, Math.min(cut, door.top)), COLORS['door']!, true)));

  /** A wheel that turns, standing at its hub and facing this way. */
  function turner(hub: Vector3, facing: number, size = 1): Mesh {
    // Colored where it will stand, then brought back to its axle to spin.
    const rim = handwheel().scale(size, size, size).rotateY(facing).translate(hub.x, hub.y, hub.z);
    const mesh = add(rim, COLORS['wheel']!);
    rim.translate(-hub.x, -hub.y, -hub.z).rotateY(-facing);
    mesh.position.copy(hub);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = facing;
    return mesh;
  }
  // The valve to turn: a body on its pipe, a short stem and the wheel on the end of it.
  const { at, out, height, hub, along } = VALVE;
  const body = new CylinderGeometry(0.12, 0.12, 0.36, 10).applyMatrix4(fitted({ ...VALVE.pipe, y: height }, along, { ...out, y: 0 }));
  const facing = Math.atan2(out.x, out.z);
  const stem = new CylinderGeometry(0.04, 0.04, VALVE_DEPTH - 0.1, 8).rotateX(Math.PI / 2);
  stem.rotateY(facing).translate(at.x, height, at.z);
  const wheel = turner(new Vector3(hub.x, height, hub.z), facing);
  add(body, COLORS['steel']!);
  add(stem, COLORS['steel']!);

  /** The machine a fitting is on. */
  const named = (name: string) => EQUIPMENT.find((e) => e.name === name)!;
  // The steam isolation valve's wheel, on the south face of its machine.
  const stop = named(turbineHall.handwheel.of);
  const stopWheel = turner(new Vector3((stop.minX + stop.maxX) / 2, stop.bottom + turbineHall.handwheel.height, stop.maxZ + 0.04), 0);
  // The wheels of the hand valves on pipes.
  const handWheels = PIPES.flatMap((pipe) => pipe.valves)
    .filter((v) => v.name !== undefined)
    .map((v) => turner(new Vector3(v.x + v.faces.x * 0.28, v.y, v.z + v.faces.z * 0.28), Math.atan2(v.faces.x, v.faces.z), 0.75));

  // The matching dial on the west face of the breaker, with its needle.
  const { of: dialOn, height: dialUp, radius: dialRadius } = turbineHall.matchDial;
  const cabinet = named(dialOn);
  const dialAt = new Vector3(cabinet.minX - 0.005, cabinet.bottom + dialUp, (cabinet.minZ + cabinet.maxZ) / 2);
  const face = new Mesh(new CircleGeometry(dialRadius, 18).rotateY(-Math.PI / 2), new MeshBasicMaterial({ color: DIAL_FACE, toneMapped: false }));
  face.position.copy(dialAt).x += 0.002;
  const [wide, tail, tip] = [dialRadius * 0.09, dialRadius * 0.2, dialRadius * 0.82];
  const needle = new Mesh(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, -tail, -wide, 0, -tail, wide, 0, tip, 0], 3)),
    new MeshBasicMaterial({ color: NEEDLE, toneMapped: false }),
  );
  needle.position.copy(dialAt);
  scene.add(face, needle);

  // Mark where the player starts.
  const marker = new Mesh(new CircleGeometry(player.radius, 24), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  marker.rotation.x = -Math.PI / 2;
  marker.position.set(START.x, START.y + 0.02, START.z);
  marker.visible = START.y === level;
  scene.add(marker);

  const top = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  top.position.set((BOUNDS.minX + BOUNDS.maxX) / 2, 20, (BOUNDS.minZ + BOUNDS.maxZ) / 2);
  top.rotation.x = -Math.PI / 2;

  return {
    state: () => 'ready',
    show() {},
    watch() {},
    stir() {},
    tune(brightness) {
      solid.color.setScalar(brightness);
      paintwork.color.setScalar(brightness);
    },
    burn({ station }) {
      bulb.color.set(BULB).multiplyScalar(Math.max(BULB_OUT, station));
      edge.color.set(LINES).multiplyScalar(LINES_OUT + (1 - LINES_OUT) * station);
    },
    draw(_walker, _fieldOfView, doors, moving) {
      // Anticlockwise to open, as seen from in front.
      const turn = (open: number) => open * jobs.wheelTurns * Math.PI * 2;
      wheel.rotation.z = turn(moving.feedwaterValve);
      stopWheel.rotation.z = turn(moving.isolationValve);
      for (const mesh of handWheels) mesh.rotation.z = turn(moving.boilerDrain);
      // Clockwise as the generator runs ahead, as seen from in front.
      needle.rotation.x = moving.outOfStep * Math.PI * 2;
      DOORS.forEach((doorway, i) => {
        const amount = doors[i]?.amount ?? 0;
        leaves[i]?.position.set(doorway.slide.x * amount, 0, doorway.slide.z * amount);
      });
      renderer.render(scene, top);
    },
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      // Fit the room and its walls, whatever the shape of the screen.
      const half = Math.max((DEPTH + 3) / 2, ((WIDTH + 3) / 2) * (height / width));
      top.top = half;
      top.bottom = -half;
      top.right = half * (width / height);
      top.left = -top.right;
      top.updateProjectionMatrix();
    },
    counts: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      prepared: (renderer.info.programs?.length ?? 0) + renderer.info.memory.textures + renderer.info.memory.geometries,
      puffs: 0,
    }),
  };
}
