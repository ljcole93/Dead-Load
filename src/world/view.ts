// Draws the map. It reads where the player is and decides nothing.
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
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
  Scene,
  TorusGeometry,
  WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import valve from '../data/valve.json' with { type: 'json' };
import player from '../data/player.json' with { type: 'json' };
import { type Rect, topAt } from './collision.ts';
import type { Door } from './doors.ts';
import { STATION, VALVE_DEPTH, VALVE_WIDTH } from './layout.ts';
import type { Walker } from './walker.ts';

const COLORS: Record<string, number> = { wall: 0x6f757a, pillar: 0x8d9397, box: 0xa7abae, deck: 0x7b8185, stair: 0x8a9094, rail: 0xc2c6c8, door: 0x5d7885, pipe: 0x6b7f72, wheel: 0xd5d9db };
// How tall each drawn step is, as near as the rise divides.
const STEP_RISE = 0.2;
const FLOOR = 0x4a4e52;
const LINES = 0x2b2f33;
// Seen from above, each level is cut this far over its floor.
const CUT = 2.6;
const { CELL, DECK_THICKNESS, DECKS, DOORS, RAIL_THICKNESS, ROOM_DEPTH, ROOM_WIDTH, SOLIDS, STAIRS, START, VALVE, WALL_HEIGHT } =
  STATION;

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
    return slab(step, stair.bottom ?? 0, middle);
  });
}

/** A handrail on posts, open enough to see through. */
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
  const bar =
    along === 'x' ? new BoxGeometry(reach, t, t).rotateZ(slope) : new BoxGeometry(t, t, reach).rotateX(-slope);
  bar.translate(x, topAt(rail, x, z) - t / 2, z);
  // A stair rail stands as high above its stairs as a landing rail does.
  const tall = rail.ramp ? Math.min(rail.ramp.from, rail.ramp.to) - (rail.base ?? 0) : (rail.top ?? 0) - (rail.bottom ?? 0);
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

/**
 * Given a level, looks straight down at the floor plan of the whole map at that
 * height, leaving out whatever is above head height there.
 */
export function createView(canvas: HTMLCanvasElement, level?: number): View {
  const overhead = level !== undefined;
  const cut = overhead ? level + CUT : Infinity;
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
    if (solid.kind === 'stair' || solid.kind === 'rail' || solid.kind === 'valve') continue;
    const bottom = solid.bottom ?? 0;
    // The wall over a doorway would hide the way through.
    if (overhead && bottom >= level + 2) continue;
    keep(solid.kind, slab(solid, bottom, Math.min(cut, solid.top ?? WALL_HEIGHT)));
  }
  for (const deck of DECKS) {
    const top = deck.top ?? 0;
    if (top < cut) keep('deck', slab(deck, top - DECK_THICKNESS, top));
  }
  for (const stair of STAIRS) if ((stair.base ?? 0) < cut - 1) keep('stair', ...steps(stair));
  for (const [kind, shapes] of still) add(mergeGeometries(shapes), COLORS[kind]);
  const rails = SOLIDS.filter((s) => s.kind === 'rail' && (s.bottom ?? 0) < cut - 1);
  add(mergeGeometries(rails.flatMap(railing)), COLORS['rail'], false);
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

  const eye = new PerspectiveCamera(player.fieldOfView.start, 1, 0.05, 100);
  eye.rotation.order = 'YXZ';

  const top = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  top.position.set(ROOM_WIDTH / 2, 20, ROOM_DEPTH / 2);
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
