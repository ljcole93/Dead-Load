// The fence in its sections, one in each gap between two posts, so that each can
// be tilted or taken away by itself. The posts stay.
import { Matrix4, Vector3 } from 'three';
import { STATION } from './layout.ts';

export interface Section {
  /** The middle of its foot. */
  x: number;
  z: number;
  /** Which of the fence's straight runs it is in. */
  run: number;
  /** The turn that lays something made along x, facing south, along it and facing into the station. */
  yaw: number;
  /** From one post to the next. */
  length: number;
}

/** Every section of the fence round the ground, and where each post stands. */
export function fenceSections({ BOUNDS, FENCE } = STATION): { sections: Section[]; posts: { x: number; z: number }[] } {
  const sections: Section[] = [];
  const posts: { x: number; z: number }[] = [];
  if (!FENCE) return { sections, posts };
  const { minX, maxX, minZ, maxZ } = BOUNDS;
  const { gate, postMetres } = FENCE;
  const runs = [
    ['x', minZ, minX, maxX, 0],
    ['x', maxZ, minX, maxX, Math.PI],
    ['z', minX, minZ, maxZ, Math.PI / 2],
    ['z', maxX, minZ, gate.minZ, -Math.PI / 2],
    ['z', maxX, gate.maxZ, maxZ, -Math.PI / 2],
  ] as const;
  runs.forEach(([along, at, from, to, yaw], run) => {
    const spot = (a: number) => (along === 'x' ? { x: a, z: at } : { x: at, z: a });
    const count = Math.ceil((to - from) / postMetres);
    const length = (to - from) / count;
    for (let i = 0; i <= count; i++) {
      const post = spot(from + length * i);
      // Runs that meet share a corner post, and the gate has posts of its own.
      const shared = posts.some((p) => Math.hypot(p.x - post.x, p.z - post.z) < 0.01);
      if (!shared && !(post.x === gate.x && (post.z === gate.minZ || post.z === gate.maxZ))) posts.push(post);
      if (i < count) sections.push({ ...spot(from + length * (i + 0.5)), run, yaw, length });
    }
  });
  return { sections, posts };
}

/**
 * Where a section stands, for something made a metre long along x about its
 * middle. It leans into the station by tilt, in radians, about its own foot, and
 * one that is gone takes up no room.
 */
export function sectionMatrix(section: Section, tilt = 0, gone = false): Matrix4 {
  const stands = new Matrix4().makeRotationY(section.yaw).multiply(new Matrix4().makeRotationX(tilt));
  return stands.setPosition(section.x, 0, section.z).scale(gone ? new Vector3() : new Vector3(section.length, 1, 1));
}
