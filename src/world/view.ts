// Draws the room. It reads where the player is and decides nothing.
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
import player from '../data/player.json' with { type: 'json' };
import { CELL, ROOM_DEPTH, ROOM_WIDTH, SOLIDS, START } from './layout.ts';
import type { Walker } from './walker.ts';

const COLORS: Record<string, number> = { wall: 0x6f757a, pillar: 0x8d9397, box: 0xa7abae };
const FLOOR = 0x4a4e52;
const LINES = 0x2b2f33;

export interface View {
  draw(walker: Walker, fieldOfView: number): void;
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

/** With overhead set, looks straight down at the whole room. */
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
  for (const solid of SOLIDS) {
    const shape = new BoxGeometry(solid.maxX - solid.minX, solid.height, solid.maxZ - solid.minZ);
    const mesh = new Mesh(shape, new MeshLambertMaterial({ color: COLORS[solid.kind] ?? COLORS['box'] }));
    mesh.position.set((solid.minX + solid.maxX) / 2, solid.height / 2, (solid.minZ + solid.maxZ) / 2);
    mesh.add(new LineSegments(new EdgesGeometry(shape), edge));
    scene.add(mesh);
  }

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
    draw(walker, fieldOfView) {
      if (overhead) return renderer.render(scene, top);
      if (eye.fov !== fieldOfView) {
        eye.fov = fieldOfView;
        eye.updateProjectionMatrix();
      }
      eye.position.set(walker.x, player.eyeHeight, walker.z);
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
