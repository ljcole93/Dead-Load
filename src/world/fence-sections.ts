// Where the fence's sections are, one in each gap between two posts. The picture
// of the fence and the siege share these, and their numbers.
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
