// Draws the map. It reads where the player is and decides nothing.
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  Float32BufferAttribute,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Scene,
  SRGBColorSpace,
  TorusGeometry,
  Quaternion,
  Vector3,
  WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import sky from '../data/sky.json' with { type: 'json' };
import valve from '../data/valve.json' with { type: 'json' };
import { nextRandom } from '../sim/rng.ts';
import player from '../data/player.json' with { type: 'json' };
import { type Rect, topAt } from './collision.ts';
import type { Door } from './doors.ts';
import { STATION, VALVE_DEPTH, VALVE_WIDTH } from './layout.ts';
import type { Walker } from './walker.ts';

const COLORS: Record<string, number> = { wall: 0x6f757a, pillar: 0x8d9397, box: 0xa7abae, deck: 0x7b8185, stair: 0x8a9094, rail: 0xc2c6c8, door: 0x5d7885, roof: 0x53585c, fence: 0x8c9296, gate: 0xb0a58c, pipe: 0x6b7f72, wheel: 0xd5d9db, equipment: 0x9a9fa3, steel: 0x7e868c };
// How tall each drawn step is, as near as the rise divides.
const STEP_RISE = 0.2;
const FLOOR = 0x4a4e52;
const GROUND = 0x4b4f41;
const SKY = 0x0b1020;
// Bare ground drawn past the fence, so the site doesn't end in mid air.
const BEYOND = 40;
const LINES = 0x2b2f33;
// Seen from above, each level is cut this far over its floor.
const CUT = 2.6;
const { BOUNDS, CELL, CONCRETE, DECK_THICKNESS, DECKS, DOORS, EQUIPMENT, FENCE, PIPES, RAIL_THICKNESS, ROOFS, SIGNS, SOLIDS, STAIRS, START, VALVE, WALL_HEIGHT } =
  STATION;
// Signs are dark boards with pale words. Only exit signs are green.
const SIGN = { board: '#22282c', exit: '#1d6b3a', words: '#eef2f4', height: 0.45, pixels: 96 };
const WIDTH = BOUNDS.maxX - BOUNDS.minX;
const DEPTH = BOUNDS.maxZ - BOUNDS.minZ;

export interface View {
  /** valveOpen runs from 0, shut, to 1, open. */
  draw(walker: Walker, fieldOfView: number, doors: readonly Door[], valveOpen: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  counts(): { calls: number; triangles: number };
}

/**
 * Lines on the floor between cells, which make movement easy to judge. They are
 * drawn one cell at a time because long lines that ran past the camera went
 * missing in the test browser.
 */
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

/** A box filling a rectangle between two heights. */
function slab(r: Rect, bottom: number, top: number): BoxGeometry {
  const shape = new BoxGeometry(r.maxX - r.minX, top - bottom, r.maxZ - r.minZ);
  shape.translate((r.minX + r.maxX) / 2, (bottom + top) / 2, (r.minZ + r.maxZ) / 2);
  return shape;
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

/** A top rail and a middle rail on posts, open enough to see through. */
function railing(rail: Rect & { base?: number }): BufferGeometry[] {
  const t = RAIL_THICKNESS;
  const along = rail.maxX - rail.minX > rail.maxZ - rail.minZ ? 'x' : 'z';
  const [min, max] = along === 'x' ? [rail.minX, rail.maxX] : [rail.minZ, rail.maxZ];
  const length = max - min;
  const x = (rail.minX + rail.maxX) / 2;
  const z = (rail.minZ + rail.maxZ) / 2;
  const rise = rail.ramp ? rail.ramp.to - rail.ramp.from : 0;
  const slope = Math.atan2(rise, length);
  const reach = Math.hypot(length, rise);
  // A stair rail stands as high above its stairs as a landing rail does.
  const tall = rail.ramp ? Math.min(rail.ramp.from, rail.ramp.to) - (rail.base ?? 0) : (rail.top ?? 0) - (rail.bottom ?? 0);
  const posts = Math.ceil(length / CELL) + 1;
  const bars = [0, tall / 2].map((drop) => {
    const bar =
      along === 'x' ? new BoxGeometry(reach, t, t).rotateZ(slope) : new BoxGeometry(t, t, reach).rotateX(-slope);
    return bar.translate(x, topAt(rail, x, z) - drop - t / 2, z);
  });
  return [
    ...bars,
    ...Array.from({ length: posts }, (_, i) => {
      const at = min + (length * i) / (posts - 1);
      const [px, pz] = along === 'x' ? [at, z] : [x, at];
      const top = topAt(rail, px, pz);
      return slab({ minX: px - t / 2, maxX: px + t / 2, minZ: pz - t / 2, maxZ: pz + t / 2 }, top - tall, top);
    }),
  ];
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

/** A post standing on the ground. */
function post(x: number, z: number, height: number, thick: number): BoxGeometry {
  return slab({ minX: x - thick / 2, maxX: x + thick / 2, minZ: z - thick / 2, maxZ: z + thick / 2 }, 0, height);
}

/** Posts and wires round the edge of the ground, open enough to see through. */
function fencing(fence: NonNullable<typeof FENCE>): BufferGeometry[] {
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
    const posts = Array.from({ length: count + 1 }, (_, i) => post(...spot(from + ((to - from) * i) / count), height, 0.12));
    const wires = [0.25, 0.5, 0.75, 1].map((part) => {
      const [x, z] = spot((from + to) / 2);
      const wire = along === 'x' ? new BoxGeometry(to - from, 0.03, 0.03) : new BoxGeometry(0.03, 0.03, to - from);
      return wire.translate(x, height * part - 0.05, z);
    });
    return [...posts, ...wires];
  });
}

/** A barred gate between two tall posts. */
function gateway(fence: NonNullable<typeof FENCE>): BufferGeometry[] {
  const { height, gate } = fence;
  const length = gate.maxZ - gate.minZ;
  const bars = Math.round(length / 0.25);
  return [
    post(gate.x, gate.minZ, height + 1, 0.35),
    post(gate.x, gate.maxZ, height + 1, 0.35),
    ...Array.from({ length: bars - 1 }, (_, i) => post(gate.x, gate.minZ + (length * (i + 1)) / bars, height, 0.05)),
    ...[0.15, 1].map((part) => new BoxGeometry(0.08, 0.1, length).translate(gate.x, height * part - 0.05, gate.minZ + length / 2)),
  ];
}

/** A machine as a plain shape filling its space. */
function machine(e: (typeof EQUIPMENT)[number], top: number): BufferGeometry {
  if (e.shape === 'box') return slab(e, e.bottom, top);
  const shape = e.shape === 'heap' ? new ConeGeometry(0.5, 1, 12) : new CylinderGeometry(0.5, 0.5, 1, 14);
  if (e.shape === 'lieX') shape.rotateZ(Math.PI / 2);
  if (e.shape === 'lieZ') shape.rotateX(Math.PI / 2);
  shape.scale(e.maxX - e.minX, top - e.bottom, e.maxZ - e.minZ);
  return shape.translate((e.minX + e.maxX) / 2, (e.bottom + top) / 2, (e.minZ + e.maxZ) / 2);
}

/** Straight lengths of pipe from point to point. */
function pipework(pipe: (typeof PIPES)[number]): BufferGeometry[] {
  const up = new Vector3(0, 1, 0);
  return pipe.points.slice(1).map((end, i) => {
    const start = pipe.points[i]!;
    const run = new Vector3(end.x - start.x, end.y - start.y, end.z - start.z);
    // A little long at each end, to close the corners.
    const shape = new CylinderGeometry(pipe.radius, pipe.radius, run.length() + pipe.radius, pipe.sides);
    shape.applyQuaternion(new Quaternion().setFromUnitVectors(up, run.normalize()));
    return shape.translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
  });
}

/** The words of one sign, painted once and shared by every sign that says them. */
function signBoard(text: string, exit: boolean): { paint: MeshBasicMaterial; width: number } {
  const board = document.createElement('canvas');
  const pen = board.getContext('2d')!;
  const font = `bold ${SIGN.pixels * 0.6}px sans-serif`;
  pen.font = font;
  board.width = Math.ceil(pen.measureText(text.toUpperCase()).width + SIGN.pixels * 0.6);
  board.height = SIGN.pixels;
  pen.fillStyle = exit ? SIGN.exit : SIGN.board;
  pen.fillRect(0, 0, board.width, board.height);
  pen.fillStyle = SIGN.words;
  pen.font = font;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(text.toUpperCase(), board.width / 2, board.height / 2);
  const map = new CanvasTexture(board);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return { paint: new MeshBasicMaterial({ map }), width: (SIGN.height * board.width) / board.height };
}

/** Signs that say the same thing are drawn together. */
function signs(): Mesh[] {
  const wording = new Map<string, (typeof SIGNS)[number][]>();
  for (const sign of SIGNS) wording.set(sign.text, [...(wording.get(sign.text) ?? []), sign]);
  return [...wording].map(([text, same]) => {
    const { paint, width } = signBoard(text, same[0]!.exit);
    const boards = same.map(({ x, y, z, out }) => {
      const board = new PlaneGeometry(width, SIGN.height).rotateY(Math.atan2(out.x, out.z));
      // Just proud of the wall, so the two don't flicker.
      return board.translate(x + out.x * 0.02, y, z + out.z * 0.02);
    });
    return new Mesh(mergeGeometries(boards), paint);
  });
}

/** Stars scattered over the upper half of the sky, the same every time. */
function stars(): BufferGeometry {
  let state = sky.seed;
  const random = () => {
    const next = nextRandom(state);
    state = next.state;
    return next.value;
  };
  const points: number[] = [];
  for (let i = 0; i < sky.stars; i++) {
    const around = random() * Math.PI * 2;
    const up = 0.05 + random() * 0.95;
    const out = Math.sqrt(1 - up * up);
    points.push(Math.cos(around) * out * sky.distance, up * sky.distance, Math.sin(around) * out * sky.distance);
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
}

/**
 * Given a level, looks straight down at the floor plan of the whole map at that
 * height, leaving out whatever is above head height there.
 */
export function createView(canvas: HTMLCanvasElement, level?: number): View {
  const overhead = level !== undefined;
  const cut = overhead ? level + CUT : Infinity;
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  const scene = new Scene();
  scene.background = new Color(SKY);

  scene.add(new HemisphereLight(0xdde4ea, 0x3a3a3a, 1.8));
  const sun = new DirectionalLight(0xffffff, 1.2);
  sun.position.set(3, 8, 5);
  scene.add(sun);

  /** A flat rectangle at ground level. */
  function paint(r: Rect, y: number, color: number): void {
    const flat = new PlaneGeometry(r.maxX - r.minX, r.maxZ - r.minZ).rotateX(-Math.PI / 2);
    flat.translate((r.minX + r.maxX) / 2, y, (r.minZ + r.maxZ) / 2);
    scene.add(new Mesh(flat, new MeshLambertMaterial({ color })));
  }
  paint(
    { minX: BOUNDS.minX - BEYOND, maxX: BOUNDS.maxX + BEYOND, minZ: BOUNDS.minZ - BEYOND, maxZ: BOUNDS.maxZ + BEYOND },
    -0.02,
    GROUND,
  );
  // Concrete under the buildings.
  for (const floor of CONCRETE) paint(floor, 0, FLOOR);

  const edge = new LineBasicMaterial({ color: LINES });
  scene.add(new LineSegments(floorLines(), edge));
  function add(shape: BufferGeometry, color: number | undefined, outline = true): Mesh {
    const mesh = new Mesh(shape, new MeshLambertMaterial({ color: color ?? COLORS['box'] }));
    if (outline) mesh.add(new LineSegments(new EdgesGeometry(shape), edge));
    scene.add(mesh);
    return mesh;
  }
  // Everything that never moves is merged by color, to keep draw calls down.
  const still = new Map<string, BufferGeometry[]>();
  const keep = (kind: string, ...shapes: BufferGeometry[]) => still.set(kind, [...(still.get(kind) ?? []), ...shapes]);
  for (const solid of SOLIDS) {
    if (solid.kind === 'stair' || solid.kind === 'rail' || solid.kind === 'valve' || solid.kind === 'fence' || solid.kind === 'equipment') continue;
    const bottom = solid.bottom ?? 0;
    // The wall over a doorway would hide the way through.
    if (overhead && bottom >= level + 2) continue;
    keep(solid.kind, slab(solid, bottom, Math.min(cut, solid.top ?? WALL_HEIGHT)));
  }
  for (const deck of DECKS) {
    const top = deck.top ?? 0;
    if (top < cut) keep('deck', slab(deck, top - DECK_THICKNESS, top));
  }
  for (const roof of ROOFS) if (WALL_HEIGHT < cut) keep('roof', slab(roof, WALL_HEIGHT, WALL_HEIGHT + DECK_THICKNESS));
  for (const stair of STAIRS) if ((stair.base ?? 0) < cut - 1) keep('stair', ...steps(stair));
  for (const e of EQUIPMENT) {
    if (overhead && (e.bottom >= cut || (e.high && e.bottom >= level + 2))) continue;
    // Boxes and round things can't be merged, so each has its own color group.
    keep(e.shape === 'box' ? 'equipment' : 'steel', machine(e, Math.min(cut, e.top)));
  }
  for (const [kind, shapes] of still) add(mergeGeometries(shapes), COLORS[kind]);
  if (!overhead) {
    // Square runs are belts, not pipes.
    add(mergeGeometries(PIPES.filter((p) => p.sides > 4).flatMap(pipework)), COLORS['pipe'], false);
    add(mergeGeometries(PIPES.filter((p) => p.sides <= 4).flatMap(pipework)), COLORS['steel'], false);
    const posts = SIGNS.flatMap(({ x, y, z, out, post }) =>
      // Just behind the board, so it doesn't cross the words.
      post === undefined ? [] : [slab({ minX: x - out.x * 0.04 - 0.04, maxX: x - out.x * 0.04 + 0.04, minZ: z - out.z * 0.04 - 0.04, maxZ: z - out.z * 0.04 + 0.04 }, post, y)],
    );
    add(mergeGeometries(posts), COLORS['fence'], false);
    scene.add(...signs());
  }
  const rails = SOLIDS.filter((s) => s.kind === 'rail' && (s.bottom ?? 0) < cut - 1);
  add(mergeGeometries(rails.flatMap(railing)), COLORS['rail'], false);
  if (FENCE) {
    add(mergeGeometries(fencing(FENCE)), COLORS['fence'], false);
    add(mergeGeometries(gateway(FENCE)), COLORS['gate'], false);
  }
  // Stars stay the same way off wherever the player walks.
  const starry = new Points(stars(), new PointsMaterial({ color: 0xcfd8ea, size: sky.starPixels, sizeAttenuation: false }));
  starry.visible = !overhead;
  scene.add(starry);
  const leaves = DOORS.map((door) => {
    if (door.bottom >= cut) return undefined;
    return add(slab(door, door.bottom, Math.min(cut, door.top)), COLORS['door']);
  });

  // The valve: a pipe up the wall, a short stem and the wheel on the end of it.
  const { at, out, height } = VALVE;
  const behind = VALVE_DEPTH / 2 - 0.1;
  const pipeHeight = Math.min(cut, WALL_HEIGHT);
  const pipe = new CylinderGeometry(0.1, 0.1, pipeHeight, 10);
  pipe.translate(at.x - out.x * behind, pipeHeight / 2, at.z - out.z * behind);
  add(pipe, COLORS['pipe'], false);
  const stem = new CylinderGeometry(0.04, 0.04, VALVE_DEPTH - 0.1, 8).rotateX(Math.PI / 2);
  stem.rotateY(Math.atan2(out.x, out.z)).translate(at.x, height, at.z);
  add(stem, COLORS['pipe'], false);
  const wheel = add(handwheel(), COLORS['wheel'], false);
  wheel.position.set(at.x + out.x * (behind + 0.05), height, at.z + out.z * (behind + 0.05));
  wheel.rotation.order = 'YXZ';
  wheel.rotation.y = Math.atan2(out.x, out.z);

  const eye = new PerspectiveCamera(player.fieldOfView.start, 1, 0.1, sky.distance + 20);
  eye.rotation.order = 'YXZ';

  const top = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  top.position.set((BOUNDS.minX + BOUNDS.maxX) / 2, 20, (BOUNDS.minZ + BOUNDS.maxZ) / 2);
  top.rotation.x = -Math.PI / 2;
  if (overhead) {
    // Mark where the player starts.
    const marker = new Mesh(new CircleGeometry(player.radius, 24), new MeshBasicMaterial({ color: 0xffffff }));
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(START.x, START.y + 0.02, START.z);
    marker.visible = START.y === level;
    scene.add(marker);
  }

  return {
    draw(walker, fieldOfView, doors, valveOpen) {
      // Anticlockwise to open, as seen from in front.
      wheel.rotation.z = valveOpen * valve.wheelTurns * Math.PI * 2;
      DOORS.forEach((doorway, i) => {
        const amount = doors[i]?.amount ?? 0;
        leaves[i]?.position.set(doorway.slide.x * amount, 0, doorway.slide.z * amount);
      });
      if (overhead) return renderer.render(scene, top);
      if (eye.fov !== fieldOfView) {
        eye.fov = fieldOfView;
        eye.updateProjectionMatrix();
      }
      eye.position.set(walker.x, walker.y + player.eyeHeight, walker.z);
      eye.rotation.set(walker.pitch, walker.yaw, 0);
      starry.position.copy(eye.position);
      renderer.render(scene, eye);
    },
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      eye.aspect = width / height;
      eye.updateProjectionMatrix();
      // Fit the room and its walls, whatever the shape of the screen.
      const half = Math.max((DEPTH + 3) / 2, ((WIDTH + 3) / 2) * (height / width));
      top.top = half;
      top.bottom = -half;
      top.right = half * (width / height);
      top.left = -top.right;
      top.updateProjectionMatrix();
    },
    counts: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  };
}
