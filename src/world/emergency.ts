// The emergency lamps: two small heads on a box, fed by the station's batteries.
// Both looks draw the same ones.
import { BoxGeometry, type BufferGeometry, CircleGeometry, CylinderGeometry, Matrix4 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STATION } from './layout.ts';
import type { Point } from './light.ts';

type Lamp = (typeof STATION.EMERGENCY_LAMPS)[number];

/** How far the heads stand out from the wall. */
const OUT = 0.16;
const [WIDE, TALL, DEEP] = [0.36, 0.15, 0.08];
const HEAD = { apart: 0.11, up: 0.13, radius: 0.055, long: 0.08, sides: 8 };
// Each head looks down at the floor, and a little to its own side.
const [DOWN, ASIDE] = [0.6, 0.35];

/** Where one's light comes from. */
export const lightFrom = ({ x, y, z, out }: Lamp): Point => ({ x: x + out.x * OUT, y: y + out.y * OUT, z: z + out.z * OUT });

/** The lamp where it hangs, with the glass apart from the rest because it glows. */
export function emergencyLamp({ x, y, z, out, post }: Lamp): { body: BufferGeometry; glass: BufferGeometry } {
  // Made with its back to a wall and facing south, then turned.
  const place = new Matrix4().makeRotationY(Math.atan2(out.x, out.z));
  if (out.y < 0) place.makeRotationX(Math.PI / 2);
  place.setPosition(x, y, z);
  const body: BufferGeometry[] = [
    new BoxGeometry(WIDE, TALL, DEEP).translate(0, 0, DEEP / 2),
    new BoxGeometry(WIDE - 0.05, TALL - 0.05, 0.012).translate(0, 0, DEEP + 0.006),
  ];
  if (post !== undefined) body.push(new BoxGeometry(0.08, y - post, 0.08).translate(0, (post - y) / 2, -0.04));
  const glass: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const head = new Matrix4().makeRotationY(side * ASIDE).multiply(new Matrix4().makeRotationX(DOWN));
    head.setPosition(side * HEAD.apart, HEAD.up, DEEP + 0.01);
    body.push(new CylinderGeometry(HEAD.radius, HEAD.radius * 0.7, HEAD.long, HEAD.sides).rotateX(Math.PI / 2).applyMatrix4(head));
    body.push(new BoxGeometry(0.025, HEAD.up - TALL / 2, 0.025).translate(side * HEAD.apart, (HEAD.up + TALL / 2) / 2, DEEP / 2));
    glass.push(new CircleGeometry(HEAD.radius * 0.84, HEAD.sides).translate(0, 0, HEAD.long / 2 + 0.003).applyMatrix4(head));
  }
  return { body: mergeGeometries(body).applyMatrix4(place), glass: mergeGeometries(glass).applyMatrix4(place) };
}
