// Builds a person from the rings in the data: one mesh on a few bones, so each
// is one draw call. Every corner follows one bone, which suits the flat faces.
import { Bone, BufferGeometry, Color, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from 'three';
import figure from '../data/figure.json' with { type: 'json' };

const SIDES = 8;
const BONES: Record<string, { at: number[]; on?: string; mirror?: boolean }> = figure.bones;

export interface Figure {
  geometry: BufferGeometry;
  /** The first is the root, which the rest hang from. */
  bones: Bone[];
  named: Map<string, Bone>;
}

/** A mirrored bone or part has a left and a right. */
const sides = (mirrored?: boolean) => (mirrored ? [1, -1] : [1]);
const nameOf = (bone: string, side: number) => (BONES[bone]!.mirror ? `${bone}${side > 0 ? 'L' : 'R'}` : bone);

function skeleton(): Pick<Figure, 'bones' | 'named'> {
  const named = new Map<string, Bone>();
  const places = new Map<Bone, Vector3>();
  for (const [kind, { at, on, mirror }] of Object.entries(BONES)) {
    for (const side of sides(mirror)) {
      const bone = new Bone();
      const place = new Vector3(at[0]! * side, at[1], at[2]);
      const parent = on ? named.get(nameOf(on, side))! : undefined;
      bone.position.copy(place);
      if (parent) {
        bone.position.sub(places.get(parent)!);
        parent.add(bone);
      }
      named.set(nameOf(kind, side), bone);
      places.set(bone, place);
    }
  }
  return { bones: [...named.values()], named };
}

export function buildFigure(look: Record<string, string>): Figure {
  const { bones, named } = skeleton();
  const position: number[] = [];
  const color: number[] = [];
  const skin: number[] = [];
  for (const part of figure.parts) {
    const paint = look[part.color];
    if (!paint) throw new Error(`No color for ${part.color}`);
    const own = new Color(paint);
    const count = part.sides ?? SIDES;
    for (const side of sides(part.mirror)) {
      const bone = bones.indexOf(named.get(nameOf(part.bone, side))!);
      const rings = part.rings.map(([y, w, d, x, z]) =>
        // Turned half a side, so that a flat face is in front.
        Array.from({ length: count }, (_, i) => {
          const a = ((i + 0.5) / count) * Math.PI * 2;
          return [x! * side + (Math.sin(a) * w!) / 2, y!, z! + (Math.cos(a) * d!) / 2];
        }),
      );
      const triangle = (...corners: number[][]) => {
        for (const c of corners) {
          position.push(...c);
          color.push(own.r, own.g, own.b);
          skin.push(bone, 0, 0, 0);
        }
      };
      const middle = (ring: number[][]) => [0, 1, 2].map((k) => ring.reduce((sum, p) => sum + p[k]!, 0) / ring.length);
      const bottom = rings[0]!;
      const top = rings.at(-1)!;
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        for (let r = 1; r < rings.length; r++) {
          const [low, high] = [rings[r - 1]!, rings[r]!];
          triangle(low[i]!, low[j]!, high[j]!);
          triangle(low[i]!, high[j]!, high[i]!);
        }
        triangle(middle(bottom), bottom[j]!, bottom[i]!);
        triangle(middle(top), top[i]!, top[j]!);
      }
    }
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(position, 3))
    .setAttribute('color', new Float32BufferAttribute(color, 3))
    .setAttribute('skinIndex', new Uint16BufferAttribute(skin, 4))
    .setAttribute('skinWeight', new Float32BufferAttribute(skin.map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  // No corner is shared between faces, so these come out flat.
  geometry.computeVertexNormals();
  return { geometry, bones, named };
}

/** Standing and breathing, with a slow look about. */
export function idle(named: Map<string, Bone>, seconds: number): void {
  const breath = Math.sin(seconds * 1.8);
  named.get('chest')!.rotation.x = breath * 0.015;
  named.get('head')!.rotation.y = Math.sin(seconds * 0.45) * 0.3;
  for (const [side, name] of [[1, 'L'], [-1, 'R']] as const) {
    named.get(`arm${name}`)!.rotation.z = side * (0.03 + breath * 0.012);
    named.get(`forearm${name}`)!.rotation.x = -0.12;
  }
}
