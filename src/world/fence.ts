// The fence in its sections, so that each can be tilted or taken away by itself.
// The posts stay.
import { Matrix4, Vector3 } from 'three';
import type { Section } from './fence-sections.ts';

export { type Section, fenceSections } from './fence-sections.ts';

/**
 * Where a section stands, for something made a metre long along x about its
 * middle. It leans into the station by tilt, in radians, about its own foot, and
 * one that is gone takes up no room.
 */
export function sectionMatrix(section: Section, tilt = 0, gone = false): Matrix4 {
  const stands = new Matrix4().makeRotationY(section.yaw).multiply(new Matrix4().makeRotationX(tilt));
  return stands.setPosition(section.x, 0, section.z).scale(gone ? new Vector3() : new Vector3(section.length, 1, 1));
}
