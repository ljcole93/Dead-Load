// Draws the map. It reads where the player is and decides nothing.
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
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
  Scene,
  WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import player from '../data/player.json' with { type: 'json' };
import { type Rect, topAt } from './collision.ts';
import type { Door } from './doors.ts';
import {
  CELL,
  DECK_THICKNESS,
  DECKS,
  DOORS,
  RAIL_THICKNESS,
  ROOM_DEPTH,
  ROOM_WIDTH,
  SOLIDS,
  STAIRS,
  START,
  WALL_HEIGHT,
} from './layout.ts';
import type { Walker } from './walker.ts';

const COLORS: Record<string, number> = { wall: 0x6f757a, pillar: 0x8d9397, box: 0xa7abae, deck: 0x7b8185, stair: 0x8a9094, rail: 0xc2c6c8, door: 0x5d7885 };
// How tall each drawn step is, as near as the rise divides.
const STEP_RISE = 0.2;
const FLOOR = 0x4a4e52;
const LINES = 0x2b2f33;

export interface View {
  draw(walker: Walker, fieldOfView: number, doors: readonly Door[]): void;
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
  for (let x = 0; x <= ROOM_WIDTH; x += CELL) {
    for (let z = 0; z < ROOM_DEPTH; z += CELL) points.push(x, y, z, x, y, z + CELL);
  }
  for (let z = 0; z <= ROOM_DEPTH; z += CELL) {
    for (let x = 0; x < ROOM_WIDTH; x += CELL) points.push(x, y, z, x + CELL, y, z);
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
    return slab(step, 0, middle);
  });
}

/** A handrail on posts, open enough to see through. */
function railing(rail: Rect): BufferGeometry[] {
  const t = RAIL_THICKNESS;
  const along = rail.maxX - rail.minX > rail.maxZ - rail.minZ ? 'x' : 'z';
  const [min, max] = along === 'x' ? [rail.minX, rail.maxX] : [rail.minZ, rail.maxZ];
  const length = max - min;
  const x = (rail.minX + rail.maxX) / 2;
  const z = (rail.minZ + rail.maxZ) / 2;
  const rise = rail.ramp ? rail.ramp.to - rail.ramp.from : 0;
  const slope = Math.atan2(rise, length);
  const reach = Math.hypot(length, rise);
  const bar =
    along === 'x' ? new BoxGeometry(reach, t, t).rotateZ(slope) : new BoxGeometry(t, t, reach).rotateX(-slope);
  bar.translate(x, topAt(rail, x, z) - t / 2, z);
  // A stair rail stands as high above its stairs as a landing rail does.
  const tall = rail.ramp ? Math.min(rail.ramp.from, rail.ramp.to) : (rail.top ?? 0) - (rail.bottom ?? 0);
  const posts = Math.ceil(length / CELL) + 1;
  return [
    bar,
    ...Array.from({ length: posts }, (_, i) => {
      const at = min + (length * i) / (posts - 1);
      const [px, pz] = along === 'x' ? [at, z] : [x, at];
      const top = topAt(rail, px, pz);
      return slab({ minX: px - t / 2, maxX: px + t / 2, minZ: pz - t / 2, maxZ: pz + t / 2 }, top - tall, top);
    }),
  ];
}

/** With overhead set, looks straight down at the whole map. */
export function createView(canvas: HTMLCanvasElement, overhead = false): View {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  const scene = new Scene();
  scene.background = new Color(0x14181b);

  scene.add(new HemisphereLight(0xdde4ea, 0x3a3a3a, 1.8));
  const sun = new DirectionalLight(0xffffff, 1.2);
  sun.position.set(3, 8, 5);
  scene.add(sun);

  const floor = new Mesh(
    new PlaneGeometry(ROOM_WIDTH, ROOM_DEPTH),
    new MeshLambertMaterial({ color: FLOOR }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(ROOM_WIDTH / 2, 0, ROOM_DEPTH / 2);
  scene.add(floor);

  const edge = new LineBasicMaterial({ color: LINES });
  scene.add(new LineSegments(floorLines(), edge));
  // Stairs and rails are each merged into one mesh, to keep draw calls down.
  function add(shape: BufferGeometry, color: number | undefined, outline = true): Mesh {
    const mesh = new Mesh(shape, new MeshLambertMaterial({ color: color ?? COLORS['box'] }));
    if (outline) mesh.add(new LineSegments(new EdgesGeometry(shape), edge));
    scene.add(mesh);
    return mesh;
  }
  for (const solid of SOLIDS) {
    if (solid.kind === 'stair' || solid.kind === 'rail') continue;
    const bottom = solid.bottom ?? 0;
    // From above, the tops of doorways would hide the way through.
    if (overhead && bottom >= 2) continue;
    add(slab(solid, bottom, solid.top ?? WALL_HEIGHT), COLORS[solid.kind]);
  }
  for (const deck of DECKS) {
    add(slab(deck, (deck.top ?? 0) - DECK_THICKNESS, deck.top ?? 0), COLORS['deck']);
  }
  for (const stair of STAIRS) add(mergeGeometries(steps(stair)), COLORS['stair']);
  add(mergeGeometries(SOLIDS.filter((s) => s.kind === 'rail').flatMap(railing)), COLORS['rail'], false);
  const leaves = DOORS.map((door) => add(slab(door, door.bottom, door.top), COLORS['door']));

  const eye = new PerspectiveCamera(player.fieldOfView.start, 1, 0.05, 100);
  eye.rotation.order = 'YXZ';

  const top = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  top.position.set(ROOM_WIDTH / 2, 20, ROOM_DEPTH / 2);
  top.rotation.x = -Math.PI / 2;
  if (overhead) {
    // Mark where the player starts.
    const marker = new Mesh(new CircleGeometry(player.radius, 24), new MeshBasicMaterial({ color: 0xffffff }));
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(START.x, 0.02, START.z);
    scene.add(marker);
  }

  return {
    draw(walker, fieldOfView, doors) {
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
      renderer.render(scene, eye);
    },
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      eye.aspect = width / height;
      eye.updateProjectionMatrix();
      // Fit the room and its walls, whatever the shape of the screen.
      const half = Math.max((ROOM_DEPTH + 3) / 2, ((ROOM_WIDTH + 3) / 2) * (height / width));
      top.top = half;
      top.bottom = -half;
      top.right = half * (width / height);
      top.left = -top.right;
      top.updateProjectionMatrix();
    },
    counts: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  };
}
