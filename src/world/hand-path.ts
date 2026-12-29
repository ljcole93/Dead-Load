// A path through keys, each a time and some numbers: one flowing line, which
// only comes to rest at a key marked as a stop (a touch) and at its two ends.
import { Quaternion } from 'three';

export interface Key {
  t: number;
  v: number[];
  stop?: boolean;
}

/**
 * Where the path is at a time. Kept is for joint angles: no number then goes past
 * the keys on either side of it, so that no joint overshoots what it can do.
 */
export function along(keys: Key[], t: number, kept = false): number[] {
  const last = keys.length - 1;
  if (t <= keys[0]!.t) return keys[0]!.v;
  if (t >= keys[last]!.t) return keys[last]!.v;
  let i = 0;
  while (t > keys[i + 1]!.t) i++;
  const [a, b] = [keys[i]!, keys[i + 1]!];
  const long = b.t - a.t;
  const u = (t - a.t) / long;
  const speed = (at: number, k: number) => {
    const key = keys[at]!;
    if (key.stop || at === 0 || at === last) return 0;
    const [before, after] = [keys[at - 1]!, keys[at + 1]!];
    if (!kept) return (after.v[k]! - before.v[k]!) / (after.t - before.t);
    const into = (key.v[k]! - before.v[k]!) / (key.t - before.t);
    const out = (after.v[k]! - key.v[k]!) / (after.t - key.t);
    return into * out <= 0 ? 0 : (2 * into * out) / (into + out);
  };
  const [u2, u3] = [u * u, u * u * u];
  return a.v.map((from, k) => (2 * u3 - 3 * u2 + 1) * from + (u3 - 2 * u2 + u) * long * speed(i, k) + (3 * u2 - 2 * u3) * b.v[k]! + (u3 - u2) * long * speed(i + 1, k));
}

export interface TurnKey {
  t: number;
  turn: Quaternion;
  stop?: boolean;
}

/** The same for how a thing is turned, going the short way from each key to the next. */
export function turning(keys: TurnKey[], t: number): Quaternion {
  let before: Quaternion | undefined;
  const flat = keys.map(({ t: at, turn, stop }) => {
    const same = before && before.dot(turn) < 0 ? new Quaternion(-turn.x, -turn.y, -turn.z, -turn.w) : turn;
    before = same;
    return { t: at, v: same.toArray() as number[], stop };
  });
  const [x, y, z, w] = along(flat, t) as [number, number, number, number];
  return new Quaternion(x, y, z, w).normalize();
}
